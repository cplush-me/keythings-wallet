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
import { runBackgroundMessageSync } from './background-sync';
import { UserClient } from '@keetanetwork/keetanet-client';
import { accountFromSeed, type HistoryRecord, fetchHistoryPage } from '../lib/keeta-sdk-service';
import { mapNetworkToSDK } from '../lib/network-utils';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { z } from 'zod';
import { getWalletSettings, SETTINGS_STORAGE_KEY, type WalletSettings } from '../lib/settings';
import { AssetMovement, KYC, lib as AnchorLib, getDefaultResolverConfig } from '../lib/platform/keeta-anchor';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { packQuickMessage, unpackQuickMessage } from '@keetanetwork/wallet-core';
import { KeetaAddressSchema } from '../lib/input-validation';
import {
	HISTORY_UNSEEN_STORAGE_KEY,
	HistoryUnseenStateSchema,
	buildHistoryUnseenScopeKey,
	defaultHistoryUnseenState
} from '../lib/history-unseen';
import { resolveOperationType } from '../lib/history-normalization';
import type {
	MovableAsset,
	AssetLocationLike,
	KeetaAssetMovementTransaction
} from '@keetanetwork/anchor/services/asset-movement/common.js';
import { generateSignedData } from '@keetanetwork/anchor/services/kyc/common.js';
import { SECURE_STORE_OPERATIONS } from '../lib/secure-store-bridge';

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

const extensionOrigin = (() => {
	try {
		const runtimeUrl = chrome.runtime.getURL('/');
		const parsed = new URL(runtimeUrl);
		return (parsed.origin);
	} catch {
		secureLogger.warn('Unable to derive extension origin');
		return (null);
	}
})();

const HISTORY_SYNC_RATE_LIMIT_MS = 3_000;
const CERTIFICATE_POLL_RATE_LIMIT_MS = 5_000;
const historySyncRateLimitBySender = new Map<string, number>();
const certificatePollRateLimitBySender = new Map<string, number>();

const isRateLimited = (bucket: Map<string, number>, key: string, windowMs: number): boolean => {
	const now = Date.now();
	const last = bucket.get(key);
	if (last && now - last < windowMs) {
		return (true);
	}
	bucket.set(key, now);
	return (false);
};

const getRateLimitKey = (sender?: chrome.runtime.MessageSender): string => {
	if (sender?.tab?.id !== undefined) {
		return (`tab:${sender.tab.id}`);
	}
	if (sender?.origin) {
		return (`origin:${sender.origin}`);
	}
	if (sender?.url) {
		return (`url:${sender.url}`);
	}
	return ('unknown');
};

const isTrustedRuntimeSender = (sender?: chrome.runtime.MessageSender): boolean => {
	if (!sender) {
		return (false);
	}

	if (sender.id !== chrome.runtime.id) {
		return (false);
	}

	// Tab contexts (content scripts / pages)
	if (sender.tab && typeof sender.tab.id === 'number') {
		// Only allow top-level frames
		if (sender.frameId !== undefined && sender.frameId !== 0) {
			return (false);
		}

		if (typeof sender.origin !== 'string' || typeof sender.tab.url !== 'string') {
			return (false);
		}

		try {
			const tabOrigin = new URL(sender.tab.url).origin;
			return (tabOrigin === sender.origin);
		} catch {
			return (false);
		}
	}

	// Extension pages (popup/sidepanel/options)
	if (extensionOrigin) {
		if (typeof sender.origin === 'string' && sender.origin === extensionOrigin) {
			return (true);
		}
		if (typeof sender.url === 'string' && sender.url.startsWith(extensionOrigin)) {
			return (true);
		}
	}

	return (false);
};

type MessagingKeyAlgorithm = 'ed25519' | 'secp256k1';
const { AccountKeyAlgorithm } = KeetaNet.lib.Account;
type AccountKeyAlgorithmValue = (typeof AccountKeyAlgorithm)[keyof typeof AccountKeyAlgorithm];

type MessagingDebugStage = 'start' | 'success' | 'error';
type MessagingDebugSource = 'pack' | 'unpack';
interface MessagingDebugEntry {
	timestamp: number;
	source: MessagingDebugSource;
	stage: MessagingDebugStage;
	metadata: { [key: string]: unknown };
}

interface MessagingDebugState {
	logs: MessagingDebugEntry[];
	push: (entry: MessagingDebugEntry) => void;
}

const messagingDebugState: MessagingDebugState = (() => {
	const globalRef = globalThis as { __keetaMessagingDebug?: MessagingDebugState };
	if (globalRef.__keetaMessagingDebug) {
		return (globalRef.__keetaMessagingDebug);
	}

	const state: MessagingDebugState = {
		logs: [],
		push(entry) {
			state.logs.push(entry);
			if (state.logs.length > 100) {
				state.logs.shift();
			}
		}
	};

	globalRef.__keetaMessagingDebug = state;
	return (state);
})();

const recordMessagingDebug = (
	source: MessagingDebugSource,
	stage: MessagingDebugStage,
	metadata: { [key: string]: unknown }
): void => {
	try {
		messagingDebugState.push({
			timestamp: Date.now(),
			source,
			stage,
			metadata
		});
	} catch {
		// Never throw from debug logging
	}
};

function base64ToBytes(base64: string): Uint8Array {
	const binString = atob(base64.replace(/-/g, '+').replace(/_/g, '/'));
	return (Uint8Array.from(binString, (m) => m.codePointAt(0) ?? 0));
}


const MAX_V4_PLAINTEXT_BYTES = 148;
const accountIndexCache = new Map<string, number>();

const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean => {
	if (a.length !== b.length) { return (false); }
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) { return (false); }
	}
	return (true);
};



const resolveMessagingAlgorithm = (keyType: AccountKeyAlgorithmValue): MessagingKeyAlgorithm => {
	if (keyType === AccountKeyAlgorithm.ED25519) {
		return ('ed25519');
	}
	if (keyType === AccountKeyAlgorithm.ECDSA_SECP256K1) {
		return ('secp256k1');
	}
	throw (new Error('Unsupported account key algorithm for messaging'));
};

const getAccountKeyInfo = (address: string): { algorithm: MessagingKeyAlgorithm; publicKey: Uint8Array } => {
	const account = KeetaNet.lib.Account.fromPublicKeyString(address);
	const algorithm = resolveMessagingAlgorithm(account.keyType as AccountKeyAlgorithmValue);
	const publicKey = new Uint8Array(account.publicKey.get());
	return ({ algorithm, publicKey });
};



const resolveSessionMessagingContext = async (): Promise<{
	accountAddress: string;
	chainId: string;
	seed: Uint8Array;
}> => {
	const state = await sessionController.getState();
	if (!state.session || state.session.isLocked) {
		throw (new Error('Wallet is locked'));
	}
	const accountAddress = normalizeAccountPublicKey(state.session.account.publicKeyString);
	if (!accountAddress) {
		throw (new Error('Active account is unavailable'));
	}
	const seed = sessionController.getUnlockedSeedSnapshot();
	if (!seed || seed.length === 0) {
		throw (new Error('Seed is unavailable'));
	}
	return ({
		accountAddress,
		chainId: state.session.network,
		seed
	});
};

const normalizeChainId = (value: string): 'main' | 'test' => {
	const normalized = value.trim().toLowerCase();
	if (normalized.startsWith('main')) {
		return ('main');
	}
	if (normalized.startsWith('test')) {
		return ('test');
	}
	return ('test');
};

const resolveAccountIndex = (seed: Uint8Array, targetAddress: string): number | undefined => {
	const cached = accountIndexCache.get(targetAddress);
	if (cached !== undefined) {
		return (cached);
	}

	for (let i = 0; i < 20; i++) {
		const tempBuf = new Uint8Array(seed);
		const tempAccount = KeetaNet.lib.Account.fromSeed(tempBuf.buffer, i);
		const tempPubBytes = new Uint8Array(tempAccount.publicKey.get());
		const tempPubInfo = KeetaNet.lib.Account.fromPublicKeyString(targetAddress);
		const expectedPubBytes = new Uint8Array(tempPubInfo.publicKey.get());

		if (bytesEqual(tempPubBytes, expectedPubBytes)) {
			accountIndexCache.set(targetAddress, i);
			return (i);
		}
	}
	return (undefined);
};

const assertPlaintextSize = (plaintext: string): void => {
	if (new TextEncoder().encode(plaintext).length > MAX_V4_PLAINTEXT_BYTES) {
		throw (new Error('Message exceeds the 77 byte limit'));
	}
};

const resolveChainId = (payloadChainId: string, sessionChainId: string): string => {
	const payloadNormalized = normalizeChainId(payloadChainId);
	const sessionNormalized = normalizeChainId(sessionChainId);
	if (payloadNormalized !== sessionNormalized) {
		throw (new Error('Chain ID mismatch'));
	}
	return (payloadNormalized);
};

const isTrustedExtensionViewSender = (sender?: chrome.runtime.MessageSender): boolean => {
	if (!sender || !extensionOrigin) {
		return (false);
	}
	return (sender.origin === extensionOrigin && sender.id === chrome.runtime.id);
};

const V4_MEMO_SCHEMA = z.string().min(1);

const RuntimePackV4MemoSchema = z.object({
	type: z.literal('PACK_V4_MEMO'),
	payload: z.object({
		recipientAddress: KeetaAddressSchema,
		chainId: z.string().min(1),
		plaintext: z.string().min(1),
		timestamp: z.number().int().optional()
	})
});

const RuntimeUnpackV4MemoSchema = z.object({
	type: z.literal('UNPACK_V4_MEMO'),
	payload: z.object({
		memo: V4_MEMO_SCHEMA,
		senderAddress: KeetaAddressSchema,
		recipientAddress: KeetaAddressSchema,
		senderPublicKey: z.instanceof(Uint8Array).optional(),
		chainId: z.string().min(1),
		txBlockTime: z.number().int().optional()
	})
});

type RuntimeResponse =
	| { type: 'PONG' }
	| { type: 'ACTIVITY_REFRESHED' }
	| { ok: boolean }
	| { ok: true; memo: string }
	| { ok: true; plaintext: string; signature: string }
	| { ok: true; payload: unknown }
	| { ok: false; error: string }
	| { requestId: string; ok: boolean; result?: unknown; error?: string };

const handlePackV4Memo = async (
	payload: z.infer<typeof RuntimePackV4MemoSchema>['payload']
): Promise<RuntimeResponse> => {
	let seed: Uint8Array | null = null;
	// Private key is no longer extracted directly.
	// We use the SDK account instance to sign.

	try {
		const context = await resolveSessionMessagingContext();
		seed = context.seed;

		const chainId = resolveChainId(payload.chainId, context.chainId);
		recordMessagingDebug('pack', 'start', {
			recipientAddress: payload.recipientAddress,
			requestChainId: payload.chainId,
			normalizedChainId: chainId,
			plaintextBytes: new TextEncoder().encode(payload.plaintext).length
		});
		assertPlaintextSize(payload.plaintext);

		// 1. Resolve Account Index
		const accountIndex = resolveAccountIndex(seed, context.accountAddress);
		if (accountIndex === undefined) {
			throw (new Error('Could not resolve account index.'));
		}


		// 3. Resolve Keys
		const recipientInfo = getAccountKeyInfo(payload.recipientAddress);

		// 4. Pack using QuickMessage (Compact V6)
		// Derive private key directly from seed for 100% safety
		// Assuming standard Ed25519 derivation: Seed -> Private Key
		const derivedSender = KeetaNet.lib.Account.fromSeed(seed.buffer as ArrayBuffer, accountIndex);

		let senderPrivateKeyBytes: Uint8Array;

		interface InternalAccountWithKey {
			privateKey?: { get: () => Uint8Array };
			key?: { secretKey: Uint8Array };
			secretKey?: Uint8Array;
		}

		// Attempt to access private key from sdkAccount safely
		const rawAccountSender = derivedSender as unknown as InternalAccountWithKey;

		if (rawAccountSender.privateKey?.get) {
			senderPrivateKeyBytes = new Uint8Array(rawAccountSender.privateKey.get());
		} else if (rawAccountSender.key?.secretKey) {
			senderPrivateKeyBytes = rawAccountSender.key.secretKey;
		} else if (rawAccountSender.secretKey) {
			senderPrivateKeyBytes = rawAccountSender.secretKey;
		} else {
			// Fallback: Use seed directly if index 0 (common case)
			senderPrivateKeyBytes = seed;
		}

		const memo = await packQuickMessage({
			plaintext: payload.plaintext,
			recipientPublicKey: recipientInfo.publicKey,
			senderPrivateKey: senderPrivateKeyBytes
		});

		globalThis.console.log('[ServiceWorker] Packed V6 memo:', memo);

		return ({ ok: true, memo });
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Failed to pack message';
		recordMessagingDebug('pack', 'error', {
			error: message
		});
		return ({ ok: false, error: message });
	} finally {
		recordMessagingDebug('pack', 'success', {
			result: seed ? 'completed' : 'no-context'
		});
		if (seed) {
			seed.fill(0);
		}
	}
};

const handleUnpackV4Memo = async (
	payload: z.infer<typeof RuntimeUnpackV4MemoSchema>['payload']
): Promise<RuntimeResponse> => {
	const context = await resolveSessionMessagingContext();
	const seed = new Uint8Array(context.seed);

	try {
		secureLogger.debug('[ServiceWorker] Unpacking V4 memo', {
			recipientAddress: context.accountAddress,
			senderAddress: payload.senderAddress,
			memoLength: (payload.memo || '').length,
			txBlockTime: payload.txBlockTime
		});
		// 1. Resolve Account Index
		const accountIndex = resolveAccountIndex(seed, context.accountAddress);
		if (accountIndex === undefined) {
			throw (new Error('Could not resolve account index.'));
		}


		// 2. Instantiate Account for Decryption
		const seedArray = new Uint8Array(seed.length);
		seedArray.set(seed);
		const sdkAccount = KeetaNet.lib.Account.fromSeed(seedArray.buffer, accountIndex);

		// chainId variable unused locally
		// const chainId = normalizeChainId(context.chainId);

		// 3. Unpack using QuickMessage (V6) ONLY
		// Determine the "remote" party's public key.
		// If we are the sender (unlocked account == senderAddress), we need recipient's public key.
		// If we are the recipient, we need sender's public key.
		const isSelfUnpack = normalizeAccountPublicKey(context.accountAddress) === normalizeAccountPublicKey(payload.senderAddress);
		const otherPartyAddress = isSelfUnpack ? payload.recipientAddress : payload.senderAddress;
		const otherPartyInfo = getAccountKeyInfo(otherPartyAddress);

		let result;
		// Decode Base64 to check bytes directly (Robust)
		let rawBytes: Uint8Array;
		try {
			rawBytes = base64ToBytes(payload.memo);
		} catch {
			throw (new Error('Invalid Base64 message'));
		}

		if (rawBytes.length >= 3 && rawBytes[0] === 0x76 && rawBytes[1] === 0x36 && rawBytes[2] === 0x6d) { // v6m
			interface InternalAccountWithKey {
				privateKey?: { get: () => Uint8Array };
				key?: { secretKey: Uint8Array };
				secretKey?: Uint8Array;
			}
			// Extract private key for unpacking
			let recipientPrivateKeyBytes: Uint8Array;
			const rawAccountUnpacker = sdkAccount as unknown as InternalAccountWithKey;
			if (rawAccountUnpacker.privateKey?.get) {
				recipientPrivateKeyBytes = new Uint8Array(rawAccountUnpacker.privateKey.get());
			} else if (rawAccountUnpacker.key?.secretKey) {
				recipientPrivateKeyBytes = rawAccountUnpacker.key.secretKey;
			} else if (rawAccountUnpacker.secretKey) {
				recipientPrivateKeyBytes = rawAccountUnpacker.secretKey;
			} else {
				recipientPrivateKeyBytes = seedArray; // Fallback
			}

			// Ensure we only use the 32-byte seed/scalar, not the full 64-byte expansion.
			if (recipientPrivateKeyBytes.length > 32) {
				recipientPrivateKeyBytes = recipientPrivateKeyBytes.slice(0, 32);
			}

			const unpacked = await unpackQuickMessage({
				blob: payload.memo,
				recipientPrivateKey: recipientPrivateKeyBytes,
				senderPublicKey: otherPartyInfo.publicKey
			});

			globalThis.console.log('[ServiceWorker] Successfully unpacked V6 message');

			result = {
				plaintext: unpacked.plaintext,
				// V6 uses AEAD, so the ciphertext itself (payload.memo) serves as the unique integrity proof.
				// We map it to 'signature' to satisfy the MessagingService schema.
				signature: payload.memo,
				timestamp: payload.txBlockTime ?? 0
			};
		} else if (rawBytes.length >= 3 && rawBytes[0] === 0x76 && rawBytes[1] === 0x35 && rawBytes[2] === 0x6d) { // v5m
			// Gracefully handle legacy V5
			globalThis.console.warn('[ServiceWorker] Skipped legacy V5 message');
			result = {
				plaintext: '[Legacy V5 Message - Not Supported]',
				timestamp: payload.txBlockTime ?? 0
			};
		} else if (rawBytes.length >= 3 && rawBytes[0] === 0x76 && rawBytes[1] === 0x34 && rawBytes[2] === 0x64) { // v4d
			// Gracefully handle legacy V4
			globalThis.console.warn('[ServiceWorker] Skipped legacy V4 message');
			result = {
				plaintext: '[Legacy V4 Message - Not Supported]',
				timestamp: payload.txBlockTime ?? 0
			};
		} else {
			const prefix = rawBytes.length >= 3 ? Array.from(rawBytes.slice(0, 3)).map(b => b.toString(16)).join(' ') : 'too short';
			globalThis.console.error('[ServiceWorker] Unpack rejected unknown memo.', {
				prefixBytes: prefix,
				memoSnippet: payload.memo.slice(0, 10),
				length: rawBytes.length
			});
			// Unknown format
			throw (new Error('Message format not supported (Only V6 allowed)'));
		}

		return ({
			ok: true,
			payload: {
				plaintext: result.plaintext,
				timestamp: result.timestamp,
				// Signature is now validated internally and not returned as raw bytes?
				// Or we return a placeholder or 'valid'.
				// UnpackV4ResponseSchema might expect a signature string.
				// We can return 'valid' or empty string if not needed by UI,
				// or reconstruct/extract signature from logic if needed.
				// But UI just needs to know it's valid.
				signature: 'verified'
			}
		});
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : 'Decryption failed';
		globalThis.console.error('[Messaging] Unpacking failed:', error);
		return ({ ok: false, error: errorMessage });
	} finally {
		seed.fill(0);
	}
};

const historySyncInFlightByAccount = new Map<string, Promise<void>>();

const MESSAGING_SYNC_ALARM = 'keeta.messaging.sync';

chrome.runtime.onInstalled.addListener(() => {
	secureLogger.warn('Keeta extension installed');
	void chrome.alarms.create(MESSAGING_SYNC_ALARM, { periodInMinutes: 0.5 });
});

chrome.runtime.onStartup.addListener(() => {
	void chrome.alarms.create(MESSAGING_SYNC_ALARM, { periodInMinutes: 0.5 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
	if (alarm.name === MESSAGING_SYNC_ALARM) {
		void runBackgroundMessageSync();
	}
});

chrome.runtime.onSuspend.addListener(() => {
	secureLogger.warn('Keeta extension suspended');
	void sessionController.lockSession().catch((error: unknown) => {
		secureLogger.warn('Failed to lock session on suspend', error);
	});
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
	operation: z.enum(SECURE_STORE_OPERATIONS),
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
	RuntimePackV4MemoSchema,
	RuntimeUnpackV4MemoSchema,
	RuntimeAnchorTrackOutboundSchema,
	RuntimeAnchorFxSwapStatusSchema,
	RuntimeCertificateStartPollingSchema
]);

type RuntimeMessage = z.infer<typeof RuntimeMessageSchema>;

const PONG_RESPONSE: RuntimeResponse = { type: 'PONG' };
const ACTIVITY_REFRESHED_RESPONSE: RuntimeResponse = { type: 'ACTIVITY_REFRESHED' };

const parseRuntimeMessage = (value: unknown): RuntimeMessage | null => {
	const result = RuntimeMessageSchema.safeParse(value);
	if (!result.success) {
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

	const existingSyncState = await db.syncState
		.where('[network+accountAddress]')
		.equals([network, normalizedAccount])
		.first();

	if (loadMore && existingSyncState && !existingSyncState.hasMore) {
		return;
	}

	const cursor = loadMore ? (existingSyncState?.lastCursor ?? null) : null;
	const depth = loadMore ? 50 : 25;

	const historyPage = await fetchHistoryPage(client, {
		depth,
		cursor
	});

	await db.transaction('rw', [db.history, db.syncState], async () => {
		const currentSyncState = await db.syncState
			.where('[network+accountAddress]')
			.equals([network, normalizedAccount])
			.first();

		if (!historyPage.records || historyPage.records.length === 0) {
			if (currentSyncState?.id !== undefined) {
				await db.syncState.update(currentSyncState.id, {
					hasMore: false,
					lastCursor: currentSyncState.lastCursor ?? null,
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

		// Check for duplicates
		const fingerprints = entries.map((e) => e.fingerprint);
		const existing = await db.history.where('fingerprint').anyOf(fingerprints).toArray();

		const existingFingerprints = new Set(existing.map((e) => e.fingerprint));
		const newEntries = entries.filter((e) => !existingFingerprints.has(e.fingerprint));

		if (newEntries.length > 0) {
			for (const entry of newEntries) {
				const opType = resolveOperationType(entry.data as { [key: string]: unknown });
				if (!opType.includes('FEE')) {
					newEntryTimestamps.push(entry.timestamp);
				}
			}

			await db.history.bulkAdd(newEntries, { allKeys: true });
		} else {
			secureLogger.warn('[PAGINATION] No new entries to add - all duplicates!');
		}

		const wasFullySynced = currentSyncState?.hasMore === false;
		const syncStateUpdate = {
			network,
			accountAddress: normalizedAccount,
			lastSyncTimestamp: Date.now(),
			lastCursor: loadMore ? historyPage.cursor : (wasFullySynced ? (currentSyncState?.lastCursor ?? null) : historyPage.cursor),
			hasMore: loadMore ? historyPage.hasMore : (wasFullySynced ? false : historyPage.hasMore)
		};

		if (currentSyncState?.id !== undefined) {
			await db.syncState.update(currentSyncState.id, syncStateUpdate);
		} else {
			await db.syncState.add(syncStateUpdate);
		}
	});

	await updateHistoryUnseenAfterSync(network, normalizedAccount, newEntryTimestamps, loadMore);
};

const createAssetMovementClientForSession = async () => {
	try {
		const state = await sessionController.getState();
		if (!state.session || state.session.isLocked) {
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
			return (null);
		}

		const client = UserClient.fromNetwork(mapNetworkToSDK(network), account);

		try {
			const config = getDefaultResolverConfig(client);
			const resolver = new AnchorLib.Resolver(config);
			return (new AssetMovement.Client(client, { resolver }));
		} catch (error) {
			secureLogger.warn('Anchor tracking: failed to initialize AssetMovement client', error);
			// Fallback to default client
			try {
				return (new AssetMovement.Client(client));
			} catch {
				return (null);
			}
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
				}

				if (isAnchorTransferFinal(transaction)) {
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
		const session = state.session;
		if (!session || (session.isLocked ?? true)) {
			return;
		}

		const network = session.network;
		const accountAddress = normalizeAccountPublicKey(session.account.publicKeyString);
		if (!accountAddress) {
			return;
		}

		const secrets = sessionController.getSecretsForInternalUse();
		const seed = new Uint8Array(secrets.unlockedSeed ?? []);

		// Resolve account index to derive correct account
		const accountIndex = resolveAccountIndex(seed, accountAddress);
		if (accountIndex === undefined) {
			secureLogger.warn('Skipping history sync: could not resolve account index', { accountAddress });
			return;
		}

		const account = await accountFromSeed(seed, accountIndex);
		if (!account) {
			secureLogger.warn('Skipping history sync: could not derive account');
			return;
		}

		const client = UserClient.fromNetwork(mapNetworkToSDK(network), account);

		const syncKey = `${network}:${accountAddress}`;
		if (historySyncInFlightByAccount.has(syncKey)) {
			return;
		}

		if (loadMore) {
			const task = (async () => {
				await runHistorySyncTransaction(client, network, accountAddress, true);
			})();
			historySyncInFlightByAccount.set(syncKey, task);
			await task.finally(() => {
				historySyncInFlightByAccount.delete(syncKey);
			});
			return;
		}

		const task = (async () => {
			await runHistorySyncTransaction(client, network, accountAddress, false);

			const maxPages = 200;
			let previousCursor: string | null = null;
			for (let page = 0; page < maxPages; page += 1) {
				const syncState = await db.syncState
					.where('[network+accountAddress]')
					.equals([network, accountAddress])
					.first();

				if (!syncState?.hasMore || !syncState.lastCursor) {
					break;
				}

				if (syncState.lastCursor === previousCursor) {
					break;
				}
				previousCursor = syncState.lastCursor;

				await runHistorySyncTransaction(client, network, accountAddress, true);
			}
		})();

		historySyncInFlightByAccount.set(syncKey, task);
		await task.finally(() => {
			historySyncInFlightByAccount.delete(syncKey);
		});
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
	try {
		const state = await sessionController.getState();
		if (!state.session || state.session.isLocked) {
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
		const signed = await generateSignedData(account);
		const keetaAccount = account as unknown as { publicKeyString?: { get?: () => string }};
		const accountAddress = keetaAccount.publicKeyString?.get?.();
		if (typeof accountAddress !== 'string' || accountAddress.length === 0) {
			secureLogger.warn('[CertificatePolling] Missing account address');
			return;
		}
		const request = {
			account: accountAddress,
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
				return;
			}

			try {
				const response = await kycClient.getCertificates(
					payload.providerId as unknown as Parameters<typeof kycClient['getCertificates']>[0],
					request
				);

				if ((response as { ok?: boolean }).ok) {
					const results = (response as { results?: unknown[] }).results ?? [];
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

			// Insert optimistic record if provided
			const optimisticRecord = runtimeMessage.optimisticRecord;
			if (optimisticRecord) {
				void db.history.add(optimisticRecord).then(() => {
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
		} else if (runtimeMessage.type === 'keeta:secure-store:direct') {
			// Extra guard: only accept trusted content/popup contexts
			if (!isTrustedRuntimeSender(sender)) {
				sendResponse({ requestId: runtimeMessage.requestId, ok: false, error: 'untrusted-sender' });
				return (true);
			}

			const { operation, payload, requestId } = runtimeMessage;

			// Forward to offscreen document handler
			chrome.runtime.sendMessage(
				{
					type: 'keeta:secure-store:request',
					requestId,
					operation,
					payload
				},
				(response?: { ok?: boolean; error?: string; result?: unknown }) => {
					if (!response) {
						sendResponse({ requestId, ok: false, error: 'no-response' });
						return;
					}
					if (response.ok) {
						sendResponse({ requestId, ok: true, result: response.result });
					} else {
						sendResponse({ requestId, ok: false, error: response.error ?? 'secure-store-error' });
					}
				}
			);

			return (true);

		} else if (runtimeMessage.type === 'SYNC_HISTORY') {
			const rateKey = getRateLimitKey(sender);
			if (isRateLimited(historySyncRateLimitBySender, rateKey, HISTORY_SYNC_RATE_LIMIT_MS)) {
				sendResponse({ ok: false, error: 'rate-limited' });
				return (true);
			}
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
			const rateKey = getRateLimitKey(sender);
			if (isRateLimited(historySyncRateLimitBySender, rateKey, HISTORY_SYNC_RATE_LIMIT_MS)) {
				sendResponse({ ok: false, error: 'rate-limited' });
				return (true);
			}
			// Acknowledge receipt
			sendResponse({ ok: true });

			// Run sync with loadMore flag
			void syncHistory(true);

			return (true);
		} else if (runtimeMessage.type === 'PACK_V4_MEMO') {
			if (!isTrustedExtensionViewSender(sender)) {
				sendResponse({ ok: false, error: 'untrusted-sender' });
				return (true);
			}

			void (async () => {
				try {
					const response = await handlePackV4Memo(runtimeMessage.payload);
					sendResponse(response);
				} catch (error) {
					const message = error instanceof Error ? error.message : 'Failed to pack memo';
					secureLogger.error('[Runtime] PACK_V4_MEMO failed', error);
					sendResponse({ ok: false, error: message });
				}
			})();

			return (true);
		} else if (runtimeMessage.type === 'UNPACK_V4_MEMO') {
			if (!isTrustedExtensionViewSender(sender)) {
				sendResponse({ ok: false, error: 'untrusted-sender' });
				return (true);
			}

			void (async () => {
				try {
					const response = await handleUnpackV4Memo(runtimeMessage.payload);
					sendResponse(response);
				} catch (error) {
					const message = error instanceof Error ? error.message : 'Failed to unpack memo';
					secureLogger.error('[Runtime] UNPACK_V4_MEMO failed', error);
					sendResponse({ ok: false, error: message });
				}
			})();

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

			sendResponse({ ok: true });
			return (true);
		} else if (runtimeMessage.type === 'CERTIFICATE_START_POLLING') {
			const rateKey = getRateLimitKey(sender);
			if (isRateLimited(certificatePollRateLimitBySender, rateKey, CERTIFICATE_POLL_RATE_LIMIT_MS)) {
				sendResponse({ ok: false, error: 'rate-limited' });
				return (true);
			}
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

// End of file
