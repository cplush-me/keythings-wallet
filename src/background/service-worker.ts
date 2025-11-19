/// <reference types="vite/client" />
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
import { db, type HistoryEntryDB } from '../lib/db';
import { sessionController } from './session-controller';
import { UserClient } from '@keetanetwork/keetanet-client';
import { accountFromSeed, type HistoryRecord } from '@keetanetwork/wallet-core';
import { fetchHistoryPage } from '../lib/keeta-sdk-service';
import { mapNetworkToSDK } from '../lib/network-utils';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';

const isDevelopmentBuild = import.meta.env.DEV;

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
  | { type: 'keeta:secure-store:direct'; requestId: string; operation: string; payload: unknown }
  | { type: 'SYNC_HISTORY'; force?: boolean };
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
    candidate.type === 'keeta:secure-store:direct' ||
    candidate.type === 'SYNC_HISTORY'
  );
};

const syncHistory = async (_force: boolean = false): Promise<void> => {
  try {
    const state = await sessionController.getState();
    if (!state.session || state.session.isLocked) {
      secureLogger.debug('Skipping history sync: session locked or missing');
      return;
    }

    const secrets = sessionController.getSecretsForInternalUse();
    let account;

    if (secrets.mnemonic) {
      account = await accountFromSeed(secrets.mnemonic, 0);
    } else if (secrets.unlockedSeed) {
      account = await accountFromSeed(new Uint8Array(secrets.unlockedSeed), 0);
    }

    if (!account) {
      secureLogger.warn('Skipping history sync: could not derive account');
      return;
    }

    const network = state.session.network;
    const client = UserClient.fromNetwork(mapNetworkToSDK(network), account);
    const accountAddress = normalizeAccountPublicKey(account);

    if (!accountAddress) return;

    // Fetch latest history
    // For now, we just fetch the first page (depth 40) to get latest items.
    // A full sync strategy would be more complex (pagination until known hash).
    const historyPage = await fetchHistoryPage(client, { depth: 50 });

    if (!historyPage.records || historyPage.records.length === 0) {
      return;
    }

    const entries: HistoryEntryDB[] = historyPage.records.map((record: HistoryRecord) => {
      // Create a stable fingerprint for deduplication
      // We can use the record ID if available, or a hash of content
      const fingerprint = record.id || `${record.timestamp}-${record.type}-${record.amount}`;

      return {
        network,
        accountAddress,
        tokenAddress: typeof record.token === 'string' ? record.token : undefined,
        timestamp: typeof record.timestamp === 'number' ? record.timestamp : Date.now(),
        data: record,
        fingerprint,
      };
    });

    // Bulk put into IndexedDB
    // We use put to overwrite existing entries with same keys if we had a better key
    // But here we use auto-increment ID, so we need to check for duplicates manually or use a better primary key.
    // Our schema is: history: '++id, [network+accountAddress], timestamp, fingerprint'
    // We can query by fingerprint to avoid duplicates?
    // Actually, 'fingerprint' index allows us to check existence.
    // But bulkPut with auto-increment ID will just add new rows if we don't provide ID.

    // Strategy:
    // 1. Find existing fingerprints for this batch
    // 2. Filter out ones that already exist
    // 3. Add new ones

    // Optimization: Dexie's bulkPut is fast. If we want to update, we need keys.
    // Let's try to use fingerprint as a secondary check.

    await db.transaction('rw', db.history, async () => {
      const fingerprints = entries.map(e => e.fingerprint);
      const existing = await db.history
        .where('fingerprint')
        .anyOf(fingerprints)
        .toArray();

      const existingFingerprints = new Set(existing.map(e => e.fingerprint));
      const newEntries = entries.filter(e => !existingFingerprints.has(e.fingerprint));

      if (newEntries.length > 0) {
        await db.history.bulkAdd(newEntries);
        secureLogger.debug(`Synced ${newEntries.length} new history entries`);

        // Notify UI to refresh
        // We can broadcast a message or just let the UI react to DB changes (if using useLiveQuery)
        // But useLiveQuery needs a trigger sometimes if it's across tabs? 
        // Dexie handles cross-tab changes for useLiveQuery automatically!
      }
    });

  } catch (error) {
    secureLogger.error('History sync failed:', error);
  }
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

    } else if (message.type === 'SYNC_HISTORY') {
      // Acknowledge receipt
      sendResponse({ ok: true });

      // Run sync in background
      void syncHistory(message.force);

      return true;
    }

    return false; // Let other listeners handle the message
  },
);


