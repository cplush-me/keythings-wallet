import {
	ContentToInpageMessageSchema,
	InpageToContentMessageSchema,
	KEYTHINGS_CONTENT_BRIDGE_TARGET,
	KEYTHINGS_INPAGE_BRIDGE_TARGET,
	KEYTHINGS_INPAGE_PROVIDER_ID,
	KETA_ERROR_CODES,
	makeSerializedError
} from '../lib/wallet-provider';
import { sendRuntimeMessage } from '../lib/runtime-messaging';

import type { ContentToInpageMessage, KeetaProviderState, SerializedKeetaError } from '../lib/wallet-provider';
import { secureLogger } from '../lib/secure-logger';
import { safeSerialize } from '../lib/safe-json';
import { isSupportedOrigin, isBlockedExecutionContext } from '../lib/origin-policy';
import { Schema, Either } from 'effect';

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

const ALLOWED_RPC_METHODS = new Set<string>([
	// Account/session
	'keeta_getAccounts',
	'keeta_requestAccounts',
	'keeta_isLocked',
	'keeta_getNetwork',
	'keeta_switchNetwork',
	// Balances
	'keeta_getBalance',
	'keeta_getAllBalances',
	'keeta_getNormalizedBalances',
	// Signing / capabilities
	'keeta_signMessage',
	'keeta_signBlock',
	'keeta_requestCapabilities',
	'keeta_refreshCapabilities',
	// State / info
	'keeta_getAccountState',
	'keeta_getAccountInfo',
	'keeta_getBaseToken',
	'keeta_listStorageAccountsByOwner',
	// Builders
	'keeta_builder_computeBlocks',
	'keeta_builder_publish',
	'keeta_getUserClient',
	'keeta_createUserClient',
	// Legacy/compat
	'keeta_sendTransaction'
]);

const isSupportedExecutionContext = (): boolean => {
	// Don't inject into extension pages or popup
	if (isBlockedExecutionContext(window.location.href, window.location.protocol)) {
		return (false);
	}

	return (isSupportedOrigin(window.location.origin, window.location.protocol));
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

	const isHTMLScriptElement = (t: EventTarget | null): t is HTMLScriptElement =>
		t instanceof HTMLScriptElement;

	script.addEventListener('error', (event) => {
		if (!hasRetried) {
			hasRetried = true;
			setSource(INPAGE_PROVIDER_FALLBACK_PATH);
			return;
		}

		// Log the error but don't break the extension if crx-client-preamble.js is missing
		if (isHTMLScriptElement(event.target) && event.target.src.includes('crx-client-preamble.js')) {
			secureLogger.warn('crx-client-preamble.js not found, but continuing without it');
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

	return (script);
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
			return (null);
		}

		if (obj === null || obj === undefined) {
			return (obj);
		}

		// Primitives pass through
		if (typeof obj !== 'object' && typeof obj !== 'function') {
			return (obj);
		}

		// Never include functions
		if (typeof obj === 'function') {
			secureLogger.warn('[CONTENT SCRIPT] Function found in RPC result, removing');
			return (undefined);
		}

		// Arrays: recursively process
		if (Array.isArray(obj)) {
			return (obj.map(item => deepCloneWithSafeExtraction(item, depth + 1)));
		}

		// Type guard for objects with publicKeyString property
		interface HasPublicKeyString {
			publicKeyString?: unknown;
			[key: string]: unknown;
		}

		const isRecord = (v: unknown): v is { [key: string]: unknown } =>
			typeof v === 'object' && v !== null;

		const isHasPublicKeyString = (v: unknown): v is HasPublicKeyString =>
			isRecord(v);

		const isObjectWithGet = (v: unknown): v is { get(): unknown } => {
			if (!isRecord(v)) { return (false); }
			const maybeGet = v['get'];
			return (typeof maybeGet === 'function');
		};

		const isObjectWithToString = (v: unknown): v is { toString(): string } => {
			if (!isRecord(v)) { return (false); }
			// eslint-disable-next-line @typescript-eslint/unbound-method -- invoked via .call() with an explicit receiver below
			const maybeToString = v['toString'];
			// All objects have toString, we want to know if it's overridden or usable
			return (typeof maybeToString === 'function');
		};

		const extractSafeString = (v: unknown): string | null => {
			if (typeof v === 'string') { return (v); }
			if (isObjectWithToString(v)) {
				try {
					const result = v.toString();
					if (typeof result === 'string' && result !== '[object Object]') {
						return (result);
					}
				} catch {
					return (null);
				}
			}
			return (null);
		};

		const isIndexableObject = (v: unknown): v is { [key: string]: unknown } =>
			isRecord(v);

		if (isHasPublicKeyString(obj)) {
			const objWithKey = obj;

			// CRITICAL: Handle SDK objects with publicKeyString property
			if ('publicKeyString' in objWithKey && objWithKey.publicKeyString !== undefined) {
				const pk: unknown = objWithKey.publicKeyString;
				let publicKeyString: string | null = null;

				if (typeof pk === 'string') {
					publicKeyString = pk;
				} else if (isRecord(pk)) {
					// Try .get() method
					if (isObjectWithGet(pk)) {
						try {
							const value: unknown = pk.get();
							if (typeof value === 'string') {
								publicKeyString = value;
							}
						} catch (err) {
							secureLogger.warn('[CONTENT SCRIPT] Failed to call .get() on publicKeyString', err);
						}
					}

					// Try .toString() method
					// eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty string must also fall through to extractSafeString
					if (!publicKeyString) {
						publicKeyString = extractSafeString(pk);
					}
				}

				if (publicKeyString) {
					// Return only the extracted string, don't include other properties
					return ({ publicKeyString });
				}
			}

			// Handle SDK objects with .get() or .toString() methods (like PublicKey objects)
			// If this looks like an SDK object (has SDK-like methods), try to extract a string

			// Try .get() first
			if (isObjectWithGet(objWithKey)) {
				try {
					const result: unknown = objWithKey.get();
					if (typeof result === 'string') {
						secureLogger.debug('[CONTENT SCRIPT] Extracted string via .get():', result.slice(0, 8) + '...');
						return (result);
					}
				} catch {
					// Continue to next method
				}
			}

			// Try .toString()
			const stringified = extractSafeString(objWithKey);
			if (stringified) {
				secureLogger.debug('[CONTENT SCRIPT] Extracted string via .toString():', stringified.slice(0, 8) + '...');
				return (stringified);
			}
		}
		// Recursively clone all properties
		const cloned: { [key: string]: unknown } = {};
		if (isIndexableObject(obj)) {
			const objRecord = obj;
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
		}
		return (cloned);
	};

	const respondToInpage = (payload: RpcResponsePayload): void => {
		const message: ContentToInpageMessage = {
			target: KEYTHINGS_INPAGE_BRIDGE_TARGET,
			type: 'response',
			id: payload.id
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
			state
		};
		window.postMessage(message, window.location.origin);
	};

	const forwardEventToInpage = (
		event: 'accountsChanged' | 'chainChanged' | 'disconnect' | 'lockChanged',
		payload?: unknown
	): void => {
		const message: ContentToInpageMessage = {
			target: KEYTHINGS_INPAGE_BRIDGE_TARGET,
			type: 'event',
			event,
			payload
		};
		window.postMessage(message, window.location.origin);
	};

	const handleBackgroundResponse = (response: BackgroundResponse | undefined, requestId: number, method: string) => {
		if (!response) {
			respondToInpage({
				id: requestId,
				error: makeSerializedError(
					KETA_ERROR_CODES.UNKNOWN_ERROR,
					`Empty response from background for method ${method}`
				)
			});
			return;
		}

		respondToInpage({ id: response.id ?? requestId, result: response.result, error: response.error });
	};

	window.addEventListener('message', (event: MessageEvent<TrustedInpageMessage>) => {
		if (event.source !== window || event.origin !== window.location.origin) {
			return;
		}

		const parseResult = Schema.validateEither(InpageToContentMessageSchema)(event.data);
		if (Either.isLeft(parseResult)) {
			return;
		}
		const message = parseResult.right;

		if (message.type === 'init') {
			sendRuntimeMessage<BackgroundResponse | undefined>({
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:get-site-status',
				origin: window.location.origin,
				pageUrl: window.location.href
			})
				.then((response) => {
					if (!response) {
						return;
					}

					if (response.error) {
						secureLogger.warn('Keeta provider init failed:', response.error);
						return;
					}

					const isKeetaProviderState = (v: unknown): v is KeetaProviderState =>
						typeof v === 'object' && v !== null && 'session' in v && 'isUnlocked' in v;

					if (isKeetaProviderState(response.result)) {
						forwardStateToInpage(response.result);
					} else {
						secureLogger.warn('Keeta provider init failed: invalid state received');
					}
				})
				.catch((error: unknown) => {
					secureLogger.warn('Keeta provider failed to fetch site status:', error);
				});
			return;
		}

		if (message.type === 'request') {
			const { id, method, params } = message;

			if (!ALLOWED_RPC_METHODS.has(method)) {
				respondToInpage({
					id,
					error: makeSerializedError(
						KETA_ERROR_CODES.UNSUPPORTED_METHOD,
						`RPC method not allowed: ${method}`
					)
				});
				return;
			}

			sendRuntimeMessage<BackgroundResponse | undefined>({
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id,
				method,
				params,
				origin: window.location.origin,
				pageUrl: window.location.href
			})
				.then((response) => {
					handleBackgroundResponse(response, id, method);
				})
				.catch((error: unknown) => {
					respondToInpage({
						id,
						error: makeSerializedError(
							KETA_ERROR_CODES.UNKNOWN_ERROR,
							error instanceof Error ? error.message : 'Unexpected bridge error'
						)
					});
				});
			return;
		}
	});

	chrome.runtime.onMessage.addListener((message: BackgroundPushMessage, sender, sendResponse) => {
		if (sender.id !== chrome.runtime.id) {
			return;
		}

		const parsed = Schema.validateEither(ContentToInpageMessageSchema)(message);
		if (Either.isLeft(parsed) || parsed.right.target !== KEYTHINGS_INPAGE_BRIDGE_TARGET) {
			return;
		}

		const trustedMessage = parsed.right;
		switch (trustedMessage.type) {
			case 'state': {
				const isKeetaProviderState = (v: unknown): v is KeetaProviderState =>
					typeof v === 'object' && v !== null && 'session' in v && 'isUnlocked' in v;

				if (isKeetaProviderState(trustedMessage.state)) {
					forwardStateToInpage(trustedMessage.state);
				}
				break;
			}
			case 'event':
				forwardEventToInpage(trustedMessage.event, trustedMessage.payload);
				break;
			case 'response': {
				const normalizedError = trustedMessage.error
					? {
						name: trustedMessage.error.name ?? 'Error',
						code: trustedMessage.error.code,
						message: trustedMessage.error.message,
						data: trustedMessage.error.data
					}
					: undefined;
				respondToInpage({
					id: trustedMessage.id,
					result: trustedMessage.result,
					error: normalizedError
				});
				break;
			}
			default:
				break;
		}

		sendResponse();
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
