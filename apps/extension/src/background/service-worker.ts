// Service worker entry for MV3 extension
// CRITICAL: Import jitless Zod config FIRST before any schemas
import '~/lib/zod-config';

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
import { accountFromSeed, type HistoryRecord, fetchHistoryPage } from '../lib/keeta-sdk-service';
import { mapNetworkToSDK } from '../lib/network-utils';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import Dexie from 'dexie';
import { z } from 'zod';
import { getWalletSettings, SETTINGS_STORAGE_KEY, type WalletSettings } from '../lib/settings';
import { AssetMovement, KYC } from '@keetanetwork/anchor';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import {
	HISTORY_UNSEEN_STORAGE_KEY,
	HistoryUnseenStateSchema,
	buildHistoryUnseenScopeKey,
	defaultHistoryUnseenState
} from '../lib/history-unseen';
import type {
	MovableAsset,
	AssetLocationLike,
	KeetaAssetMovementTransaction
} from '@keetanetwork/anchor/services/asset-movement/common.js';
import { generateSignedData } from '@keetanetwork/anchor/services/kyc/common.js';

type AnchorTransferToDetails = {
	value?: string;
	recipient?: string;
	userAddress?: string;
	transactions?: {
		withdraw?: {
			id?: string;
		};
	};
} | undefined;

const isDevelopmentBuild = import.meta.env.DEV;

const broadcastDebugLogToAllTabs = async (
	source: string,
	message: string,
	debugData?: unknown
): Promise<void> => {
	if (!isDevelopmentBuild) {
		return;
	}
	try {
		const tabs = await chrome.tabs.query({});
		for (const tab of tabs) {
			if (typeof tab.id === 'number') {
				try {
					await chrome.tabs.sendMessage(tab.id, { type: 'DEBUG_LOG', data: { source, message, debugData }});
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
		return (parsed.origin);
	} catch (error) {
		secureLogger.debug('Unable to derive extension origin', error);
		return (null);
	}
})();

const isTrustedRuntimeSender = (sender?: chrome.runtime.MessageSender): boolean => {
	if (!sender) {
		// Some chrome.runtime.sendMessage calls from extension pages omit sender metadata.
		return (true);
	}

	if (typeof sender.id === 'string') {
		return (sender.id === chrome.runtime.id);
	}

	if (extensionOrigin) {
		if (typeof sender.origin === 'string') {
			return (sender.origin === extensionOrigin);
		}
		if (typeof sender.url === 'string' && sender.url.startsWith(extensionOrigin)) {
			return (true);
		}
	}

	return (false);
};

chrome.runtime.onInstalled.addListener(() => {
	secureLogger.warn('Keeta extension installed');
});

chrome.runtime.onSuspend.addListener(() => {
	// serviceWorkerSessionManager.lockSession();
	secureLogger.warn('Keeta extension suspended');
});

// Runtime message and response typing helpers
const RuntimePingMessageSchema = z.object({
	type: z.literal('PING')
});

const RuntimeTokenCreatedMessageSchema = z.object({
	type: z.literal('TOKEN_CREATED'),
	tokenAddress: z.string().min(1)
});

const OptimisticRecordSchema = z.object({
	network: z.enum(['test', 'main']),
	accountAddress: z.string(),
	tokenAddress: z.string().optional(),
	timestamp: z.number(),
	data: z.any(),
	fingerprint: z.string()
}) as z.ZodType<HistoryEntryDB>;

const RuntimeTransactionSubmittedMessageSchema = z.object({
	type: z.literal('TRANSACTION_SUBMITTED'),
	transactionHash: z.string().min(1).nullable().optional(),
	timestamp: z.number().int().optional(),
	optimisticRecord: OptimisticRecordSchema.optional()
});

const RuntimeSecureStorePingSchema = z.object({
	type: z.literal('keeta:secure-store:ping')
});

const RuntimeSecureStoreDirectSchema = z.object({
	type: z.literal('keeta:secure-store:direct'),
	requestId: z.string().min(1),
	operation: z.string().min(1),
	payload: z.unknown()
});

const RuntimeSyncHistoryMessageSchema = z.object({
	type: z.literal('SYNC_HISTORY'),
	force: z.boolean().optional()
});

const RuntimeMarkHistorySeenSchema = z.object({
	type: z.literal('MARK_HISTORY_SEEN'),
	network: z.enum(['test', 'main']),
	accountAddress: z.string().min(1)
});

const RuntimeLoadMoreHistorySchema = z.object({
	type: z.literal('LOAD_MORE_HISTORY')
});

const RuntimeAnchorTrackOutboundSchema = z.object({
	type: z.literal('ANCHOR_TRACK_OUTBOUND_TRANSFER'),
	transferId: z.string().min(1),
	asset: z.string().min(1),
	fromLocation: z.string().min(1),
	toLocation: z.string().min(1),
	network: z.enum(['test', 'main']).optional(),
	displayAmount: z.string().min(1).optional(),
	ticker: z.string().min(1).optional(),
	recipient: z.string().min(1).optional()
});

const RuntimeAnchorFxSwapStatusSchema = z.object({
	type: z.literal('ANCHOR_FX_SWAP_STATUS'),
	exchangeId: z.string().min(1),
	status: z.string().min(1),
	fromToken: z.string().min(1),
	toToken: z.string().min(1),
	sendAmount: z.string().min(1),
	sendTicker: z.string().min(1).optional(),
	receiveAmount: z.string().min(1),
	receiveTicker: z.string().min(1).optional(),
	updatedAt: z.number().int()
});

const RuntimeCertificateStartPollingSchema = z.object({
	type: z.literal('CERTIFICATE_START_POLLING'),
	providerId: z.string().min(1),
	regionCode: z.string().min(1),
	requestId: z.string().min(1),
	webURL: z.string().optional()
});

const RuntimeMessageSchema = z.union([
	RuntimePingMessageSchema,
	RuntimeTokenCreatedMessageSchema,
	RuntimeTransactionSubmittedMessageSchema,
	RuntimeSecureStorePingSchema,
	RuntimeSecureStoreDirectSchema,
	RuntimeSyncHistoryMessageSchema,
	RuntimeMarkHistorySeenSchema,
	RuntimeLoadMoreHistorySchema,
	RuntimeAnchorTrackOutboundSchema,
	RuntimeAnchorFxSwapStatusSchema,
	RuntimeCertificateStartPollingSchema
]);

type RuntimeMessage = z.infer<typeof RuntimeMessageSchema>;
type RuntimeResponse = { type: 'PONG' } | { type: 'ACTIVITY_REFRESHED' } | { ok: boolean } | { requestId: string; ok: boolean; result?: unknown; error?: string };

const PONG_RESPONSE: RuntimeResponse = { type: 'PONG' };
const ACTIVITY_REFRESHED_RESPONSE: RuntimeResponse = { type: 'ACTIVITY_REFRESHED' };

const parseRuntimeMessage = (value: unknown): RuntimeMessage | null => {
	const result = RuntimeMessageSchema.safeParse(value);
	if (!result.success) {
		if (isDevelopmentBuild) {
			secureLogger.debug('Rejected invalid runtime message payload', {
				issues: result.error.issues
			});
		}
		return (null);
	}
	return (result.data);
};

const loadHistoryUnseenState = async () => {
	try {
		const stored = await chrome.storage.local.get([HISTORY_UNSEEN_STORAGE_KEY]);
		const raw = (stored as { [key: string]: unknown })[HISTORY_UNSEEN_STORAGE_KEY];
		if (raw === undefined) {
			return (defaultHistoryUnseenState());
		}

		const parsed = HistoryUnseenStateSchema.safeParse(raw);
		if (parsed.success) {
			return (parsed.data);
		}
	} catch (error) {
		secureLogger.warn('Failed to load unseen history state', error);
	}

	return (defaultHistoryUnseenState());
};

const persistHistoryUnseenState = async (state: unknown): Promise<void> => {
	const parsed = HistoryUnseenStateSchema.safeParse(state);
	if (!parsed.success) {
		secureLogger.warn('Rejected invalid unseen history state payload', {
			issues: parsed.error.issues
		});
		return;
	}

	try {
		await chrome.storage.local.set({
			[HISTORY_UNSEEN_STORAGE_KEY]: parsed.data
		});
	} catch (error) {
		secureLogger.warn('Failed to persist unseen history state', error);
	}
};

const incrementHistoryUnseenForScope = async (payload: {
	network: 'test' | 'main';
	accountAddress: string;
	timestamp: number;
}): Promise<void> => {
	const normalizedAccount = normalizeAccountPublicKey(payload.accountAddress);
	if (!normalizedAccount) {
		return;
	}

	const timestamp =
		typeof payload.timestamp === 'number' && Number.isFinite(payload.timestamp) && payload.timestamp > 0
			? payload.timestamp
			: Date.now();

	const scopeKey = buildHistoryUnseenScopeKey({
		network: payload.network,
		accountAddress: normalizedAccount
	});

	const state = await loadHistoryUnseenState();
	const existingScope = state.stateByScope[scopeKey];

	if (!existingScope) {
		state.stateByScope[scopeKey] = {
			count: 1,
			lastSeenTimestamp: timestamp
		};
		await persistHistoryUnseenState(state);
		return;
	}

	const lastSeenTimestamp =
		typeof existingScope.lastSeenTimestamp === 'number'
			? existingScope.lastSeenTimestamp
			: timestamp;

	if (timestamp <= lastSeenTimestamp) {
		return;
	}

	state.stateByScope[scopeKey] = {
		...existingScope,
		count: existingScope.count + 1
	};

	await persistHistoryUnseenState(state);
};

const updateHistoryUnseenAfterSync = async (
	network: 'test' | 'main',
	accountAddress: string,
	newEntryTimestamps: number[],
	loadMore: boolean
): Promise<void> => {
	if (loadMore) {
		return;
	}

	const scopeKey = buildHistoryUnseenScopeKey({ network, accountAddress });
	const state = await loadHistoryUnseenState();
	const existingScope = state.stateByScope[scopeKey];

	if (!existingScope) {
		const maxTimestamp = newEntryTimestamps.length > 0
			? Math.max(...newEntryTimestamps.filter((value) => typeof value === 'number' && Number.isFinite(value)))
			: Date.now();

		state.stateByScope[scopeKey] = {
			count: 0,
			lastSeenTimestamp: Number.isFinite(maxTimestamp) ? maxTimestamp : Date.now()
		};
		await persistHistoryUnseenState(state);
		return;
	}

	if (newEntryTimestamps.length === 0) {
		return;
	}

	const lastSeenTimestamp =
		typeof existingScope.lastSeenTimestamp === 'number'
			? existingScope.lastSeenTimestamp
			: Date.now();

	let increment = 0;
	for (const timestamp of newEntryTimestamps) {
		if (typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp > lastSeenTimestamp) {
			increment += 1;
		}
	}

	if (increment === 0) {
		return;
	}

	state.stateByScope[scopeKey] = {
		...existingScope,
		count: existingScope.count + increment
	};

	await persistHistoryUnseenState(state);
};

const runHistorySyncTransaction = async (
	client: UserClient,
	network: 'test' | 'main',
	accountAddress: string,
	loadMore: boolean
): Promise<void> => {
	const normalizedAccount = normalizeAccountPublicKey(accountAddress);
	if (!normalizedAccount) {
		return;
	}

	const newEntryTimestamps: number[] = [];

	await db.transaction('rw', [db.history, db.syncState], async () => {
		// Get current sync state
		const syncStates = await db.syncState
			.where('[network+accountAddress]')
			.equals([network, normalizedAccount])
			.toArray();

		const currentSyncState = syncStates[0];

		secureLogger.debug('[PAGINATION] Current sync state:', {
			exists: !!currentSyncState,
			lastCursor: currentSyncState?.lastCursor,
			hasMore: currentSyncState?.hasMore,
			lastSync: currentSyncState?.lastSyncTimestamp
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
			isLoadMore: loadMore
		});

		// Fetch history page with cursor. Wrap in Dexie.waitFor so the transaction
		// stays open until the external async work completes, preventing
		// PrematureCommitError.
		const historyPage = await Dexie.waitFor(
			fetchHistoryPage(client, {
				depth: 50,
				cursor
			})
		);

		secureLogger.debug('[PAGINATION] Fetch result:', {
			recordCount: historyPage.records?.length || 0,
			newCursor: historyPage.cursor,
			hasMore: historyPage.hasMore
		});

		if (!historyPage.records || historyPage.records.length === 0) {
			// No records returned, update sync state to mark hasMore as false
			secureLogger.debug('[PAGINATION] No records returned, updating hasMore to false');
			if (currentSyncState?.id !== undefined) {
				await db.syncState.update(currentSyncState.id, {
					hasMore: false,
					lastSyncTimestamp: Date.now()
				});
			} else {
				await db.syncState.add({
					network,
					accountAddress: normalizedAccount,
					lastSyncTimestamp: Date.now(),
					lastCursor: null,
					hasMore: false
				});
			}
			return;
		}

		const entries: HistoryEntryDB[] = historyPage.records.map((record: HistoryRecord) => {
			// Create a stable fingerprint for deduplication
			const fingerprint =
				typeof record.id === 'string' && record.id.length > 0
					? record.id
					: `${record.timestamp}-${record.type}-${record.amount}`;

			return ({
				network,
				accountAddress: normalizedAccount,
				tokenAddress: typeof record.token === 'string' ? record.token : undefined,
				timestamp: typeof record.timestamp === 'number' ? record.timestamp : Date.now(),
				data: record,
				fingerprint
			});
		});

		secureLogger.debug('[PAGINATION] Created entries:', {
			totalEntries: entries.length,
			sampleFingerprints: entries.slice(0, 3).map((e) => e.fingerprint)
		});

		// Check for duplicates
		const fingerprints = entries.map((e) => e.fingerprint);
		const existing = await db.history.where('fingerprint').anyOf(fingerprints).toArray();

		const existingFingerprints = new Set(existing.map((e) => e.fingerprint));
		const newEntries = entries.filter((e) => !existingFingerprints.has(e.fingerprint));

		secureLogger.debug('[PAGINATION] Deduplication results:', {
			totalFetched: entries.length,
			alreadyExist: existing.length,
			newToAdd: newEntries.length,
			existingFingerprints: Array.from(existingFingerprints).slice(0, 5)
		});

		if (newEntries.length > 0) {
			for (const entry of newEntries) {
				newEntryTimestamps.push(entry.timestamp);
			}

			const addedKeys = await db.history.bulkAdd(newEntries, { allKeys: true });
			secureLogger.debug('[PAGINATION] Added to IndexedDB:', {
				count: newEntries.length,
				addedKeys: addedKeys?.slice(0, 5)
			});
		} else {
			secureLogger.warn('[PAGINATION] No new entries to add - all duplicates!');
		}

		// Update sync state with new cursor and hasMore flag
		const syncStateUpdate = {
			network,
			accountAddress: normalizedAccount,
			lastSyncTimestamp: Date.now(),
			lastCursor: historyPage.cursor,
			hasMore: historyPage.hasMore
		};

		secureLogger.debug('[PAGINATION] Updating sync state:', syncStateUpdate);

		if (currentSyncState?.id !== undefined) {
			await db.syncState.update(currentSyncState.id, syncStateUpdate);
		} else {
			await db.syncState.add(syncStateUpdate);
		}

		secureLogger.debug('[PAGINATION] Sync complete');
	});

	await updateHistoryUnseenAfterSync(network, normalizedAccount, newEntryTimestamps, loadMore);
};

const createAssetMovementClientForSession = async () => {
	try {
		const state = await sessionController.getState();
		if (!state.session || state.session.isLocked) {
			secureLogger.debug('Anchor tracking: skipping client creation because session is locked or missing');
			return (null);
		}

		const secrets = sessionController.getSecretsForInternalUse();
		let account;

		if (secrets.mnemonic) {
			account = await accountFromSeed(secrets.mnemonic, 0);
		} else if (secrets.unlockedSeed) {
			account = await accountFromSeed(new Uint8Array(secrets.unlockedSeed), 0);
		}

		if (!account) {
			secureLogger.warn('Anchor tracking: could not derive account from session secrets');
			return (null);
		}

		const network = state.session.network;
		if (network !== 'main' && network !== 'test') {
			secureLogger.debug('Anchor tracking: unsupported network for AssetMovement client', { network });
			return (null);
		}

		const client = UserClient.fromNetwork(mapNetworkToSDK(network), account);

		try {
			return (new AssetMovement.Client(client));
		} catch (error) {
			secureLogger.warn('Anchor tracking: failed to initialize AssetMovement client', error);
			return (null);
		}
	} catch (error) {
		secureLogger.error('Anchor tracking: unexpected error while creating AssetMovement client', error);
		return (null);
	}
};

const isAnchorTransferFinal = (transaction: KeetaAssetMovementTransaction): boolean => {
	const status = (transaction.status || '').toLowerCase();
	if (!status) {
		return (false);
	}

	if (
		status.includes('failed') ||
		status.includes('error') ||
		status.includes('cancelled') ||
		status.includes('canceled') ||
		status.includes('completed') ||
		status.includes('final')
	) {
		return (true);
	}

	const withdrawTx = transaction.to?.transactions?.withdraw;
	if (withdrawTx && typeof withdrawTx.id === 'string' && withdrawTx.id.length > 0) {
		return (true);
	}

	return (false);
};

const pollAnchorOutboundStatus = async (payload: z.infer<typeof RuntimeAnchorTrackOutboundSchema>): Promise<void> => {
	const client = await createAssetMovementClientForSession();
	if (!client) {
		return;
	}

	let sessionNetwork: 'test' | 'main' | null = null;
	let sessionAccountAddress: string | null = null;
	try {
		const state = await sessionController.getState();
		if (!state.session || state.session.isLocked) {
			return;
		}
		const network = state.session.network;
		if (network !== 'test' && network !== 'main') {
			return;
		}
		sessionNetwork = network;

		const secrets = sessionController.getSecretsForInternalUse();
		let account;
		if (secrets.mnemonic) {
			account = await accountFromSeed(secrets.mnemonic, 0);
		} else if (secrets.unlockedSeed) {
			account = await accountFromSeed(new Uint8Array(secrets.unlockedSeed), 0);
		}
		const accountAddress = normalizeAccountPublicKey(account);
		if (!accountAddress) {
			return;
		}
		sessionAccountAddress = accountAddress;
	} catch {
		return;
	}

	const fromLocation = payload.fromLocation as AssetLocationLike;
	const toLocation = payload.toLocation as AssetLocationLike;
	const asset = payload.asset as MovableAsset;

	try {
		const providers = await client.getProvidersForTransfer({
			asset,
			from: fromLocation,
			to: toLocation
		});

		if (!providers || providers.length === 0) {
			secureLogger.warn('Anchor tracking: no providers available for outbound status polling', {
				asset,
				fromLocation,
				toLocation
			});
			return;
		}

		const provider = providers[0];

		const maxAttempts = 6;
		const baseDelayMs = 15000;
		let lastStatus: string | null = null;

		for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
			try {
				const response = await provider.getTransferStatus({ id: payload.transferId });
				const transaction = response.transaction;

				if (!transaction) {
					secureLogger.warn('Anchor tracking: getTransferStatus returned response without transaction', {
						transferId: payload.transferId,
						response
					});
					break;
				}

				const status = transaction.status;

				if (status !== lastStatus) {
					lastStatus = status;
					const timestamp = Date.now();

					const toDetails = transaction.to as AnchorTransferToDetails;

					const withdrawTx = toDetails?.transactions?.withdraw;
					const evmTxHash =
						withdrawTx && typeof withdrawTx.id === 'string' && withdrawTx.id.trim().length > 0
							? withdrawTx.id.trim()
							: undefined;

					const payloadRecipient =
						typeof payload.recipient === 'string' && payload.recipient.trim().length > 0
							? payload.recipient.trim()
							: undefined;

					const toRecipient =
						typeof toDetails?.recipient === 'string' && toDetails.recipient.trim().length > 0
							? toDetails.recipient.trim()
							: typeof toDetails?.userAddress === 'string' && toDetails.userAddress.trim().length > 0
								? toDetails.userAddress.trim()
								: undefined;

					const recipient = payloadRecipient ?? toRecipient;

					const toValue = typeof toDetails?.value === 'string' && toDetails.value.trim().length > 0
						? toDetails.value.trim()
						: undefined;

					const displayAmount =
						typeof payload.displayAmount === 'string' && payload.displayAmount.trim().length > 0
							? payload.displayAmount.trim()
							: toValue;

					const eventPayload = {
						kind: 'anchor-outbound-status',
						transferId: transaction.id,
						status: transaction.status,
						asset: payload.asset,
						displayAmount,
						ticker:
							typeof payload.ticker === 'string' && payload.ticker.trim().length > 0
								? payload.ticker.trim()
								: undefined,
						recipient,
						evmTxHash,
						updatedAt: timestamp
					};

					// Persist a minimal, non-sensitive status record to IndexedDB history
					if (sessionNetwork && sessionAccountAddress) {
						const fingerprint = `anchor-outbound:${transaction.id}`;
						const historyRecord: HistoryEntryDB = {
							network: sessionNetwork,
							accountAddress: sessionAccountAddress,
							tokenAddress: typeof payload.asset === 'string' ? payload.asset : undefined,
							timestamp,
							data: {
								timestamp,
								operationType: 'ANCHOR_PAYOUT',
								amount: displayAmount,
								token: payload.asset,
								from: sessionAccountAddress,
								to: recipient,
								method: {
									transferId: transaction.id,
									status: transaction.status,
									evmTxHash
								}
							},
							fingerprint
						};

						void db.history
							.where('fingerprint')
							.equals(fingerprint)
							.first()
							.then((existing) => {
								if (existing?.id !== undefined) {
									return (db.history.update(existing.id, historyRecord));
								}
								return (db.history.add(historyRecord));
							})
							.catch(() => {
								// ignore persistence failures
							});
					}

					void chrome.storage.local.set({
						lastAnchorOutboundStatus: eventPayload,
						lastActivityEvent: eventPayload
					});

					secureLogger.debug('SERVICE_WORKER anchor outbound status stored', eventPayload);
					void broadcastDebugLogToAllTabs('SERVICE_WORKER', 'ANCHOR_OUTBOUND_STATUS', eventPayload);
				}

				if (isAnchorTransferFinal(transaction)) {
					secureLogger.debug('Anchor tracking: transfer reached final status, stopping polling', {
						transferId: payload.transferId,
						status: transaction.status
					});
					break;
				}
			} catch (error) {
				secureLogger.warn('Anchor tracking: getTransferStatus request failed', {
					transferId: payload.transferId,
					attempt,
					error
				});
				break;
			}

			if (attempt < maxAttempts - 1) {
				const delayMs = baseDelayMs * (attempt + 1);
				await new Promise((resolve) => setTimeout(resolve, delayMs));
			}
		}
	} catch (error) {
		secureLogger.error('Anchor tracking: unexpected error during status polling', {
			transferId: payload.transferId,
			error
		});
	}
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

		if (!accountAddress) { return; }

		await runHistorySyncTransaction(client, network, accountAddress, loadMore);
	} catch (error) {
		secureLogger.error('History sync failed:', error);
	}
};

// Certificate verification polling storage key
const PENDING_CERTIFICATE_VERIFICATION_KEY = 'keythings:certificates:pending-verification';
const CERTIFICATE_STATUS_KEY = 'keythings:certificates:status';

type GetCertificatesRequest = Parameters<InstanceType<typeof KYC.Client>['getCertificates']>[1];

const pollCertificateVerification = async (
	payload: z.infer<typeof RuntimeCertificateStartPollingSchema>
): Promise<void> => {
	secureLogger.debug('[CertificatePolling] Starting background certificate verification polling', {
		providerId: payload.providerId,
		regionCode: payload.regionCode,
		requestId: payload.requestId
	});

	try {
		const state = await sessionController.getState();
		if (!state.session || state.session.isLocked) {
			secureLogger.debug('[CertificatePolling] Session locked, skipping');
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
			secureLogger.warn('[CertificatePolling] Could not derive account');
			return;
		}

		const network = state.session.network;
		const client = UserClient.fromNetwork(mapNetworkToSDK(network), account);
		const kycClient = new KYC.Client(client);

		// Create signed request for certificate retrieval
		// eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
		const signed = await generateSignedData(account as any);
		const keetaAccount = account as { publicKeyString: { get: () => string }};
		const request = {
			account: keetaAccount.publicKeyString.get(),
			countryCodes: [payload.regionCode],
			signed,
			id: payload.requestId
		} as GetCertificatesRequest;

		// Poll for certificates
		const maxAttempts = 60;
		const baseDelayMs = 2000;

		for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
			// Check if session is still valid
			const currentState = await sessionController.getState();
			if (!currentState.session || currentState.session.isLocked) {
				secureLogger.debug('[CertificatePolling] Session locked during polling, stopping');
				return;
			}

			try {
				const response = await kycClient.getCertificates(
					payload.providerId as unknown as Parameters<typeof kycClient['getCertificates']>[0],
					request
				);

				if ((response as { ok?: boolean }).ok) {
					const results = (response as { results?: unknown[] }).results ?? [];
					secureLogger.debug('[CertificatePolling] Received certificates', { count: results.length });

					if (results.length > 0) {
						// Apply certificates to the account
						let savedCount = 0;
						for (const entry of results) {
							try {
								const certEntry = entry as {
									certificate?: InstanceType<typeof KeetaNet.lib.Utils.Certificate.Certificate>;
									intermediates?: Set<InstanceType<typeof KeetaNet.lib.Utils.Certificate.Certificate>>;
								};

								if (!certEntry.certificate) {
									continue;
								}

								const bundle =
									certEntry.intermediates && certEntry.intermediates.size > 0
										? new KeetaNet.lib.Utils.Certificate.Certificate.Bundle(certEntry.intermediates)
										: null;

								await client.modifyCertificate(
									KeetaNet.lib.Block.AdjustMethod.ADD,
									certEntry.certificate,
									bundle
								);
								savedCount += 1;
							} catch (certError) {
								secureLogger.error('[CertificatePolling] Failed to save certificate on-chain', certError);
							}
						}

						// Store success status and clear pending verification
						void chrome.storage.local.set({
							[CERTIFICATE_STATUS_KEY]: {
								status: 'success',
								count: savedCount,
								timestamp: Date.now()
							}
						});
						void chrome.storage.local.remove([PENDING_CERTIFICATE_VERIFICATION_KEY]);

						secureLogger.debug('[CertificatePolling] Certificates saved successfully', { count: savedCount });
						return;
					}

					// No certificates yet, continue polling
				}

				// Check for retryAfter hint from the response
				const retryAfterRaw = (response as { retryAfter?: number }).retryAfter;
				const retryAfter = typeof retryAfterRaw === 'number' && retryAfterRaw > 0 ? retryAfterRaw : baseDelayMs;

				await new Promise((resolve) => setTimeout(resolve, retryAfter));
			} catch (pollError) {
				secureLogger.warn('[CertificatePolling] Poll attempt failed', { attempt, error: pollError });

				// Continue polling unless it's a fatal error
				if (attempt < maxAttempts - 1) {
					await new Promise((resolve) => setTimeout(resolve, baseDelayMs * 2));
				}
			}
		}

		// Max attempts reached
		secureLogger.warn('[CertificatePolling] Max polling attempts reached');
		void chrome.storage.local.set({
			[CERTIFICATE_STATUS_KEY]: {
				status: 'timeout',
				message: 'Verification polling timed out. If you completed verification, your certificate may appear later.',
				timestamp: Date.now()
			}
		});
		void chrome.storage.local.remove([PENDING_CERTIFICATE_VERIFICATION_KEY]);
	} catch (error) {
		secureLogger.error('[CertificatePolling] Unexpected error during polling', error);
		void chrome.storage.local.set({
			[CERTIFICATE_STATUS_KEY]: {
				status: 'error',
				message: 'Certificate verification failed unexpectedly.',
				timestamp: Date.now()
			}
		});
		void chrome.storage.local.remove([PENDING_CERTIFICATE_VERIFICATION_KEY]);
	}
};

// Message handler for runtime messages
chrome.runtime.onMessage.addListener(
	(message: unknown, sender: chrome.runtime.MessageSender, sendResponse: (response: RuntimeResponse) => void) => {

		const runtimeMessage = parseRuntimeMessage(message);
		if (!runtimeMessage) {
			return (false); // Let other listeners handle the message
		}

		if (!isTrustedRuntimeSender(sender)) {
			secureLogger.warn('Rejected runtime message from untrusted sender', {
				senderId: sender?.id ?? null,
				senderOrigin: sender?.origin ?? null
			});
			sendResponse({ ok: false });
			return (true);
		}

		if (runtimeMessage.type === 'PING') {
			sendResponse(PONG_RESPONSE);
			return (true); // Indicate we handled the message
		} else if (runtimeMessage.type === 'TOKEN_CREATED') {
			const timestamp = Date.now();
			const eventPayload = {
				kind: 'token-created',
				tokenAddress: runtimeMessage.tokenAddress,
				timestamp
			};

			void chrome.storage.local.set({
				lastTokenCreation: {
					tokenAddress: runtimeMessage.tokenAddress,
					timestamp
				},
				lastActivityEvent: eventPayload
			});

			secureLogger.debug('SERVICE_WORKER token created event stored', eventPayload);
			void broadcastDebugLogToAllTabs('SERVICE_WORKER', 'TOKEN_CREATED event stored', eventPayload);

			sendResponse(ACTIVITY_REFRESHED_RESPONSE);
			return (true); // Indicate we handled the message
		} else if (runtimeMessage.type === 'TRANSACTION_SUBMITTED') {
			const timestamp =
				typeof runtimeMessage.timestamp === 'number' && Number.isFinite(runtimeMessage.timestamp)
					? runtimeMessage.timestamp
					: Date.now();

			const eventPayload = {
				kind: 'transaction-submitted',
				transactionHash: runtimeMessage.transactionHash ?? null,
				timestamp
			};

			void chrome.storage.local.set({
				lastTransaction: eventPayload,
				lastActivityEvent: eventPayload
			});

			secureLogger.debug('SERVICE_WORKER transaction submitted event stored', eventPayload);
			void broadcastDebugLogToAllTabs('SERVICE_WORKER', 'TRANSACTION_SUBMITTED event stored', eventPayload);

			// Insert optimistic record if provided
			const optimisticRecord = runtimeMessage.optimisticRecord;
			if (optimisticRecord) {
				void db.history.add(optimisticRecord).then(() => {
					secureLogger.debug('SERVICE_WORKER optimistic history record inserted', {
						fingerprint: optimisticRecord.fingerprint
					});

					void incrementHistoryUnseenForScope({
						network: optimisticRecord.network,
						accountAddress: optimisticRecord.accountAddress,
						timestamp: optimisticRecord.timestamp
					});
				}).catch((error: unknown) => {
					// Log but don't fail - it's okay if optimistic insert fails (e.g., duplicate)
					secureLogger.warn('SERVICE_WORKER failed to insert optimistic history record', error);
				});
			} else {
				void (async () => {
					try {
						const state = await sessionController.getState();
						if (!state.session || state.session.isLocked) {
							return;
						}

						const network = state.session.network;
						if (network !== 'test' && network !== 'main') {
							return;
						}

						const accountAddress = normalizeAccountPublicKey(state.session.account.publicKeyString);
						if (!accountAddress) {
							return;
						}

						await incrementHistoryUnseenForScope({
							network,
							accountAddress,
							timestamp
						});
					} catch (error) {
						secureLogger.warn('SERVICE_WORKER failed to increment unseen history for transaction-submitted', error);
					}
				})();
			}

			sendResponse(ACTIVITY_REFRESHED_RESPONSE);
			return (true); // Indicate we handled the message
		} else if (runtimeMessage.type === 'keeta:secure-store:ping') {
			sendResponse({ ok: true });
			return (true); // Indicate we handled the message

		} else if (runtimeMessage.type === 'SYNC_HISTORY') {
			// Acknowledge receipt
			sendResponse({ ok: true });

			// Run sync in background
			void syncHistory(false);

			return (true);
		} else if (runtimeMessage.type === 'MARK_HISTORY_SEEN') {
			sendResponse({ ok: true });

			const normalizedAccount = normalizeAccountPublicKey(runtimeMessage.accountAddress);
			if (!normalizedAccount) {
				return (true);
			}

			void (async () => {
				const scopeKey = buildHistoryUnseenScopeKey({
					network: runtimeMessage.network,
					accountAddress: normalizedAccount
				});
				const state = await loadHistoryUnseenState();
				state.stateByScope[scopeKey] = {
					count: 0,
					lastSeenTimestamp: Date.now()
				};
				await persistHistoryUnseenState(state);
			})();

			return (true);
		} else if (runtimeMessage.type === 'LOAD_MORE_HISTORY') {
			// Acknowledge receipt
			sendResponse({ ok: true });

			// Run sync with loadMore flag
			void syncHistory(true);

			return (true);
		} else if (runtimeMessage.type === 'ANCHOR_TRACK_OUTBOUND_TRANSFER') {
			sendResponse({ ok: true });

			void pollAnchorOutboundStatus(runtimeMessage);

			return (true);
		} else if (runtimeMessage.type === 'ANCHOR_FX_SWAP_STATUS') {
			const eventPayload = {
				kind: 'anchor-fx-swap-status',
				exchangeId: runtimeMessage.exchangeId,
				status: runtimeMessage.status,
				fromToken: runtimeMessage.fromToken,
				toToken: runtimeMessage.toToken,
				sendAmount: runtimeMessage.sendAmount,
				sendTicker: runtimeMessage.sendTicker,
				receiveAmount: runtimeMessage.receiveAmount,
				receiveTicker: runtimeMessage.receiveTicker,
				updatedAt: runtimeMessage.updatedAt
			};

			void chrome.storage.local.set({
				lastAnchorFxSwapStatus: eventPayload,
				lastActivityEvent: eventPayload
			});

			secureLogger.debug('SERVICE_WORKER anchor FX swap status stored', eventPayload);
			void broadcastDebugLogToAllTabs('SERVICE_WORKER', 'ANCHOR_FX_SWAP_STATUS', eventPayload);

			sendResponse({ ok: true });
			return (true);
		} else if (runtimeMessage.type === 'CERTIFICATE_START_POLLING') {

			secureLogger.debug('[CertificatePolling] Received CERTIFICATE_START_POLLING message', {
				providerId: runtimeMessage.providerId,
				regionCode: runtimeMessage.regionCode,
				requestId: runtimeMessage.requestId
			});
			sendResponse({ ok: true });

			void pollCertificateVerification(runtimeMessage);

			return (true);
		}

		return (false); // Let other listeners handle the message
	}
);

const updateSidePanelBehavior = (layout: 'popup' | 'sidepanel') => {
	// Check if sidePanel API is available (Chrome 114+)
	if (chrome.sidePanel && typeof chrome.sidePanel.setPanelBehavior === 'function') {
		chrome.sidePanel
			.setPanelBehavior({
				openPanelOnActionClick: layout === 'sidepanel'
			})
			.catch((error: unknown) => {
				secureLogger.warn('Failed to set side panel behavior:', error);
			});
	}
};

// Initialize side panel behavior on startup
chrome.runtime.onStartup.addListener(async () => {
	try {
		const settings = await getWalletSettings();
		if (settings.defaultLayout) {
			updateSidePanelBehavior(settings.defaultLayout);
		}
	} catch (error) {
		secureLogger.warn('Failed to initialize side panel behavior on startup:', error);
	}
});

// Listen for settings changes to update side panel behavior
chrome.storage.onChanged.addListener((changes, areaName) => {
	if (areaName === 'local' && changes[SETTINGS_STORAGE_KEY]) {
		const newValue = changes[SETTINGS_STORAGE_KEY].newValue as WalletSettings | undefined;
		if (newValue?.defaultLayout) {
			updateSidePanelBehavior(newValue.defaultLayout);
		}
	}
});

// Also check on install/update to ensure correct state
chrome.runtime.onInstalled.addListener(async () => {
	try {
		const settings = await getWalletSettings();
		if (settings.defaultLayout) {
			updateSidePanelBehavior(settings.defaultLayout);
		}
	} catch (error) {
		secureLogger.warn('Failed to initialize side panel behavior on install:', error);
	}
});
