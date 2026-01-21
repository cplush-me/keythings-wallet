import { Schema, Either } from 'effect';
import type { ConversationCacheDB, MessageCacheDB } from './db';
import { db } from './db';

const NetworkSchema = Schema.Union(Schema.Literal('test'), Schema.Literal('main'));
const MessageStatusSchema = Schema.Union(Schema.Literal('sending'), Schema.Literal('sent'), Schema.Literal('delivered'), Schema.Literal('failed'));

export const MessageCacheSchema = Schema.Struct({
	txHash: Schema.String.pipe(Schema.minLength(1)),
	network: NetworkSchema,
	participantAddress: Schema.String.pipe(Schema.minLength(1)),
	senderAddress: Schema.String.pipe(Schema.minLength(1)),
	content: Schema.String,
	timestamp: Schema.Number.pipe(Schema.greaterThanOrEqualTo(0)),
	replyTo: Schema.optional(Schema.String.pipe(Schema.minLength(1))),
	reaction: Schema.optional(Schema.Union(Schema.String.pipe(Schema.minLength(1)), Schema.Null)),
	isHidden: Schema.optional(Schema.Boolean),
	pinnedAt: Schema.optional(Schema.Union(Schema.Number.pipe(Schema.greaterThanOrEqualTo(0)), Schema.Null)),
	isOwn: Schema.Boolean,
	status: MessageStatusSchema,
	isEncrypted: Schema.optional(Schema.Boolean)
});

export const ConversationCacheSchema = Schema.Struct({
	network: NetworkSchema,
	participantAddress: Schema.String.pipe(Schema.minLength(1)),
	participantName: Schema.optional(Schema.String.pipe(Schema.minLength(1))),
	lastMessage: Schema.String,
	lastTimestamp: Schema.Number.pipe(Schema.greaterThanOrEqualTo(0)),
	unreadCount: Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(0)),
	updatedAt: Schema.Number.pipe(Schema.greaterThanOrEqualTo(0))
});

const parseMessageCacheEntry = (value: unknown): MessageCacheDB | null => {
	const parsed = Schema.decodeUnknownEither(MessageCacheSchema)(value);
	return (Either.isRight(parsed) ? parsed.right : null);
};

const parseConversationCacheEntry = (value: unknown): ConversationCacheDB | null => {
	const parsed = Schema.decodeUnknownEither(ConversationCacheSchema)(value);
	return (Either.isRight(parsed) ? parsed.right : null);
};

export const safeParseMessageCacheEntries = (values: unknown[]): MessageCacheDB[] =>
	values
		.map(parseMessageCacheEntry)
		.filter((value): value is MessageCacheDB => value !== null);

export const safeParseConversationCacheEntries = (values: unknown[]): ConversationCacheDB[] =>
	values
		.map(parseConversationCacheEntry)
		.filter((value): value is ConversationCacheDB => value !== null);

export const clearMessagingCache = async (): Promise<void> => {
	try {
		await db.transaction('rw', db.messageCache, db.conversationCache, async () => {
			await db.messageCache.clear();
			await db.conversationCache.clear();
		});
	} catch {
		// Ignore cache wipe failures to avoid blocking lock flow.
	}
};

const MESSAGE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MESSAGE_CACHE_PRUNE_INTERVAL_MS = 5 * 60 * 1000;
let lastRetentionSweepAt = 0;

export const enforceMessagingCacheRetention = async (): Promise<void> => {
	const now = Date.now();
	if (now - lastRetentionSweepAt < MESSAGE_CACHE_PRUNE_INTERVAL_MS) {
		return;
	}
	lastRetentionSweepAt = now;

	const cutoff = now - MESSAGE_CACHE_TTL_MS;
	try {
		await db.transaction('rw', db.messageCache, db.conversationCache, async () => {
			const expiredMessageKeys = await db.messageCache
				.where('timestamp')
				.below(cutoff)
				.primaryKeys();
			if (expiredMessageKeys.length > 0) {
				await db.messageCache.bulkDelete(expiredMessageKeys);
			}

			const expiredConversationKeys = await db.conversationCache
				.where('updatedAt')
				.below(cutoff)
				.primaryKeys();
			if (expiredConversationKeys.length > 0) {
				await db.conversationCache.bulkDelete(expiredConversationKeys);
			}
		});
	} catch {
		// Ignore retention failures to keep messaging responsive.
	}
};
