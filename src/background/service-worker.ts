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
import Dexie from 'dexie';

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

const extensionOrigin = (() => {
  try {
    const runtimeUrl = chrome.runtime.getURL('/');
    const parsed = new URL(runtimeUrl);
    return parsed.origin;
  } catch (error) {
    secureLogger.debug('Unable to derive extension origin', error);
    return null;
  }
})();

const isTrustedRuntimeSender = (sender?: chrome.runtime.MessageSender): boolean => {
  if (!sender) {
    // Some chrome.runtime.sendMessage calls from extension pages omit sender metadata.
    return true;
  }

  if (typeof sender.id === 'string') {
    return sender.id === chrome.runtime.id;
  }

  if (extensionOrigin) {
    if (typeof sender.origin === 'string') {
      return sender.origin === extensionOrigin;
    }
    if (typeof sender.url === 'string' && sender.url.startsWith(extensionOrigin)) {
      return true;
    }
  }

  return false;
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
  | { type: 'SYNC_HISTORY'; force?: boolean }
  | { type: 'LOAD_MORE_HISTORY' };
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
    candidate.type === 'SYNC_HISTORY' ||
    candidate.type === 'LOAD_MORE_HISTORY'
  );
};

const syncHistory = async (loadMore: boolean = false): Promise<void> => {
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

    await db.transaction('rw', [db.history, db.syncState], async () => {
      // Get current sync state
      const syncStates = await db.syncState
        .where('[network+accountAddress]')
        .equals([network, accountAddress])
        .toArray();

      const currentSyncState = syncStates[0];

      secureLogger.debug('[PAGINATION] Current sync state:', {
        exists: !!currentSyncState,
        lastCursor: currentSyncState?.lastCursor,
        hasMore: currentSyncState?.hasMore,
        lastSync: currentSyncState?.lastSyncTimestamp,
      });

      // If loadMore is true but there's no more data, return early
      if (loadMore && currentSyncState && !currentSyncState.hasMore) {
        secureLogger.debug('[PAGINATION] No more history to load - hasMore is false');
        return;
      }

      // Determine cursor for pagination
      const cursor = loadMore && currentSyncState?.lastCursor ? currentSyncState.lastCursor : null;

      secureLogger.debug('[PAGINATION] Fetching with params:', {
        depth: 50,
        cursor,
        isLoadMore: loadMore,
      });

      // Fetch history page with cursor. Wrap in Dexie.waitFor so the transaction
      // stays open until the external async work completes, preventing
      // PrematureCommitError.
      const historyPage = await Dexie.waitFor(
        fetchHistoryPage(client, {
          depth: 50,
          cursor: cursor
        })
      );

      secureLogger.debug('[PAGINATION] Fetch result:', {
        recordCount: historyPage.records?.length || 0,
        newCursor: historyPage.cursor,
        hasMore: historyPage.hasMore,
      });

      if (!historyPage.records || historyPage.records.length === 0) {
        // No records returned, update sync state to mark hasMore as false
        secureLogger.debug('[PAGINATION] No records returned, updating hasMore to false');
        if (currentSyncState) {
          await db.syncState.update(currentSyncState.id!, {
            hasMore: false,
            lastSyncTimestamp: Date.now(),
          });
        } else {
          await db.syncState.add({
            network,
            accountAddress,
            lastSyncTimestamp: Date.now(),
            lastCursor: null,
            hasMore: false,
          });
        }
        return;
      }

      const entries: HistoryEntryDB[] = historyPage.records.map((record: HistoryRecord) => {
        // Create a stable fingerprint for deduplication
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

      secureLogger.debug('[PAGINATION] Created entries:', {
        totalEntries: entries.length,
        sampleFingerprints: entries.slice(0, 3).map(e => e.fingerprint),
      });

      // Check for duplicates
      const fingerprints = entries.map(e => e.fingerprint);
      const existing = await db.history
        .where('fingerprint')
        .anyOf(fingerprints)
        .toArray();

      const existingFingerprints = new Set(existing.map(e => e.fingerprint));
      const newEntries = entries.filter(e => !existingFingerprints.has(e.fingerprint));

      secureLogger.debug('[PAGINATION] Deduplication results:', {
        totalFetched: entries.length,
        alreadyExist: existing.length,
        newToAdd: newEntries.length,
        existingFingerprints: Array.from(existingFingerprints).slice(0, 5),
      });

      if (newEntries.length > 0) {
        const addedKeys = await db.history.bulkAdd(newEntries, { allKeys: true });
        secureLogger.debug('[PAGINATION] Added to IndexedDB:', {
          count: newEntries.length,
          addedKeys: addedKeys?.slice(0, 5),
        });
      } else {
        secureLogger.warn('[PAGINATION] No new entries to add - all duplicates!');
      }

      // Update sync state with new cursor and hasMore flag
      const syncStateUpdate = {
        network,
        accountAddress,
        lastSyncTimestamp: Date.now(),
        lastCursor: historyPage.cursor,
        hasMore: historyPage.hasMore,
      };

      secureLogger.debug('[PAGINATION] Updating sync state:', syncStateUpdate);

      if (currentSyncState) {
        await db.syncState.update(currentSyncState.id!, syncStateUpdate);
      } else {
        await db.syncState.add(syncStateUpdate);
      }

      secureLogger.debug('[PAGINATION] Sync complete');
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
    } else if (message.type === 'LOAD_MORE_HISTORY') {
      // Acknowledge receipt
      sendResponse({ ok: true });

      // Run sync with loadMore flag
      void syncHistory(true);

      return true;
    }

    return false; // Let other listeners handle the message
  },
);


