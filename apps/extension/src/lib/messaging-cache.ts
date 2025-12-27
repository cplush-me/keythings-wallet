import { z } from 'zod';
import type { ConversationCacheDB, MessageCacheDB } from './db';
import { db } from './db';

const NetworkSchema = z.enum(['test', 'main']);
const MessageStatusSchema = z.enum(['sending', 'sent', 'delivered', 'failed']);

export const MessageCacheSchema = z
	.object({
		txHash: z.string().min(1),
		network: NetworkSchema,
		participantAddress: z.string().min(1),
		senderAddress: z.string().min(1),
		content: z.string(),
		timestamp: z.number().nonnegative(),
		replyTo: z.string().min(1).optional(),
		reaction: z.string().min(1).nullable().optional(),
		isHidden: z.boolean().optional(),
		pinnedAt: z.number().nonnegative().nullable().optional(),
		isOwn: z.boolean(),
		status: MessageStatusSchema,
		isEncrypted: z.boolean().optional()
	})
	.strip();

export const ConversationCacheSchema = z
	.object({
		network: NetworkSchema,
		participantAddress: z.string().min(1),
		participantName: z.string().min(1).optional(),
		lastMessage: z.string(),
		lastTimestamp: z.number().nonnegative(),
		unreadCount: z.number().int().nonnegative(),
		updatedAt: z.number().nonnegative()
	})
	.strip();

const parseMessageCacheEntry = (value: unknown): MessageCacheDB | null => {
	const parsed = MessageCacheSchema.safeParse(value);
	return (parsed.success ? parsed.data : null);
};

const parseConversationCacheEntry = (value: unknown): ConversationCacheDB | null => {
	const parsed = ConversationCacheSchema.safeParse(value);
	return (parsed.success ? parsed.data : null);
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
