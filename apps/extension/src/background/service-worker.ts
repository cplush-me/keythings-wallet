// Service worker entry for MV3 extension

// Use chrome APIs directly instead of webextension-polyfill to avoid import issues

// Polyfill window for service worker context
if (typeof window === 'undefined') {
	Reflect.set(globalThis, 'window', globalThis);
}

// Polyfill dynamic imports for Service Worker context
if (!('import' in globalThis)) {
	Reflect.set(globalThis, 'import', () =>
		Promise.reject(new Error('Dynamic imports are not supported in Service Workers')));
}

// Import modules that register background runtime listeners
import './session-controller';
import './wallet-provider-handler';
import { Effect, Schema, Either } from 'effect';
import { secureLogger } from '../lib/secure-logger';
import { db, type HistoryEntryDB, type MessageCacheDB, type ConversationCacheDB } from '../lib/db';
import {
	enforceMessagingCacheRetentionEffect,
	messagingCacheLayer,
	safeParseConversationCacheEntriesEffect,
	safeParseMessageCacheEntriesEffect
} from '../lib/messaging-cache-effect';
import {
	ConversationListResponseSchema,
	MessageListResponseSchema,
	MessagesUnreadCountResponseSchema,
	MutationResponseSchema,
	RuntimeConversationListSchema,
	RuntimeMessagesUnreadCountSchema,
	RuntimeMessageListSchema,
	RuntimeMessageMarkReadSchema,
	RuntimeMessageToggleHiddenSchema,
	RuntimeMessageSetReactionSchema,
	RuntimeMessageTogglePinSchema,
	RuntimeMessageDeleteSchema,
	RuntimeMessageStoreOutgoingSchema,
	HIDDEN_MESSAGE_MARKER
} from '../lib/messaging-runtime';
import {
	encryptMessagingCachePayload,
	readMessagingCachePayload
} from '../lib/messaging-cache-crypto';
import {
	getSessionSecretsSnapshotEffect,
	getSessionStateEffect,
	lockSessionEffect,
	sessionControllerLayer,
	runSessionControllerEffect
} from './session-controller-effect';
import { UserClient } from '@keetanetwork/keetanet-client';
import { accountFromSeed, fetchHistoryPage } from '../lib/keeta-sdk-service';
import { runBackgroundMessageSync } from './background-sync';
import { runBackgroundEffect } from './effect-runtime';
import { mapNetworkToSDK } from '../lib/network-utils';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { getWalletSettings, SETTINGS_STORAGE_KEY, normalizeSettings } from '../lib/settings';
import { AssetMovement, KYC, lib as AnchorLib, getDefaultResolverConfig } from '../lib/platform/keeta-anchor';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import {
	HISTORY_UNSEEN_STORAGE_KEY,
	HistoryUnseenStateSchema,
	type HistoryUnseenState,
	buildHistoryUnseenScopeKey,
	defaultHistoryUnseenState
} from '../lib/history-unseen';
import { resolveOperationType } from '../lib/history-normalization';
import { isMessageHistoryRecord, historyRecordFingerprint } from '../features/history/model';
import { HistoryRecordSchema, normalizeHistoryTimestamp, safeParseHistoryRecord } from '../lib/history-types';
import type {
	MovableAsset,
	AssetLocationLike,
	KeetaAssetMovementTransaction
} from '@keetanetwork/anchor/services/asset-movement/common.js';
import { generateSignedData } from '@keetanetwork/anchor/services/kyc/common.js';
import { safeParseSchemaEffect } from '../lib/safe-parse-effect';
import { isISOCountryCode } from '../lib/shims/currency-info';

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
const MESSAGE_SYNC_RATE_LIMIT_MS = 3_000;

/**
 * Message sync is what advances conversation unread counts, but it only ran
 * on MESSAGE_SYNC from the Inbox and Conversation pages — the pages that mark
 * conversations read. An incoming message therefore never raised the Inbox
 * badge while the user sat anywhere else. Give it the same pulses history
 * sync gets, throttled since several arrive back-to-back.
 */
let lastAmbientMessageSyncAt = 0;
const AMBIENT_MESSAGE_SYNC_MIN_INTERVAL_MS = 10_000;

const maybeRunAmbientMessageSync = (): void => {
	const now = Date.now();
	if (now - lastAmbientMessageSyncAt < AMBIENT_MESSAGE_SYNC_MIN_INTERVAL_MS) {
		return;
	}
	lastAmbientMessageSyncAt = now;
	runBackgroundMessageSync().catch(() => {
		// Locked wallet or transient failure; the next pulse retries.
	});
};
const CERTIFICATE_POLL_RATE_LIMIT_MS = 5_000;
const historySyncRateLimitBySender = new Map<string, number>();
const messageSyncRateLimitBySender = new Map<string, number>();
const certificatePollRateLimitBySender = new Map<string, number>();
type InboxDebugDetails = { [key: string]: unknown };
type InboxDebugEntry = { ts: number; label: string; details?: InboxDebugDetails };

declare global {
	var __inboxDebug: InboxDebugEntry[] | undefined; var __inboxDebug: InboxDebugEntry[] | undefined;
}

const logInboxDebug = (label: string, details?: InboxDebugDetails): void => {
	try {
		if (!Array.isArray(globalThis.__inboxDebug)) {
			globalThis.__inboxDebug = [];
		}
		globalThis.__inboxDebug.push({ ts: Date.now(), label, details });
	} catch {
		// Ignore debug sink errors.
	}
	try {
		globalThis.console?.log('[InboxDebug]', label, details ?? {});
	} catch {
		// Ignore console failures.
	}
};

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

const resolveActiveNetworkEffect = () =>
	getSessionStateEffect().pipe(
		Effect.map((state) => {
			if (!state.session || state.session.isLocked) {
				return (null);
			}
			return (state.session.network === 'main' ? 'main' : 'test');
		})
	);

const validateRuntimeResponseEffect = <T extends RuntimeResponse>(
	schema: Schema.Schema<T>,
	payload: unknown
): Effect.Effect<RuntimeResponse> =>
	safeParseSchemaEffect(schema, payload, 'RuntimeResponse').pipe(
		Effect.map((data) => data),
		Effect.catchAll(() => Effect.succeed({ ok: false, error: 'invalid-response' }))
	);

const sendRuntimeResponseEffect = (
	response: RuntimeResponse,
	sendResponse: (response: RuntimeResponse) => void
): Effect.Effect<void> =>
	Effect.try({
		try: () => sendResponse(response),
		catch: (cause) => cause
	}).pipe(
		Effect.catchAll((cause) =>
			Effect.sync(() => {
				logInboxDebug('RuntimeMessage:sendResponse:error', {
					error: cause instanceof Error ? cause.name : 'unknown'
				});
			})
		)
	);

const sendValidatedResponseEffect = <T extends RuntimeResponse>(
	schema: Schema.Schema<T>,
	payload: unknown,
	sendResponse: (response: RuntimeResponse) => void
): Effect.Effect<void> =>
	validateRuntimeResponseEffect(schema, payload).pipe(
		Effect.flatMap((response) => sendRuntimeResponseEffect(response, sendResponse))
	);

const hydrateMessageCacheEntry = async (entry: MessageCacheDB): Promise<MessageCacheDB | null> => {
	const resolved = await readMessagingCachePayload(entry.content);
	if (resolved.plaintext === null || resolved.encrypted === null) {
		await db.messageCache.delete(entry.txHash);
		return (null);
	}

	if (resolved.status === 'legacy') {
		await db.messageCache.update(entry.txHash, { content: resolved.encrypted });
	}

	return ({ ...entry, content: resolved.plaintext });
};

const hydrateConversationCacheEntry = async (entry: ConversationCacheDB): Promise<ConversationCacheDB | null> => {
	const resolved = await readMessagingCachePayload(entry.lastMessage);
	if (resolved.plaintext === null || resolved.encrypted === null) {
		await db.conversationCache.delete([entry.network, entry.participantAddress]);
		return (null);
	}

	if (resolved.status === 'legacy') {
		await db.conversationCache.update([entry.network, entry.participantAddress], {
			lastMessage: resolved.encrypted
		});
	}

	return ({ ...entry, lastMessage: resolved.plaintext });
};

const updateUnreadBadge = async (): Promise<void> => {
	try {
		const anyUnread = (await db.conversationCache.toArray()).some((conv) => conv.unreadCount > 0);
		if (typeof chrome !== 'undefined' && chrome.action) {
			await chrome.action.setBadgeText({ text: anyUnread ? '!' : '' });
			if (anyUnread) {
				await chrome.action.setBadgeBackgroundColor({ color: '#FF0000' });
			}
		}
	} catch {
		// Ignore badge update failures
	}
};

const handleConversationListEffect = (
	sendResponse: (response: RuntimeResponse) => void
) =>
	Effect.gen(function* () {
		logInboxDebug('CONVERSATION_LIST:request');
		const network = yield* resolveActiveNetworkEffect();
		if (!network) {
			logInboxDebug('CONVERSATION_LIST:blocked', { reason: 'wallet-locked' });
			yield* sendValidatedResponseEffect(
				ConversationListResponseSchema,
				{ ok: false, error: 'wallet-locked' },
				sendResponse
			);
			return;
		}

		yield* enforceMessagingCacheRetentionEffect();

		const recs = yield* Effect.tryPromise({
			try: () => db.conversationCache.orderBy('updatedAt').reverse().toArray(),
			catch: (cause) => cause
		});
		const filtered = recs.filter((conv) => conv.network === network);
		const parsed = yield* safeParseConversationCacheEntriesEffect(filtered);

		const conversations = yield* Effect.all(
			parsed.map((conv) =>
				Effect.tryPromise({
					try: () => hydrateConversationCacheEntry(conv),
					catch: (cause) => cause
				}).pipe(Effect.catchAll(() => Effect.succeed(null)))
			),
			{ concurrency: 10 }
		).pipe(Effect.map((results) => results.filter((c): c is ConversationCacheDB => c !== null)));

		logInboxDebug('CONVERSATION_LIST:response', { count: conversations.length });
		yield* sendValidatedResponseEffect(
			ConversationListResponseSchema,
			{ ok: true, conversations },
			sendResponse
		);
	}).pipe(
		Effect.catchAll((cause) =>
			Effect.sync(() => {
				logInboxDebug('CONVERSATION_LIST:error', {
					error: cause instanceof Error ? cause.name : 'unknown'
				});
			}).pipe(
				Effect.zipRight(
					sendValidatedResponseEffect(
						ConversationListResponseSchema,
						{ ok: false, error: 'cache-error' },
						sendResponse
					)
				)
			)
		)
	);

const handleMessagesUnreadCountEffect = (
	sendResponse: (response: RuntimeResponse) => void
) =>
	Effect.gen(function* () {
		const network = yield* resolveActiveNetworkEffect();
		// A locked wallet has no badge to show; zero rather than an error so the
		// navbar never renders a failure state.
		if (!network) {
			yield* sendValidatedResponseEffect(
				MessagesUnreadCountResponseSchema,
				{ ok: true, count: 0 },
				sendResponse
			);
			return;
		}

		// unreadCount is plain data on the row — no hydration or decryption is
		// needed to sum it, unlike CONVERSATION_LIST.
		const recs = yield* Effect.tryPromise({
			try: () => db.conversationCache.toArray(),
			catch: (cause) => cause
		});

		const count = recs
			.filter((conv) => conv.network === network)
			.reduce((total, conv) => {
				const unread = typeof conv.unreadCount === 'number' && Number.isFinite(conv.unreadCount)
					? Math.max(0, Math.trunc(conv.unreadCount))
					: 0;
				return (total + unread);
			}, 0);

		yield* sendValidatedResponseEffect(
			MessagesUnreadCountResponseSchema,
			{ ok: true, count },
			sendResponse
		);
	}).pipe(
		Effect.catchAll(() =>
			sendValidatedResponseEffect(
				MessagesUnreadCountResponseSchema,
				{ ok: false, error: 'cache-error' },
				sendResponse
			)
		)
	);

const handleMessageListEffect = (
	participantAddress: string,
	sendResponse: (response: RuntimeResponse) => void
) =>
	Effect.gen(function* () {
		logInboxDebug('MESSAGE_LIST:request', {
			addressLength: participantAddress.length
		});

		const network = yield* resolveActiveNetworkEffect();
		if (!network) {
			logInboxDebug('MESSAGE_LIST:blocked', { reason: 'wallet-locked' });
			yield* sendValidatedResponseEffect(
				MessageListResponseSchema,
				{ ok: false, error: 'wallet-locked' },
				sendResponse
			);
			return;
		}

		yield* enforceMessagingCacheRetentionEffect();

		const normalized = normalizeAccountPublicKey(participantAddress) ?? participantAddress.trim();
		if (!normalized) {
			yield* sendValidatedResponseEffect(
				MessageListResponseSchema,
				{ ok: false, error: 'invalid-address' },
				sendResponse
			);
			return;
		}

		const recs = yield* Effect.tryPromise({
			try: () =>
				db.messageCache
					.where('[network+participantAddress]')
					.equals([network, normalized])
					.sortBy('timestamp'),
			catch: (cause) => cause
		});

		const parsed = yield* safeParseMessageCacheEntriesEffect(recs);
		const messages = yield* Effect.all(
			parsed.map((msg) =>
				Effect.tryPromise({
					try: () => hydrateMessageCacheEntry(msg),
					catch: (cause) => cause
				}).pipe(Effect.catchAll(() => Effect.succeed(null)))
			),
			{ concurrency: 10 }
		).pipe(Effect.map((results) => results.filter((m): m is MessageCacheDB => m !== null)));

		logInboxDebug('MESSAGE_LIST:response', { count: messages.length });
		yield* sendValidatedResponseEffect(
			MessageListResponseSchema,
			{ ok: true, messages },
			sendResponse
		);
	}).pipe(
		Effect.catchAll((cause) =>
			Effect.sync(() => {
				logInboxDebug('MESSAGE_LIST:error', {
					error: cause instanceof Error ? cause.name : 'unknown'
				});
			}).pipe(
				Effect.zipRight(
					sendValidatedResponseEffect(
						MessageListResponseSchema,
						{ ok: false, error: 'cache-error' },
						sendResponse
					)
				)
			)
		)
	);

const handleMessageMarkReadEffect = (
	participantAddress: string,
	sendResponse: (response: RuntimeResponse) => void
) =>
	Effect.gen(function* () {
		const network = yield* resolveActiveNetworkEffect();
		if (!network) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'wallet-locked' },
				sendResponse
			);
			return;
		}

		const normalized = normalizeAccountPublicKey(participantAddress) ?? participantAddress.trim();
		if (!normalized) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'invalid-address' },
				sendResponse
			);
			return;
		}

		const candidates = normalized === participantAddress
			? [normalized]
			: [normalized, participantAddress];

		let updated = false;
		for (const participant of candidates) {
			const key: [ConversationCacheDB['network'], string] = [network, participant];
			const existing = yield* Effect.tryPromise({
				try: () => db.conversationCache.get(key),
				catch: (cause) => cause
			});
			if (existing?.unreadCount && existing.unreadCount > 0) {
				yield* Effect.tryPromise({
					try: () => db.conversationCache.update(key, { unreadCount: 0 }),
					catch: (cause) => cause
				});
				updated = true;
				break;
			}
		}

		if (updated) {
			yield* Effect.tryPromise({
				try: () => updateUnreadBadge(),
				catch: (cause) => cause
			}).pipe(Effect.catchAll(() => Effect.succeed(undefined)));
		}

		yield* sendValidatedResponseEffect(MutationResponseSchema, { ok: true }, sendResponse);
	}).pipe(
		Effect.catchAll((cause) =>
			Effect.sync(() => {
				logInboxDebug('MESSAGE_MARK_READ:error', {
					error: cause instanceof Error ? cause.name : 'unknown'
				});
			}).pipe(
				Effect.zipRight(
					sendValidatedResponseEffect(
						MutationResponseSchema,
						{ ok: false, error: 'cache-error' },
						sendResponse
					)
				)
			)
		)
	);

const handleMessageToggleHiddenEffect = (
	txHash: string,
	sendResponse: (response: RuntimeResponse) => void
) =>
	Effect.gen(function* () {
		const message = yield* Effect.tryPromise({
			try: () => db.messageCache.get(txHash),
			catch: (cause) => cause
		});
		if (!message || message.isOwn) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'not-allowed' },
				sendResponse
			);
			return;
		}

		const nextHidden = !message.isHidden;
		yield* Effect.tryPromise({
			try: () => db.messageCache.update(txHash, { isHidden: nextHidden }),
			catch: (cause) => cause
		});
		yield* sendValidatedResponseEffect(MutationResponseSchema, { ok: true }, sendResponse);
	}).pipe(
		Effect.catchAll((cause) =>
			Effect.sync(() => {
				logInboxDebug('MESSAGE_TOGGLE_HIDDEN:error', {
					error: cause instanceof Error ? cause.name : 'unknown'
				});
			}).pipe(
				Effect.zipRight(
					sendValidatedResponseEffect(
						MutationResponseSchema,
						{ ok: false, error: 'cache-error' },
						sendResponse
					)
				)
			)
		)
	);

const handleMessageSetReactionEffect = (
	txHash: string,
	reaction: string | null,
	sendResponse: (response: RuntimeResponse) => void
) =>
	Effect.gen(function* () {
		const message = yield* Effect.tryPromise({
			try: () => db.messageCache.get(txHash),
			catch: (cause) => cause
		});
		if (!message || message.isOwn) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'not-allowed' },
				sendResponse
			);
			return;
		}

		const nextReaction = reaction && message.reaction === reaction ? null : reaction;
		yield* Effect.tryPromise({
			try: () => db.messageCache.update(txHash, { reaction: nextReaction }),
			catch: (cause) => cause
		});
		yield* sendValidatedResponseEffect(MutationResponseSchema, { ok: true }, sendResponse);
	}).pipe(
		Effect.catchAll((cause) =>
			Effect.sync(() => {
				logInboxDebug('MESSAGE_SET_REACTION:error', {
					error: cause instanceof Error ? cause.name : 'unknown'
				});
			}).pipe(
				Effect.zipRight(
					sendValidatedResponseEffect(
						MutationResponseSchema,
						{ ok: false, error: 'cache-error' },
						sendResponse
					)
				)
			)
		)
	);

const handleMessageTogglePinEffect = (
	txHash: string,
	sendResponse: (response: RuntimeResponse) => void
) =>
	Effect.gen(function* () {
		const message = yield* Effect.tryPromise({
			try: () => db.messageCache.get(txHash),
			catch: (cause) => cause
		});
		if (!message) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'not-found' },
				sendResponse
			);
			return;
		}

		const shouldPin = !message.pinnedAt;
		const pinnedAt = shouldPin ? Date.now() : null;

		yield* Effect.tryPromise({
			try: () =>
				db.transaction('rw', db.messageCache, async () => {
					if (shouldPin) {
						const pinnedMessages = await db.messageCache
							.where('[network+participantAddress]')
							.equals([message.network, message.participantAddress])
							.toArray();
						for (const pinned of pinnedMessages) {
							if (pinned.pinnedAt && pinned.txHash !== message.txHash) {
								await db.messageCache.update(pinned.txHash, { pinnedAt: null });
							}
						}
					}
					await db.messageCache.update(message.txHash, { pinnedAt });
				}),
			catch: (cause) => cause
		});

		yield* sendValidatedResponseEffect(MutationResponseSchema, { ok: true }, sendResponse);
	}).pipe(
		Effect.catchAll((cause) =>
			Effect.sync(() => {
				logInboxDebug('MESSAGE_TOGGLE_PIN:error', {
					error: cause instanceof Error ? cause.name : 'unknown'
				});
			}).pipe(
				Effect.zipRight(
					sendValidatedResponseEffect(
						MutationResponseSchema,
						{ ok: false, error: 'cache-error' },
						sendResponse
					)
				)
			)
		)
	);

const handleMessageStoreOutgoingEffect = (
	runtimeMessage: RuntimeMessageStoreOutgoing,
	sendResponse: (response: RuntimeResponse) => void
) =>
	Effect.gen(function* () {
		const network = yield* resolveActiveNetworkEffect();
		if (!network) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'wallet-locked' },
				sendResponse
			);
			return;
		}

		const state = yield* getSessionStateEffect();
		if (!state.session || state.session.isLocked) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'wallet-locked' },
				sendResponse
			);
			return;
		}

		const senderAddress =
			normalizeAccountPublicKey(state.session.account.publicKeyString) ??
			state.session.account.publicKeyString.trim();
		if (!senderAddress) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'invalid-sender' },
				sendResponse
			);
			return;
		}

		const participant =
			normalizeAccountPublicKey(runtimeMessage.participantAddress) ??
			runtimeMessage.participantAddress.trim();
		if (!participant) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'invalid-address' },
				sendResponse
			);
			return;
		}

		const encryptedContent = yield* Effect.tryPromise({
			try: () => encryptMessagingCachePayload(runtimeMessage.content),
			catch: (cause) => cause
		});
		if (!encryptedContent) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'cache-encryption-failed' },
				sendResponse
			);
			return;
		}

		const previewText = runtimeMessage.content.slice(0, 50);
		const encryptedPreview = yield* Effect.tryPromise({
			try: () => encryptMessagingCachePayload(previewText),
			catch: (cause) => cause
		});
		if (!encryptedPreview) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'cache-encryption-failed' },
				sendResponse
			);
			return;
		}

		const status = runtimeMessage.status ?? 'sending';
		const entry: MessageCacheDB = {
			txHash: runtimeMessage.txHash,
			network,
			participantAddress: participant,
			senderAddress,
			content: encryptedContent,
			timestamp: runtimeMessage.timestamp,
			replyTo: runtimeMessage.replyTo,
			isOwn: true,
			status,
			isEncrypted: runtimeMessage.isEncrypted ?? true
		};

		yield* Effect.tryPromise({
			try: () =>
				db.transaction('rw', db.messageCache, db.conversationCache, async () => {
					const existing = await db.messageCache.get(entry.txHash);
					const nextEntry: MessageCacheDB = {
						...entry,
						reaction: existing?.reaction,
						pinnedAt: existing?.pinnedAt ?? null,
						isHidden: existing?.isHidden
					};

					await db.messageCache.put(nextEntry);

					const conversationKey: [ConversationCacheDB['network'], string] = [
						network,
						participant
					];
					const conversation = await db.conversationCache.get(conversationKey);
					if (!conversation) {
						await db.conversationCache.put({
							network,
							participantAddress: participant,
							participantName: undefined,
							lastMessage: encryptedPreview,
							lastTimestamp: nextEntry.timestamp,
							unreadCount: 0,
							updatedAt: nextEntry.timestamp
						});
					} else {
						const nextLastTimestamp = Math.max(conversation.lastTimestamp, nextEntry.timestamp);
						const nextLastMessage = nextEntry.timestamp >= conversation.lastTimestamp
							? encryptedPreview
							: conversation.lastMessage;
						await db.conversationCache.update(conversationKey, {
							lastMessage: nextLastMessage,
							lastTimestamp: nextLastTimestamp,
							updatedAt: nextLastTimestamp
						});
					}
				}),
			catch: (cause) => cause
		});

		yield* sendValidatedResponseEffect(MutationResponseSchema, { ok: true }, sendResponse);
	}).pipe(
		Effect.catchAll((cause) =>
			Effect.sync(() => {
				logInboxDebug('MESSAGE_STORE_OUTGOING:error', {
					error: cause instanceof Error ? cause.name : 'unknown'
				});
			}).pipe(
				Effect.zipRight(
					sendValidatedResponseEffect(
						MutationResponseSchema,
						{ ok: false, error: 'cache-error' },
						sendResponse
					)
				)
			)
		)
	);

const handleMessageDeleteEffect = (
	txHash: string,
	sendResponse: (response: RuntimeResponse) => void
) =>
	Effect.gen(function* () {
		const message = yield* Effect.tryPromise({
			try: () => db.messageCache.get(txHash),
			catch: (cause) => cause
		});
		if (!message?.isOwn) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'not-allowed' },
				sendResponse
			);
			return;
		}

		const isPending = message.txHash.startsWith('pending_');
		if (message.status === 'failed' || isPending) {
			yield* Effect.tryPromise({
				try: () => db.messageCache.delete(message.txHash),
				catch: (cause) => cause
			});
			yield* sendValidatedResponseEffect(MutationResponseSchema, { ok: true }, sendResponse);
			return;
		}

		const hiddenPayload = yield* Effect.tryPromise({
			try: () => encryptMessagingCachePayload(HIDDEN_MESSAGE_MARKER),
			catch: (cause) => cause
		});
		if (!hiddenPayload) {
			yield* sendValidatedResponseEffect(
				MutationResponseSchema,
				{ ok: false, error: 'cache-encryption-failed' },
				sendResponse
			);
			return;
		}

		yield* Effect.tryPromise({
			try: () =>
				db.transaction('rw', db.messageCache, db.conversationCache, async () => {
					await db.messageCache.update(message.txHash, {
						content: hiddenPayload,
						isHidden: true
					});

					const conversationKey: [MessageCacheDB['network'], string] = [
						message.network,
						message.participantAddress
					];
					const conversation = await db.conversationCache.get(conversationKey);
					if (conversation?.lastTimestamp === message.timestamp) {
						await db.conversationCache.update(conversationKey, {
							lastMessage: hiddenPayload
						});
					}
				}),
			catch: (cause) => cause
		});

		yield* sendValidatedResponseEffect(MutationResponseSchema, { ok: true }, sendResponse);
	}).pipe(
		Effect.catchAll((cause) =>
			Effect.sync(() => {
				logInboxDebug('MESSAGE_DELETE:error', {
					error: cause instanceof Error ? cause.name : 'unknown'
				});
			}).pipe(
				Effect.zipRight(
					sendValidatedResponseEffect(
						MutationResponseSchema,
						{ ok: false, error: 'cache-error' },
						sendResponse
					)
				)
			)
		)
	);

const isTrustedRuntimeSender = (sender?: chrome.runtime.MessageSender): boolean => {
	if (!sender) {
		return (false);
	}

	if (sender.id !== chrome.runtime.id) {
		return (false);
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

	return (false);
};

const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean => {
	if (a.length !== b.length) { return (false); }
	for (let i = 0; i < a.length; i++) {
		if (a[i] !== b[i]) { return (false); }
	}
	return (true);
};

const resolveAccountIndex = (seed: Uint8Array, targetAddress: string): number | undefined => {
	try {
		const target = KeetaNet.lib.Account.fromPublicKeyString(targetAddress);
		const targetPub = new Uint8Array(target.publicKey.get());

		for (let i = 0; i < 5; i++) {
			const seedCopy = new Uint8Array(seed);
			const derived = KeetaNet.lib.Account.fromSeed(seedCopy.buffer, i);
			const derivedPub = new Uint8Array(derived.publicKey.get());
			if (bytesEqual(derivedPub, targetPub)) {
				return (i);
			}
		}
	} catch {
		return (undefined);
	}
	return (undefined);
};

type RuntimeResponse =
	| { type: 'PONG' }
	| { type: 'ACTIVITY_REFRESHED' }
	| { ok: boolean }
	| { ok: true; memo: string }
	| { ok: true; plaintext: string; signature: string }
	| { ok: true; payload: unknown }
	| { ok: false; error: string }
	| { requestId: string; ok: boolean; result?: unknown; error?: string }
	| { ok: true; conversations: ConversationCacheDB[] }
	| { ok: true; messages: MessageCacheDB[] };



chrome.runtime.onSuspend.addListener(() => {
	secureLogger.warn('Keeta extension suspended');
	void runSessionControllerEffect(lockSessionEffect()).catch((error: unknown) => {
		secureLogger.warn('Failed to lock session on suspend', error);
	});
});

// Runtime message and response typing helpers
const RuntimePingMessageSchema = Schema.Struct({
	type: Schema.Literal('PING')
});

const RuntimeTokenCreatedMessageSchema = Schema.Struct({
	type: Schema.Literal('TOKEN_CREATED'),
	tokenAddress: Schema.String.pipe(Schema.minLength(1))
});

const OptimisticRecordSchema = Schema.Struct({
	id: Schema.optional(Schema.Number),
	network: Schema.Union(Schema.Literal('test'), Schema.Literal('main')),
	accountAddress: Schema.String,
	tokenAddress: Schema.optional(Schema.String),
	timestamp: Schema.Number,
	data: Schema.Unknown,
	fingerprint: Schema.String
});

const RuntimeTransactionSubmittedMessageSchema = Schema.Struct({
	type: Schema.Literal('TRANSACTION_SUBMITTED'),
	transactionHash: Schema.optional(Schema.Union(Schema.String, Schema.Null)),
	timestamp: Schema.optional(Schema.Number.pipe(Schema.int())),
	optimisticRecord: Schema.optional(OptimisticRecordSchema),
	replacedOptimisticId: Schema.optional(Schema.String)
});

const RuntimeSyncHistoryMessageSchema = Schema.Struct({
	type: Schema.Literal('SYNC_HISTORY'),
	force: Schema.optional(Schema.Boolean)
});

const RuntimeMarkHistorySeenSchema = Schema.Struct({
	type: Schema.Literal('MARK_HISTORY_SEEN'),
	network: Schema.Union(Schema.Literal('test'), Schema.Literal('main')),
	accountAddress: Schema.String.pipe(Schema.minLength(1))
});

const RuntimeLoadMoreHistorySchema = Schema.Struct({
	type: Schema.Literal('LOAD_MORE_HISTORY')
});

const RuntimeAnchorTrackOutboundSchema = Schema.Struct({
	type: Schema.Literal('ANCHOR_TRACK_OUTBOUND_TRANSFER'),
	transferId: Schema.String.pipe(Schema.minLength(1)),
	asset: Schema.String.pipe(Schema.minLength(1)),
	fromLocation: Schema.String.pipe(Schema.minLength(1)),
	toLocation: Schema.String.pipe(Schema.minLength(1)),
	network: Schema.optional(Schema.Union(Schema.Literal('test'), Schema.Literal('main'))),
	displayAmount: Schema.optional(Schema.String.pipe(Schema.minLength(1))),
	ticker: Schema.optional(Schema.String.pipe(Schema.minLength(1))),
	recipient: Schema.optional(Schema.String.pipe(Schema.minLength(1)))
});

const RuntimeAnchorFxSwapStatusSchema = Schema.Struct({
	type: Schema.Literal('ANCHOR_FX_SWAP_STATUS'),
	exchangeId: Schema.String.pipe(Schema.minLength(1)),
	status: Schema.String.pipe(Schema.minLength(1)),
	fromToken: Schema.String.pipe(Schema.minLength(1)),
	toToken: Schema.String.pipe(Schema.minLength(1)),
	sendAmount: Schema.String.pipe(Schema.minLength(1)),
	sendTicker: Schema.optional(Schema.String.pipe(Schema.minLength(1))),
	receiveAmount: Schema.String.pipe(Schema.minLength(1)),
	receiveTicker: Schema.optional(Schema.String.pipe(Schema.minLength(1))),
	updatedAt: Schema.optional(Schema.Number.pipe(Schema.int()))
});

const RuntimeCertificateStartPollingSchema = Schema.Struct({
	type: Schema.Literal('CERTIFICATE_START_POLLING'),
	regionCode: Schema.String,
	requestId: Schema.optional(Schema.String),
	providerId: Schema.optional(Schema.String)
});

const RuntimeMessageSyncSchema = Schema.Struct({
	type: Schema.Literal('MESSAGE_SYNC')
});

const RuntimeMessageSchema = Schema.Union(
	RuntimePingMessageSchema,
	RuntimeTokenCreatedMessageSchema,
	RuntimeTransactionSubmittedMessageSchema,
	RuntimeSyncHistoryMessageSchema,
	RuntimeMarkHistorySeenSchema,
	RuntimeLoadMoreHistorySchema,
	RuntimeAnchorTrackOutboundSchema,
	RuntimeAnchorFxSwapStatusSchema,
	RuntimeCertificateStartPollingSchema,
	RuntimeMessageSyncSchema,
	RuntimeConversationListSchema,
	RuntimeMessagesUnreadCountSchema,
	RuntimeMessageListSchema,
	RuntimeMessageMarkReadSchema,
	RuntimeMessageToggleHiddenSchema,
	RuntimeMessageSetReactionSchema,
	RuntimeMessageTogglePinSchema,
	RuntimeMessageDeleteSchema,
	RuntimeMessageStoreOutgoingSchema
);

type RuntimeMessage = Schema.Schema.Type<typeof RuntimeMessageSchema>;
type RuntimeMessageStoreOutgoing = Schema.Schema.Type<typeof RuntimeMessageStoreOutgoingSchema>;

const PONG_RESPONSE: RuntimeResponse = { type: 'PONG' };
const ACTIVITY_REFRESHED_RESPONSE: RuntimeResponse = { type: 'ACTIVITY_REFRESHED' };

const parseRuntimeMessage = (value: unknown): RuntimeMessage | null => {
	const result = Schema.validateEither(RuntimeMessageSchema)(value);
	if (Either.isLeft(result)) {
		return (null);
	}
	return (result.right);
};

const loadHistoryUnseenState = async (): Promise<HistoryUnseenState> => {
	try {
		const stored = await chrome.storage.local.get([HISTORY_UNSEEN_STORAGE_KEY]);
		const raw = stored[HISTORY_UNSEEN_STORAGE_KEY];
		if (raw === undefined) {
			return (defaultHistoryUnseenState());
		}

		const parsed = Schema.validateEither(HistoryUnseenStateSchema)(raw);
		if (Either.isRight(parsed)) {
			return (parsed.right);
		}
	} catch (error) {
		secureLogger.warn('Failed to load unseen history state', error);
	}

	return (defaultHistoryUnseenState());
};

const persistHistoryUnseenState = async (state: unknown): Promise<void> => {
	const parsed = Schema.validateEither(HistoryUnseenStateSchema)(state);
	if (Either.isLeft(parsed)) {
		secureLogger.warn('Rejected invalid unseen history state payload', {
			issues: parsed.left
		});
		return;
	}

	try {
		await chrome.storage.local.set({
			[HISTORY_UNSEEN_STORAGE_KEY]: parsed.right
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
		const newState: HistoryUnseenState = {
			...state,
			stateByScope: {
				...state.stateByScope,
				[scopeKey]: {
					count: 1,
					lastSeenTimestamp: timestamp
				}
			}
		};
		await persistHistoryUnseenState(newState);
		return;
	}

	const lastSeenTimestamp =
		typeof existingScope.lastSeenTimestamp === 'number'
			? existingScope.lastSeenTimestamp
			: timestamp;

	if (timestamp <= lastSeenTimestamp) {
		return;
	}

	const newState: HistoryUnseenState = {
		...state,
		stateByScope: {
			...state.stateByScope,
			[scopeKey]: {
				...existingScope,
				count: existingScope.count + 1
			}
		}
	};

	await persistHistoryUnseenState(newState);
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

		const newState: HistoryUnseenState = {
			...state,
			stateByScope: {
				...state.stateByScope,
				[scopeKey]: {
					count: 0,
					lastSeenTimestamp: Number.isFinite(maxTimestamp) ? maxTimestamp : Date.now()
				}
			}
		};
		await persistHistoryUnseenState(newState);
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

	const newState: HistoryUnseenState = {
		...state,
		stateByScope: {
			...state.stateByScope,
			[scopeKey]: {
				...existingScope,
				count: existingScope.count + increment
			}
		}
	};

	await persistHistoryUnseenState(newState);
};

/**
 * Clean up stale pending history entries when finalized entries arrive.
 * Matches pending entries to finalized entries by:
 * - Same network and account
 * - Within 10 minutes timestamp proximity
 * - Same operation type (SEND)
 * - Similar amount (parsed to bigint)
 * - Same recipient address
 */
const cleanupStalePendingHistoryEntries = async (
	network: 'test' | 'main',
	accountAddress: string,
	newFinalizedEntries: HistoryEntryDB[]
): Promise<void> => {
	if (newFinalizedEntries.length === 0) {
		return;
	}

	const isDataObject = (data: unknown): data is { [key: string]: unknown } =>
		typeof data === 'object' && data !== null;

	const extractDataField = (data: unknown, field: string): string => {
		if (!isDataObject(data)) {
			return ('');
		}
		const value = data[field];
		if (value === null || value === undefined) {
			return ('');
		}
		if (typeof value === 'string') {
			return (value.trim());
		}
		if (typeof value === 'number' || typeof value === 'bigint') {
			return (String(value));
		}
		return ('');
	};

	try {
		// Find all pending entries for this account/network
		// Include both normal 'pending-' and 'anchor-outbound:' (swap) records
		const allPendingEntries = await db.history
			.where('[network+accountAddress]')
			.equals([network, accountAddress])
			.filter((entry) =>
				entry.fingerprint.startsWith('pending-') ||
				entry.fingerprint.startsWith('anchor-outbound:')
			)
			.toArray();

		if (allPendingEntries.length === 0) {
			return;
		}

		const pendingIdsToDelete: number[] = [];
		const TIME_PROXIMITY_MS = 60 * 60 * 1000; // 60 minutes (anchor swaps can be slow)

		for (const pending of allPendingEntries) {
			const pendingData = pending.data;
			if (!isDataObject(pendingData)) {
				continue;
			}

			const pendingValid = Schema.validateEither(HistoryRecordSchema)(pendingData);
			if (Either.isLeft(pendingValid)) {
				continue;
			}
			const pendingRecord = pendingValid.right;

			const pendingAmount = extractDataField(pendingData, 'amount');
			const pendingTo = extractDataField(pendingData, 'to').toLowerCase();
			const pendingType = resolveOperationType(pendingRecord);

			// Find a matching finalized entry
			const hasMatch = newFinalizedEntries.some((finalized) => {
				const finalizedData = finalized.data;
				if (!isDataObject(finalizedData)) {
					return (false);
				}

				const finalizedValid = Schema.validateEither(HistoryRecordSchema)(finalizedData);
				if (Either.isLeft(finalizedValid)) {
					return (false);
				}
				const finalizedRecord = finalizedValid.right;

				const finalizedType = resolveOperationType(finalizedRecord);

				// Check for type match
				// 1. Exact match (SEND -> SEND)
				// 2. Anchor match (ANCHOR_PAYOUT -> RECEIVE or SEND)
				const isExactMatch = finalizedType === pendingType;
				const isAnchorMatch =
					pendingType === 'ANCHOR_PAYOUT' &&
					(finalizedType === 'RECEIVE' || finalizedType === 'SEND');

				if (!isExactMatch && !isAnchorMatch) {
					return (false);
				}

				// Must be within time proximity
				const timeDiff = Math.abs(finalized.timestamp - pending.timestamp);
				if (timeDiff > TIME_PROXIMITY_MS) {
					return (false);
				}

				// Compare amounts (as strings, handling bigint conversion)
				const finalizedAmount = extractDataField(finalizedData, 'amount');
				// Basic check first
				if (pendingAmount !== finalizedAmount) {
					// Try parsing as bigint for more robust comparison
					try {
						const pendingBigInt = BigInt(pendingAmount);
						const finalizedBigInt = BigInt(finalizedAmount);
						if (pendingBigInt !== finalizedBigInt) {
							return (false);
						}
					} catch {
						// If parsing fails and strings don't match, not a match
						return (false);
					}
				}

				// Compare addresses
				// For normal sends, recipient MUST match
				if (!isAnchorMatch) {
					const finalizedTo = extractDataField(finalizedData, 'to').toLowerCase();
					if (pendingTo && finalizedTo && pendingTo !== finalizedTo) {
						return (false);
					}
				} else {
					// For anchor swaps, we relax address matching because the
					// optimistic record might point to a bridge address while the
					// final record comes from a vault.
					// However, if we have directionality, we should check it.
					// e.g. if it was an outbound swap, we expect an outbound finalized tx (SEND)
					// if it was an inbound swap (payout), we expect a RECEIVE.

					// If ANCHOR_PAYOUT usually implies receiving funds:
					if (finalizedType === 'RECEIVE') {
						// Payout received: Check that recipient is US (which it implicitly is by virtue of being in our history)
						// But pendingFrom (bridge) might not match finalizedFrom (vault)
						// capable of fuzzy matching just on amount + time + type for swaps.
					}
				}

				return (true);
			});

			if (hasMatch && pending.id !== undefined) {
				pendingIdsToDelete.push(pending.id);
			}
		}

		if (pendingIdsToDelete.length > 0) {
			await db.history.bulkDelete(pendingIdsToDelete);
			secureLogger.debug('[HistorySync] Cleaned up stale pending entries', {
				count: pendingIdsToDelete.length,
				ids: pendingIdsToDelete
			});
		}
	} catch (error) {
		// Log but don't fail - cleanup is best-effort
		secureLogger.warn('[HistorySync] Failed to cleanup stale pending entries', error);
	}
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
	let addedFinalizedEntries: HistoryEntryDB[] = [];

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

		const entries: HistoryEntryDB[] = [];
		for (const record of historyPage.records) {
			const parsed = Schema.validateEither(HistoryRecordSchema)(record);
			if (Either.isLeft(parsed)) {
				secureLogger.warn('HistorySync.invalidHistoryRecord', { issues: parsed.left });
				continue;
			}

			const safeRecord = parsed.right;
			const timestamp = normalizeHistoryTimestamp(safeRecord.timestamp) ?? Date.now();
			const tokenAddress =
				typeof safeRecord.token === 'string'
					? safeRecord.token
					: typeof safeRecord.tokenAddress === 'string'
						? safeRecord.tokenAddress
						: undefined;

			const fingerprint = historyRecordFingerprint(safeRecord, timestamp);

			entries.push({
				network,
				accountAddress: normalizedAccount,
				tokenAddress,
				timestamp,
				data: safeRecord,
				fingerprint
			});
		}

		const wasFullySynced = currentSyncState?.hasMore === false;
		const syncStateUpdate = {
			network,
			accountAddress: normalizedAccount,
			lastSyncTimestamp: Date.now(),
			lastCursor: loadMore ? historyPage.cursor : (wasFullySynced ? (currentSyncState?.lastCursor ?? null) : historyPage.cursor),
			hasMore: loadMore ? historyPage.hasMore : (wasFullySynced ? false : historyPage.hasMore)
		};

		if (entries.length === 0) {
			if (currentSyncState?.id !== undefined) {
				await db.syncState.update(currentSyncState.id, syncStateUpdate);
			} else {
				await db.syncState.add(syncStateUpdate);
			}
			return;
		}

		// 1. Deduplicate entries within the batch (SDK might return duplicates)
		const uniqueEntriesMap = new Map<string, HistoryEntryDB>();
		for (const entry of entries) {
			uniqueEntriesMap.set(entry.fingerprint, entry);
		}
		const uniqueEntries = Array.from(uniqueEntriesMap.values());

		// 2. Check for duplicates in DB (pre-filter)
		const fingerprints = uniqueEntries.map((e) => e.fingerprint);
		const existingRows = await db.history.where('fingerprint').anyOf(fingerprints).toArray();
		// Fingerprints are only unique within one account on one network: the same
		// on-chain transaction appears in both the sender's and the receiver's
		// history under the same record id. Matching globally made whichever
		// account synced first claim the row and silently suppressed the other's.
		const existing = existingRows.filter(
			(e) => e.network === network && e.accountAddress === normalizedAccount
		);

		const existingFingerprints = new Set(existing.map((e) => e.fingerprint));
		const newEntries = uniqueEntries.filter((e) => !existingFingerprints.has(e.fingerprint));

		if (newEntries.length > 0) {
			for (const entry of newEntries) {
				const parsedEntry = safeParseHistoryRecord(entry.data);
				if (!parsedEntry.ok) {
					continue;
				}
				const opType = resolveOperationType(parsedEntry.data);
				// Messages belong to the Inbox (conversation unread counts), so
				// they must not raise the Transactions badge.
				if (!opType.includes('FEE') && !isMessageHistoryRecord(parsedEntry.data)) {
					newEntryTimestamps.push(entry.timestamp);
				}
			}

			await db.history.bulkAdd(newEntries);
			addedFinalizedEntries = newEntries;

			// 3. Post-insertion cleanup: Ensure no duplicates exist in DB for these fingerprints
			// This handles race conditions and cleans up pre-existing duplicates
			const allMatchRows = await db.history.where('fingerprint').anyOf(fingerprints).toArray();
			// Same scoping as above: deduplicating across accounts deletes the
			// counterparty's copy of a shared transaction.
			const allMatches = allMatchRows.filter(
				(e) => e.network === network && e.accountAddress === normalizedAccount
			);
			// Group by fingerprint
			const byFingerprint = new Map<string, HistoryEntryDB[]>();
			for (const record of allMatches) {
				const list = byFingerprint.get(record.fingerprint) ?? [];
				list.push(record);
				byFingerprint.set(record.fingerprint, list);
			}

			const idsToDelete: number[] = [];
			for (const [, records] of byFingerprint) {
				if (records.length > 1) {
					// Sort by id descending (keep newest?) or ascending (keep oldest?)
					// Usually keeping first one found is stable. Sorted by ID means keeping oldest insertion.
					records.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
					// Keep the first one, delete the rest
					const toDelete = records.slice(1);
					for (const d of toDelete) {
						if (d.id !== undefined) { idsToDelete.push(d.id); }
					}
				}
			}

			if (idsToDelete.length > 0) {
				await db.history.bulkDelete(idsToDelete);
				secureLogger.debug('[HistorySync] Removed duplicate history entries from DB', {
					count: idsToDelete.length,
					fingerprints: fingerprints.length
				});
			}
		} else {
			secureLogger.warn('[PAGINATION] No new entries to add - all duplicates!');
		}

		if (currentSyncState?.id !== undefined) {
			await db.syncState.update(currentSyncState.id, syncStateUpdate);
		} else {
			await db.syncState.add(syncStateUpdate);
		}
	});

	await updateHistoryUnseenAfterSync(network, normalizedAccount, newEntryTimestamps, loadMore);

	// Clean up stale pending entries that now have finalized matches
	if (addedFinalizedEntries.length > 0) {
		await cleanupStalePendingHistoryEntries(network, normalizedAccount, addedFinalizedEntries);
	}
};

const createAssetMovementClientForSession = async () => {
	try {
		const state = await runSessionControllerEffect(getSessionStateEffect());
		if (!state.session || state.session.isLocked) {
			return (null);
		}

		const secrets = await runSessionControllerEffect(getSessionSecretsSnapshotEffect());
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

const isAssetLocationLike = (v: unknown): v is AssetLocationLike => {
	return (typeof v === 'string' || (typeof v === 'object' && v !== null));
};

const isMovableAsset = (v: unknown): v is MovableAsset => {
	return (typeof v === 'string' || (typeof v === 'object' && v !== null));
};

const isAnchorTransferToDetails = (v: unknown): v is AnchorTransferToDetails => {
	return (v === undefined || (typeof v === 'object' && v !== null));
};

const pollAnchorOutboundStatus = async (payload: Schema.Schema.Type<typeof RuntimeAnchorTrackOutboundSchema>): Promise<void> => {
	const client = await createAssetMovementClientForSession();
	if (!client) {
		secureLogger.warn('Anchor tracking: client not available');
		return;
	}
	let sessionNetwork: 'test' | 'main' | null = null;
	let sessionAccountAddress: string | null = null;
	try {
		const state = await runSessionControllerEffect(getSessionStateEffect());
		if (!state.session || state.session.isLocked) {
			return;
		}
		const network = state.session.network;
		if (network !== 'test' && network !== 'main') {
			return;
		}
		sessionNetwork = network;

		const secrets = await runSessionControllerEffect(getSessionSecretsSnapshotEffect());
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

	if (!isAssetLocationLike(payload.fromLocation)) {
		return;
	}
	const fromLocation = payload.fromLocation;

	if (!isAssetLocationLike(payload.toLocation)) {
		return;
	}
	const toLocation = payload.toLocation;

	if (!isMovableAsset(payload.asset)) {
		return;
	}
	const asset = payload.asset;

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

					const toDetails = isAnchorTransferToDetails(transaction.to) ? transaction.to : undefined;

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

// Concurrency lock for history sync
let isHistorySyncing = false;

const syncHistory = async (loadMore: boolean = false): Promise<void> => {
	if (isHistorySyncing) {
		secureLogger.debug('[HistorySync] Sync already in progress, skipping');
		return;
	}

	isHistorySyncing = true;
	try {
		const state = await runSessionControllerEffect(getSessionStateEffect());
		const session = state.session;
		if (!session || (session.isLocked ?? true)) {
			return;
		}

		const network = session.network;
		const accountAddress = normalizeAccountPublicKey(session.account.publicKeyString);
		if (!accountAddress) {
			return;
		}

		const secrets = await runSessionControllerEffect(getSessionSecretsSnapshotEffect());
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

		if (loadMore) {
			await runHistorySyncTransaction(client, network, accountAddress, true);
		} else {
			await runHistorySyncTransaction(client, network, accountAddress, false);

			// If simpler loop is needed, we can add it here, or rely on runHistorySyncTransaction
			// For now, let's keep the single call or re-implement the loop if necessary.
			// The previous logic had a loop for 'catch up'.
			// For deduplication purposes, single sync is safer.
			// Let's stick to simple sync first.
			// If we need the loop:
			/*
			const maxPages = 200;
			let previousCursor: string | null = null;
			for (let page = 0; page < maxPages; page += 1) {
				const syncState = await db.syncState
					.where('[network+accountAddress]')
					.equals([network, accountAddress])
					.first();
				if (!syncState?.hasMore || !syncState.lastCursor || syncState.lastCursor === previousCursor) {
					break;
				}
				previousCursor = syncState.lastCursor;
				await runHistorySyncTransaction(client, network, accountAddress, true);
			}
			*/
		}

	} catch (error) {
		secureLogger.error('History sync failed:', error);
	} finally {
		isHistorySyncing = false;
	}
};

// Certificate verification polling storage key
const PENDING_CERTIFICATE_VERIFICATION_KEY = 'keythings:certificates:pending-verification';
const CERTIFICATE_STATUS_KEY = 'keythings:certificates:status';

type GetCertificatesRequest = Parameters<InstanceType<typeof KYC.Client>['getCertificates']>[1];

const resolveAccountAddress = (account: object): string | null => {
	const pk: unknown = Reflect.get(account, 'publicKeyString');
	if (pk && typeof pk === 'object') {
		const getFn: unknown = Reflect.get(pk, 'get');
		if (typeof getFn === 'function') {
			try {
				const result: unknown = getFn.call(pk);
				if (typeof result === 'string') {
					return (result);
				}
			} catch {
				// ignore
			}
		}
	}
	return (null);
};

interface CertificateResponse {
	ok?: boolean;
	results?: unknown[];
	retryAfter?: number;
}
const isCertificateResponse = (v: unknown): v is CertificateResponse => {
	return (typeof v === 'object' && v !== null);
};

interface CertEntry {
	certificate?: InstanceType<typeof KeetaNet.lib.Utils.Certificate.Certificate>;
	intermediates?: Set<InstanceType<typeof KeetaNet.lib.Utils.Certificate.Certificate>>;
}
const isCertEntry = (v: unknown): v is CertEntry => {
	return (typeof v === 'object' && v !== null && 'certificate' in v);
};

const pollCertificateVerification = async (
	payload: Schema.Schema.Type<typeof RuntimeCertificateStartPollingSchema>
): Promise<void> => {
	try {
		const state = await runSessionControllerEffect(getSessionStateEffect());
		if (!state.session || state.session.isLocked) {
			return;
		}

		const secrets = await runSessionControllerEffect(getSessionSecretsSnapshotEffect());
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
		const accountAddress = resolveAccountAddress(account);
		if (typeof accountAddress !== 'string' || accountAddress.length === 0) {
			secureLogger.warn('[CertificatePolling] Missing account address');
			return;
		}

		// requestId is optional on the incoming message but required by the KYC
		// API. The previous guard used an always-true predicate, so this return
		// never fired and undefined was sent as the request id.
		const reqId = payload.requestId;
		if (reqId === undefined || reqId.length === 0) {
			secureLogger.warn('[CertificatePolling] Missing request id');
			return;
		}

		if (!isISOCountryCode(payload.regionCode)) {
			secureLogger.warn('[CertificatePolling] Unrecognised region code');
			return;
		}
		const regionCodes = [payload.regionCode];

		// Round-trip through the SDK so the address is both validated and carries
		// the branded public-key type the request expects.
		const requestAccount = KeetaNet.lib.Account.fromPublicKeyString(accountAddress).publicKeyString.get();

		// countryCodes and id are nominal branded types in the anchor SDK with no
		// exported constructors, so the boundary needs one assertion. Everything
		// reaching it has been validated above: the region code against the ISO
		// country list, the id as a non-empty string, and the account by
		// round-tripping through the SDK's own parser. This replaces an
		// always-true "type guard" that asserted the same thing while performing
		// no validation at all.
		// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- nominal brand, no SDK constructor; inputs validated above
		const request = {
			account: requestAccount,
			countryCodes: regionCodes,
			signed,
			id: reqId
		} as unknown as GetCertificatesRequest;

		// Poll for certificates
		const maxAttempts = 60;
		const baseDelayMs = 2000;

		for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
			// Check if session is still valid
			const currentState = await runSessionControllerEffect(getSessionStateEffect());
			if (!currentState.session || currentState.session.isLocked) {
				return;
			}

			try {
				// Also optional on the message but required by the API, and guarded
				// by the same always-true predicate as the request id was.
				const providerId = payload.providerId;
				if (providerId === undefined || providerId.length === 0) {
					secureLogger.warn('[CertificatePolling] Missing provider id');
					return;
				}

				// ProviderID is likewise a nominal brand with no exported constructor;
				// providerId is checked non-empty immediately above.
				const response: unknown = await kycClient.getCertificates(
					// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- nominal brand, no SDK constructor; checked non-empty above
					providerId as Parameters<InstanceType<typeof KYC.Client>['getCertificates']>[0],
					request
				);

				if (isCertificateResponse(response) && response.ok) {
					const results = response.results ?? [];
					if (results.length > 0) {
						// Apply certificates to the account
						let savedCount = 0;
						for (const entry of results) {
							try {
								if (!isCertEntry(entry)) {
									continue;
								}
								const certEntry = entry;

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
							} catch (certError: unknown) {
								secureLogger.error('[CertificatePolling] Failed to save certificate on-chain', certError instanceof Error ? certError : new Error(String(certError)));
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
				const retryAfterRaw = isCertificateResponse(response) ? response.retryAfter : undefined;
				const retryAfter = typeof retryAfterRaw === 'number' && retryAfterRaw > 0 ? retryAfterRaw : baseDelayMs;

				await new Promise((resolve) => setTimeout(resolve, retryAfter));
			} catch (pollError: unknown) {
				secureLogger.warn('[CertificatePolling] Poll attempt failed', { attempt, error: pollError instanceof Error ? pollError : new Error(String(pollError)) });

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
			logInboxDebug('RuntimeMessage:untrusted', {
				type: runtimeMessage.type,
				hasTab: Boolean(sender?.tab)
			});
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
			const replacedOptimisticId = runtimeMessage.replacedOptimisticId;

			if (optimisticRecord) {
				const txTask = async () => {
					// If we are replacing a temporary pending record, delete it first
					if (replacedOptimisticId && typeof replacedOptimisticId === 'string') {
						try {
							await db.history.where('fingerprint').equals(replacedOptimisticId).delete();
						} catch (error) {
							secureLogger.warn('SERVICE_WORKER failed to delete replaced optimistic record', error);
						}
					}

					await db.history.add(optimisticRecord);
					await incrementHistoryUnseenForScope({
						network: optimisticRecord.network,
						accountAddress: optimisticRecord.accountAddress,
						timestamp: optimisticRecord.timestamp
					});
				};

				void txTask().catch((error: unknown) => {
					// Log but don't fail - it's okay if optimistic insert fails (e.g., duplicate)
					secureLogger.warn('SERVICE_WORKER failed to insert optimistic history record', error);
				});
			} else {
				void (async () => {
					try {
						const state = await runSessionControllerEffect(getSessionStateEffect());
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
			// New activity may include messages; keep the Inbox badge current too.
			maybeRunAmbientMessageSync();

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
				const newState: HistoryUnseenState = {
					...state,
					stateByScope: {
						...state.stateByScope,
						[scopeKey]: {
							count: 0,
							lastSeenTimestamp: Date.now()
						}
					}
				};
				await persistHistoryUnseenState(newState);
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
		} else if (runtimeMessage.type === 'CONVERSATION_LIST') {
			void runBackgroundEffect(
				handleConversationListEffect(sendResponse).pipe(
					Effect.provide(sessionControllerLayer),
					Effect.provide(messagingCacheLayer)
				)
			);
			return (true);
		} else if (runtimeMessage.type === 'MESSAGES_UNREAD_COUNT') {
			// The popup polls this every 15s, which makes it the steady heartbeat:
			// sync first (throttled), so the count being read can actually rise
			// while the user is anywhere in the wallet.
			maybeRunAmbientMessageSync();
			void runBackgroundEffect(
				handleMessagesUnreadCountEffect(sendResponse).pipe(
					Effect.provide(sessionControllerLayer)
				)
			);
			return (true);
		} else if (runtimeMessage.type === 'MESSAGE_LIST') {
			void runBackgroundEffect(
				handleMessageListEffect(runtimeMessage.participantAddress, sendResponse).pipe(
					Effect.provide(sessionControllerLayer),
					Effect.provide(messagingCacheLayer)
				)
			);
			return (true);
		} else if (runtimeMessage.type === 'MESSAGE_MARK_READ') {
			void runBackgroundEffect(
				handleMessageMarkReadEffect(runtimeMessage.participantAddress, sendResponse).pipe(
					Effect.provide(sessionControllerLayer)
				)
			);
			return (true);
		} else if (runtimeMessage.type === 'MESSAGE_TOGGLE_HIDDEN') {
			void runBackgroundEffect(
				handleMessageToggleHiddenEffect(runtimeMessage.txHash, sendResponse)
			);
			return (true);
		} else if (runtimeMessage.type === 'MESSAGE_SET_REACTION') {
			void runBackgroundEffect(
				handleMessageSetReactionEffect(runtimeMessage.txHash, runtimeMessage.reaction ?? null, sendResponse)
			);
			return (true);
		} else if (runtimeMessage.type === 'MESSAGE_TOGGLE_PIN') {
			void runBackgroundEffect(
				handleMessageTogglePinEffect(runtimeMessage.txHash, sendResponse)
			);
			return (true);
		} else if (runtimeMessage.type === 'MESSAGE_STORE_OUTGOING') {
			void runBackgroundEffect(
				handleMessageStoreOutgoingEffect(runtimeMessage, sendResponse).pipe(
					Effect.provide(sessionControllerLayer)
				)
			);
			return (true);
		} else if (runtimeMessage.type === 'MESSAGE_DELETE') {
			void runBackgroundEffect(
				handleMessageDeleteEffect(runtimeMessage.txHash, sendResponse)
			);
			return (true);
		} else if (runtimeMessage.type === 'MESSAGE_SYNC') {
			logInboxDebug('MESSAGE_SYNC:request');
			const rateKey = getRateLimitKey(sender);
			if (isRateLimited(messageSyncRateLimitBySender, rateKey, MESSAGE_SYNC_RATE_LIMIT_MS)) {
				logInboxDebug('MESSAGE_SYNC:rate-limited');
				sendResponse({ ok: false, error: 'rate-limited' });
				return (true);
			}

			logInboxDebug('MESSAGE_SYNC:accepted');
			sendResponse({ ok: true });
			void runBackgroundMessageSync().then(() => {
				logInboxDebug('MESSAGE_SYNC:complete');
			}).catch((error: unknown) => {
				logInboxDebug('MESSAGE_SYNC:error', {
					error: error instanceof Error ? error.name : 'unknown'
				});
				secureLogger.warn('[ServiceWorker] MESSAGE_SYNC failed', error);
			});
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
		const newValue: unknown = changes[SETTINGS_STORAGE_KEY].newValue;
		const settings = normalizeSettings(newValue);
		if (settings.defaultLayout) {
			updateSidePanelBehavior(settings.defaultLayout);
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
