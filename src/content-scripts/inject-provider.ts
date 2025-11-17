import {
  KEYTHINGS_CONTENT_BRIDGE_TARGET,
  KEYTHINGS_INPAGE_BRIDGE_TARGET,
  KEYTHINGS_INPAGE_PROVIDER_ID,
  KETA_ERROR_CODES,
  makeSerializedError,
} from '../lib/wallet-provider';
import { sendRuntimeMessage } from '../lib/runtime-messaging';

import type { ContentToInpageMessage, KeetaProviderState, SerializedKeetaError } from '../lib/wallet-provider';
import { secureLogger } from '../lib/secure-logger';
import { safeSerialize } from '../lib/safe-json';

type RpcResponsePayload = {
  id: number;
  result?: unknown;
  error?: SerializedKeetaError;
};

type BackgroundResponse = {
  id: number;
  result?: unknown;
  error?: SerializedKeetaError;
};

type BackgroundPushMessage =
  | {
      target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
      type: 'event';
      event: 'accountsChanged' | 'chainChanged' | 'disconnect';
      payload?: unknown;
    }
  | {
      target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
      type: 'state';
      state: KeetaProviderState;
    };

type TrustedInpageMessage =
  | {
      target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
      type: 'init';
      id?: number;
    }
  | {
      target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
      type: 'request';
      id: number;
      method: string;
      params?: unknown[];
    };

const INJECTED_SCRIPT_FLAG = KEYTHINGS_INPAGE_PROVIDER_ID;

const INPAGE_PROVIDER_BUNDLE_PATH = 'inpage-provider.js';
const INPAGE_PROVIDER_FALLBACK_PATH = `assets/${INPAGE_PROVIDER_BUNDLE_PATH}`;

const HTTPS_PROTOCOL = 'https:' as const;
const DEV_ORIGINS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://localhost:3002',
  'http://127.0.0.1:3002',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

const isSupportedExecutionContext = (): boolean => {
  // Don't inject into extension pages
  if (window.location.protocol === 'chrome-extension:' || window.location.protocol === 'moz-extension:') {
    return false;
  }

  // Don't inject into extension popup pages
  if (window.location.href.includes('extension://') || window.location.href.includes('src/popup/')) {
    return false;
  }

  if (window.location.protocol === HTTPS_PROTOCOL) {
    return true;
  }

  if (window.location.protocol === 'http:') {
    return DEV_ORIGINS.has(window.location.origin);
  }

  return false;
};

function createInjectionScript(): HTMLScriptElement {
  const script = document.createElement('script');
  script.id = INJECTED_SCRIPT_FLAG;
  script.type = 'module';

  const setSource = (path: string) => {
    script.src = chrome.runtime.getURL(path);
  };

  let hasRetried = false;

  script.addEventListener('load', () => {
    script.remove();
  });

  script.addEventListener('error', (event) => {
    if (!hasRetried) {
      hasRetried = true;
      setSource(INPAGE_PROVIDER_FALLBACK_PATH);
      return;
    }

    // Log the error but don't break the extension if crx-client-preamble.js is missing
    if (event.target && (event.target as HTMLScriptElement).src.includes('crx-client-preamble.js')) {
      console.warn('crx-client-preamble.js not found, but continuing without it');
      // Create a dummy script to prevent further errors
      const dummyScript = document.createElement('script');
      dummyScript.textContent = 'window.__CRX_PREAMBLE_LOADED__ = true;';
      (document.head || document.documentElement).appendChild(dummyScript);
    } else {
      secureLogger.error('Failed to load Keeta inpage provider script', event);
    }
    script.remove();
  });

  setSource(INPAGE_PROVIDER_BUNDLE_PATH);

  return script;
}

function injectProviderIntoPage(): void {
  if (!document.documentElement) {
    return;
  }

  if (document.getElementById(INJECTED_SCRIPT_FLAG)) {
    return;
  }

  const script = createInjectionScript();
  (document.head || document.documentElement).prepend(script);
}

function setupBridge(): void {
  const deepCloneWithSafeExtraction = (obj: unknown, depth = 0): unknown => {
    // Prevent infinite recursion
    if (depth > 50) {
      secureLogger.warn('[CONTENT SCRIPT] Max recursion depth reached in deepCloneWithSafeExtraction');
      return null;
    }
    
    if (obj === null || obj === undefined) {
      return obj;
    }
    
    // Primitives pass through
    if (typeof obj !== 'object' && typeof obj !== 'function') {
      return obj;
    }
    
    // Never include functions
    if (typeof obj === 'function') {
      secureLogger.warn('[CONTENT SCRIPT] Function found in RPC result, removing');
      return undefined;
    }
    
    // Arrays: recursively process
    if (Array.isArray(obj)) {
      return obj.map(item => deepCloneWithSafeExtraction(item, depth + 1));
    }
    
    // Type guard for objects with publicKeyString property
    interface HasPublicKeyString {
      publicKeyString?: unknown;
      [key: string]: unknown;
    }
    
    const objWithKey = obj as HasPublicKeyString;
    
    // CRITICAL: Handle SDK objects with publicKeyString property
    if ('publicKeyString' in objWithKey && objWithKey.publicKeyString !== undefined) {
      const pk = objWithKey.publicKeyString;
      let publicKeyString: string | null = null;
      
      if (typeof pk === 'string') {
        publicKeyString = pk;
      } else if (pk && typeof pk === 'object') {
        // Try .get() method
        if ('get' in pk) {
          try {
            const getFn = (pk as { get: unknown }).get;
            if (typeof getFn === 'function') {
              const result = getFn.call(pk);
              if (typeof result === 'string') {
                publicKeyString = result;
              }
            }
          } catch (err) {
            secureLogger.warn('[CONTENT SCRIPT] Failed to call .get() on publicKeyString', err);
          }
        }
        
        // Try .toString() method
        if (!publicKeyString && 'toString' in pk) {
          try {
            const toStringFn = (pk as { toString: unknown }).toString;
            if (typeof toStringFn === 'function') {
              const result = toStringFn.call(pk);
              if (typeof result === 'string' && result !== '[object Object]') {
                publicKeyString = result;
              }
            }
          } catch (err) {
            secureLogger.warn('[CONTENT SCRIPT] Failed to call .toString() on publicKeyString', err);
          }
        }
      }
      
      if (publicKeyString) {
        // Return only the extracted string, don't include other properties
        return { publicKeyString };
      }
    }
    
    // Handle SDK objects with .get() or .toString() methods (like PublicKey objects)
    if ('get' in objWithKey || 'toString' in objWithKey) {
      const methods = [];
      if ('get' in objWithKey && typeof objWithKey.get === 'function') {
        methods.push('get');
      }
      if ('toString' in objWithKey && typeof objWithKey.toString === 'function') {
        methods.push('toString');
      }
      
      // If this looks like an SDK object (has SDK-like methods), try to extract a string
      if (methods.length > 0) {
        // Try .get() first
        if ('get' in objWithKey) {
          try {
            const getFn = objWithKey.get;
            if (typeof getFn === 'function') {
              const result = getFn.call(objWithKey);
              if (typeof result === 'string') {
                secureLogger.debug('[CONTENT SCRIPT] Extracted string via .get():', result.slice(0, 8) + '...');
                return result;
              }
            }
          } catch {
            // Continue to next method
          }
        }
        
        // Try .toString() 
        if ('toString' in objWithKey) {
          try {
            const toStringFn = objWithKey.toString;
            if (typeof toStringFn === 'function') {
              const result = toStringFn.call(objWithKey);
              if (typeof result === 'string' && result !== '[object Object]') {
                secureLogger.debug('[CONTENT SCRIPT] Extracted string via .toString():', result.slice(0, 8) + '...');
                return result;
              }
            }
          } catch {
            // Continue
          }
        }
      }
    }
    
    // Recursively clone all properties
    const cloned: Record<string, unknown> = {};
    const objRecord = obj as Record<string, unknown>;
    for (const key in objRecord) {
      if (Object.prototype.hasOwnProperty.call(objRecord, key)) {
        const value = objRecord[key];
        // Skip functions
        if (typeof value === 'function') {
          continue;
        }
        // Skip undefined values to prevent serialization issues
        if (value === undefined) {
          continue;
        }
        cloned[key] = deepCloneWithSafeExtraction(value, depth + 1);
      }
    }
    return cloned;
  };

  const respondToInpage = (payload: RpcResponsePayload): void => {
    const message: ContentToInpageMessage = {
      target: KEYTHINGS_INPAGE_BRIDGE_TARGET,
      type: 'response',
      id: payload.id,
    };

    if (payload.error) {
      message.error = payload.error;
    } else {
      // Check if result can be stringified directly
      try {
        JSON.stringify(payload.result);
        message.result = payload.result;
        window.postMessage(message, window.location.origin);
        return;
      } catch {
        // Contains non-serializable data, need to extract
      }
      
      // Deep clone to extract SDK objects into plain strings
      const deepCleaned = deepCloneWithSafeExtraction(payload.result);
      const serialized = safeSerialize(deepCleaned, 'Content script response');
      
      if (serialized) {
        message.result = serialized;
      } else {
        secureLogger.error('[CONTENT SCRIPT] Failed to serialize RPC result');
        // Last resort: return minimal safe response
        message.result = { success: true };
      }
    }

    window.postMessage(message, window.location.origin);
  };

  const forwardStateToInpage = (state: KeetaProviderState): void => {
    const message: ContentToInpageMessage = {
      target: KEYTHINGS_INPAGE_BRIDGE_TARGET,
      type: 'state',
      state,
    };
    window.postMessage(message, window.location.origin);
  };

  const forwardEventToInpage = (
    event: 'accountsChanged' | 'chainChanged' | 'disconnect' | 'lockChanged',
    payload?: unknown,
  ): void => {
    const message: ContentToInpageMessage = {
      target: KEYTHINGS_INPAGE_BRIDGE_TARGET,
      type: 'event',
      event,
      payload,
    };
    window.postMessage(message, window.location.origin);
  };

  const handleBackgroundResponse = (response: BackgroundResponse | undefined, requestId: number, method: string) => {
    if (!response) {
      respondToInpage({
        id: requestId,
        error: makeSerializedError(
          KETA_ERROR_CODES.UNKNOWN_ERROR,
          `Empty response from background for method ${method}`,
        ),
      });
      return;
    }

    respondToInpage({ id: response.id ?? requestId, result: response.result, error: response.error });
  };

  window.addEventListener('message', (event: MessageEvent<TrustedInpageMessage>) => {
    if (event.source !== window || event.origin !== window.location.origin) {
      return;
    }

    const message = event.data;
    if (!message || message.target !== KEYTHINGS_CONTENT_BRIDGE_TARGET) {
      return;
    }

    if (message.type === 'init') {
      sendRuntimeMessage<BackgroundResponse | undefined>({
          source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
          type: 'keeta:get-site-status',
          origin: window.location.origin,
          pageUrl: window.location.href,
        })
        .then((response) => {
          if (!response) {
            return;
          }

          if (response.error) {
            secureLogger.warn('Keeta provider init failed:', response.error);
            return;
          }

          const state = response.result as KeetaProviderState;
          forwardStateToInpage(state);
        })
        .catch((error) => {
          secureLogger.warn('Keeta provider failed to fetch site status:', error);
        });
      return;
    }

    if (message.type === 'request') {
      const { id, method, params } = message;

      sendRuntimeMessage<BackgroundResponse | undefined>({
          source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
          type: 'keeta:rpc-request',
          id,
          method,
          params,
          origin: window.location.origin,
          pageUrl: window.location.href,
        })
        .then((response) => {
          handleBackgroundResponse(response, id, method);
        })
        .catch((error: unknown) => {
          respondToInpage({
            id,
            error: makeSerializedError(
              KETA_ERROR_CODES.UNKNOWN_ERROR,
              error instanceof Error ? error.message : 'Unexpected bridge error',
            ),
          });
        });
      return;
    }
  });

  chrome.runtime.onMessage.addListener((message: BackgroundPushMessage, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) {
      return;
    }

    if (!message || message.target !== KEYTHINGS_CONTENT_BRIDGE_TARGET) {
      return;
    }

    switch (message.type) {
      case 'state':
        forwardStateToInpage(message.state);
        break;
      case 'event':
        forwardEventToInpage(message.event, message.payload);
        break;
      default:
        break;
    }

    sendResponse();
  });

  // Listen for debug messages from background script
  chrome.runtime.onMessage.addListener((message: { type: string; data?: { source: string; message: string; debugData?: unknown } }, _sender, _sendResponse) => {
    if (message.type === 'DEBUG_LOG') {
      // Forward debug logs to browser console
      console.debug(`🔐 [${message.data?.source}] ${message.data?.message}:`, message.data?.debugData);
    }
  });
}

(function bootstrap() {
  try {

    if (window.top !== window.self) {
      return;
    }

    if (!isSupportedExecutionContext()) {
      return;
    }

    injectProviderIntoPage();
    setupBridge();
  } catch (error) {
    secureLogger.error('[KeythingsWallet] Failed to bootstrap provider', error);
  }
})();
