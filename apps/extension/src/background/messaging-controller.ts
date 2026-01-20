import { Effect } from 'effect';
import { db, type ConversationCacheDB, type MessageCacheDB } from '../lib/db';
import {
	enforceMessagingCacheRetentionEffect,
	safeParseConversationCacheEntriesEffect,
	safeParseMessageCacheEntriesEffect
} from '../lib/messaging-cache-effect';
import {
	encryptMessagingCachePayload,
	readMessagingCachePayload
} from '../lib/messaging-cache-crypto';
import { getSessionStateEffect } from './session-controller-effect';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import {
	CacheError,
	EncryptionFailedError,
	InvalidAddressError,
	InvalidSenderError,
	NotAllowedError,
	NotFoundError,
	WalletLockedError
} from '../lib/rpc-schema';
import { HIDDEN_MESSAGE_MARKER } from '../lib/messaging-runtime';

// Debug helper (internal)
type InboxDebugDetails = { [key: string]: unknown };
type InboxDebugEntry = { ts: number; label: string; details?: InboxDebugDetails };
declare global {
	var __inboxDebug: InboxDebugEntry[] | undefined;
}
const logInboxDebug = (label: string, details?: InboxDebugDetails): void => {
	try {
		if (!Array.isArray(globalThis.__inboxDebug)) {
			globalThis.__inboxDebug = [];
		}
		globalThis.__inboxDebug.push({ ts: Date.now(), label, details });
	} catch {
		// Ignore
	}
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

export const getConversationsEffect = Effect.gen(function* () {
	logInboxDebug('CONVERSATION_LIST:request');
	const network = yield* resolveActiveNetworkEffect();
	if (!network) {
		logInboxDebug('CONVERSATION_LIST:blocked', { reason: 'wallet-locked' });
		return (yield* Effect.fail(new WalletLockedError()));
	}

	yield* enforceMessagingCacheRetentionEffect();

	const recs = yield* Effect.tryPromise({
		try: () => db.conversationCache.orderBy('updatedAt').reverse().toArray(),
		catch: (cause) => new CacheError(String(cause))
	});

	const filtered = recs.filter((conv) => conv.network === network);
	const parsed = yield* safeParseConversationCacheEntriesEffect(filtered).pipe(
		Effect.catchAll(e => Effect.fail(new CacheError(String(e))))
	);

	const conversations: ConversationCacheDB[] = [];
	for (const conv of parsed) {
		const hydrated = yield* Effect.tryPromise({
			try: () => hydrateConversationCacheEntry(conv),
			catch: (cause) => cause
		}).pipe(Effect.catchAll(() => Effect.succeed(null)));
		if (hydrated) {
			conversations.push(hydrated);
		}
	}

	logInboxDebug('CONVERSATION_LIST:response', { count: conversations.length });
	return (conversations);
});

export const getMessagesEffect = (participantAddress: string) =>
	Effect.gen(function* () {
		logInboxDebug('MESSAGE_LIST:request', { addressLength: participantAddress.length });

		const network = yield* resolveActiveNetworkEffect();
		if (!network) {
			return (yield* Effect.fail(new WalletLockedError()));
		}

		yield* enforceMessagingCacheRetentionEffect();

		const normalized = normalizeAccountPublicKey(participantAddress) ?? participantAddress.trim();
		if (!normalized) {
			return (yield* Effect.fail(new InvalidAddressError()));
		}

		const recs = yield* Effect.tryPromise({
			try: () =>
				db.messageCache
					.where('[network+participantAddress]')
					.equals([network, normalized])
					.sortBy('timestamp'),
			catch: (cause) => new CacheError(String(cause))
		});

		const parsed = yield* safeParseMessageCacheEntriesEffect(recs).pipe(
			Effect.catchAll(e => Effect.fail(new CacheError(String(e))))
		);

		const messages: MessageCacheDB[] = [];
		for (const msg of parsed) {
			const hydrated = yield* Effect.tryPromise({
				try: () => hydrateMessageCacheEntry(msg),
				catch: (cause) => cause
			}).pipe(Effect.catchAll(() => Effect.succeed(null)));
			if (hydrated) {
				messages.push(hydrated);
			}
		}

		logInboxDebug('MESSAGE_LIST:response', { count: messages.length });
		return (messages);
	});

export const markReadEffect = (participantAddress: string) =>
	Effect.gen(function* () {
		const network = yield* resolveActiveNetworkEffect();
		if (!network) {
			return (yield* Effect.fail(new WalletLockedError()));
		}

		const normalized = normalizeAccountPublicKey(participantAddress) ?? participantAddress.trim();
		if (!normalized) {
			return (yield* Effect.fail(new InvalidAddressError()));
		}

		const candidates = normalized === participantAddress
			? [normalized]
			: [normalized, participantAddress];

		let updated = false;
		for (const participant of candidates) {
			const key: [ConversationCacheDB['network'], string] = [network, participant];
			const existing = yield* Effect.tryPromise({
				try: () => db.conversationCache.get(key),
				catch: (cause) => new CacheError(String(cause))
			});
			if (existing?.unreadCount && existing.unreadCount > 0) {
				yield* Effect.tryPromise({
					try: () => db.conversationCache.update(key, { unreadCount: 0 }),
					catch: (cause) => new CacheError(String(cause))
				});
				updated = true;
				break;
			}
		}

		if (updated) {
			yield* Effect.tryPromise({
				try: () => updateUnreadBadge(),
				catch: (cause) => cause
			}).pipe(Effect.ignore);
		}
	});

export const toggleHiddenEffect = (txHash: string) =>
	Effect.gen(function* () {
		const message = yield* Effect.tryPromise({
			try: () => db.messageCache.get(txHash),
			catch: (cause) => new CacheError(String(cause))
		});

		if (!message || message.isOwn) {
			return (yield* Effect.fail(new NotAllowedError()));
		}

		const nextHidden = !message.isHidden;
		yield* Effect.tryPromise({
			try: () => db.messageCache.update(txHash, { isHidden: nextHidden }),
			catch: (cause) => new CacheError(String(cause))
		});
	});

export const setReactionEffect = (txHash: string, reaction: string | null) =>
	Effect.gen(function* () {
		const message = yield* Effect.tryPromise({
			try: () => db.messageCache.get(txHash),
			catch: (cause) => new CacheError(String(cause))
		});

		if (!message || message.isOwn) {
			return (yield* Effect.fail(new NotAllowedError()));
		}

		const nextReaction = reaction && message.reaction === reaction ? null : reaction;
		yield* Effect.tryPromise({
			try: () => db.messageCache.update(txHash, { reaction: nextReaction }),
			catch: (cause) => new CacheError(String(cause))
		});
	});

export const togglePinEffect = (txHash: string) =>
	Effect.gen(function* () {
		const message = yield* Effect.tryPromise({
			try: () => db.messageCache.get(txHash),
			catch: (cause) => new CacheError(String(cause))
		});

		if (!message) {
			return (yield* Effect.fail(new NotFoundError()));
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
			catch: (cause) => new CacheError(String(cause))
		});
	});

export const deleteMessageEffect = (txHash: string) =>
	Effect.gen(function* () {
		const message = yield* Effect.tryPromise({
			try: () => db.messageCache.get(txHash),
			catch: (cause) => new CacheError(String(cause))
		});

		if (!message?.isOwn) {
			return (yield* Effect.fail(new NotAllowedError()));
		}

		const isPending = message.txHash.startsWith('pending_');
		if (message.status === 'failed' || isPending) {
			yield* Effect.tryPromise({
				try: () => db.messageCache.delete(message.txHash),
				catch: (cause) => new CacheError(String(cause))
			});
			return;
		}

		const hiddenPayload = yield* Effect.tryPromise({
			try: () => encryptMessagingCachePayload(HIDDEN_MESSAGE_MARKER),
			catch: (cause) => new CacheError(String(cause))
		});

		if (!hiddenPayload) {
			return (yield* Effect.fail(new EncryptionFailedError()));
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
					if (conversation && conversation.lastTimestamp === message.timestamp) {
						await db.conversationCache.update(conversationKey, {
							lastMessage: hiddenPayload
						});
					}
				}),
			catch: (cause) => new CacheError(String(cause))
		});
	});

export const storeOutgoingEffect = (
	params: {
		txHash: string,
		participantAddress: string,
		content: string,
		timestamp: number,
		replyTo?: string,
		status?: 'sending' | 'sent' | 'delivered' | 'failed',
		isEncrypted?: boolean
	}
) =>
	Effect.gen(function* () {
		const network = yield* resolveActiveNetworkEffect();
		if (!network) {
			return (yield* Effect.fail(new WalletLockedError()));
		}

		const state = yield* getSessionStateEffect();
		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new WalletLockedError()));
		}

		const senderAddress =
			normalizeAccountPublicKey(state.session.account.publicKeyString) ??
			state.session.account.publicKeyString.trim();
		if (!senderAddress) {
			return (yield* Effect.fail(new InvalidSenderError()));
		}

		const participant =
			normalizeAccountPublicKey(params.participantAddress) ??
			params.participantAddress.trim();
		if (!participant) {
			return (yield* Effect.fail(new InvalidAddressError()));
		}

		const encryptedContent = yield* Effect.tryPromise({
			try: () => encryptMessagingCachePayload(params.content),
			catch: (cause) => new CacheError(String(cause))
		});
		if (!encryptedContent) {
			return (yield* Effect.fail(new EncryptionFailedError()));
		}

		const previewText = params.content.slice(0, 50);
		const encryptedPreview = yield* Effect.tryPromise({
			try: () => encryptMessagingCachePayload(previewText),
			catch: (cause) => new CacheError(String(cause))
		});
		if (!encryptedPreview) {
			return (yield* Effect.fail(new EncryptionFailedError()));
		}

		const status = params.status ?? 'sending';
		const entry: MessageCacheDB = {
			txHash: params.txHash,
			network,
			participantAddress: participant,
			senderAddress,
			content: encryptedContent,
			timestamp: params.timestamp,
			replyTo: params.replyTo,
			isOwn: true,
			status,
			isEncrypted: params.isEncrypted ?? true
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
			catch: (cause) => new CacheError(String(cause))
		});
	});


