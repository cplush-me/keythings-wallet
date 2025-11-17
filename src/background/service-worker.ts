// Service worker entry for MV3 extension
// Use chrome APIs directly instead of webextension-polyfill to avoid import issues

// Polyfill window for service worker context
if (typeof window === 'undefined') {
  (globalThis as { window?: typeof globalThis }).window = globalThis;
}

// Polyfill dynamic imports for Service Worker context
if (typeof (globalThis as { import?: () => Promise<never> }).import === 'undefined') {
  (globalThis as { import?: () => Promise<never> }).import = () =>
    Promise.reject(new Error('Dynamic imports are not supported in Service Workers'));
}

// Import modules that register background runtime listeners
import './session-controller';
import './wallet-provider-handler';
import { secureLogger } from '../lib/secure-logger';

const isDevelopmentBuild =
  import.meta.env.DEV ||
  (typeof process !== 'undefined' && typeof process.env?.NODE_ENV === 'string'
    ? process.env.NODE_ENV === 'development'
    : false);

const broadcastDebugLogToAllTabs = async (
  source: string,
  message: string,
  debugData?: unknown,
): Promise<void> => {
  if (!isDevelopmentBuild) {
    return;
  }
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      if (typeof tab.id === 'number') {
        try {
          await chrome.tabs.sendMessage(tab.id, { type: 'DEBUG_LOG', data: { source, message, debugData } });
        } catch (error) {
          secureLogger.debug('broadcastDebugLogToAllTabs sendMessage failed', error);
        }
      }
    }
  } catch (error) {
    secureLogger.debug('broadcastDebugLogToAllTabs tabs query failed', error);
  }
};

const isTrustedRuntimeSender = (sender: chrome.runtime.MessageSender): boolean => {
  return typeof sender?.id === 'string' && sender.id === chrome.runtime.id;
};

chrome.runtime.onInstalled.addListener(() => {
  secureLogger.warn('Keeta extension installed');
});

chrome.runtime.onSuspend.addListener(() => {
  // serviceWorkerSessionManager.lockSession();
  secureLogger.warn('Keeta extension suspended');
});

// Runtime message and response typing helpers
type RuntimeMessage =
  | { type: 'PING' }
  | { type: 'TOKEN_CREATED'; tokenAddress: string }
  | { type: 'TRANSACTION_SUBMITTED'; transactionHash?: string | null; timestamp?: number }
  | { type: 'keeta:secure-store:ping' }
  | { type: 'keeta:secure-store:direct'; requestId: string; operation: string; payload: unknown };
type RuntimeResponse = { type: 'PONG' } | { type: 'ACTIVITY_REFRESHED' } | { ok: boolean } | { requestId: string; ok: boolean; result?: unknown; error?: string };

const PONG_RESPONSE: RuntimeResponse = { type: 'PONG' };
const ACTIVITY_REFRESHED_RESPONSE: RuntimeResponse = { type: 'ACTIVITY_REFRESHED' };

const isRuntimeMessage = (value: unknown): value is RuntimeMessage => {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const candidate = value as { type?: unknown };
  return (
    candidate.type === 'PING' ||
    candidate.type === 'TOKEN_CREATED' ||
    candidate.type === 'TRANSACTION_SUBMITTED' ||
    candidate.type === 'keeta:secure-store:ping' ||
    candidate.type === 'keeta:secure-store:direct'
  );
};

// Message handler for runtime messages
chrome.runtime.onMessage.addListener(
  (message: unknown, sender: chrome.runtime.MessageSender, sendResponse: (response: RuntimeResponse) => void) => {
    if (!isRuntimeMessage(message)) {
      return false; // Let other listeners handle the message
    }

    if (!isTrustedRuntimeSender(sender)) {
      secureLogger.warn('Rejected runtime message from untrusted sender', {
        senderId: sender?.id ?? null,
        senderOrigin: sender?.origin ?? null,
      });
      sendResponse({ ok: false });
      return true;
    }

    if (message.type === 'PING') {
      sendResponse(PONG_RESPONSE);
      return true; // Indicate we handled the message
    } else if (message.type === 'TOKEN_CREATED') {
      const timestamp = Date.now();
      const eventPayload = {
        kind: 'token-created',
        tokenAddress: message.tokenAddress,
        timestamp,
      };

      chrome.storage.local.set({
        lastTokenCreation: {
          tokenAddress: message.tokenAddress,
          timestamp,
        },
        lastActivityEvent: eventPayload,
      });

      secureLogger.debug('SERVICE_WORKER token created event stored', eventPayload);
      void broadcastDebugLogToAllTabs('SERVICE_WORKER', 'TOKEN_CREATED event stored', eventPayload);

      sendResponse(ACTIVITY_REFRESHED_RESPONSE);
      return true; // Indicate we handled the message
    } else if (message.type === 'TRANSACTION_SUBMITTED') {
      const timestamp =
        typeof message.timestamp === 'number' && Number.isFinite(message.timestamp)
          ? message.timestamp
          : Date.now();

      const eventPayload = {
        kind: 'transaction-submitted',
        transactionHash: message.transactionHash ?? null,
        timestamp,
      };

      chrome.storage.local.set({
        lastTransaction: eventPayload,
        lastActivityEvent: eventPayload,
      });

      secureLogger.debug('SERVICE_WORKER transaction submitted event stored', eventPayload);
      void broadcastDebugLogToAllTabs('SERVICE_WORKER', 'TRANSACTION_SUBMITTED event stored', eventPayload);

      sendResponse(ACTIVITY_REFRESHED_RESPONSE);
      return true; // Indicate we handled the message
    } else if (message.type === 'keeta:secure-store:ping') {
      sendResponse({ ok: true });
      return true; // Indicate we handled the message
    } else if (message.type === 'keeta:secure-store:direct') {
      // For now, just return a success response to test the communication
      const response = { requestId: message.requestId, ok: true, result: 'Service worker handling secure store' };
      
      // Send response synchronously - this must be done before returning
      sendResponse(response);
      
      return true; // Indicate we handled the message
    }

    return false; // Let other listeners handle the message
  },
);


