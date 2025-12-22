import { z } from 'zod';
import type { ConversationCacheDB, MessageCacheDB } from './db';
import { db } from './db';

const NetworkSchema = z.enum(['test', 'main']);
const MessageStatusSchema = z.enum(['sending', 'sent', 'delivered']);
const IntegrityStatusSchema = z.enum(['verified', 'failed']);

const MessageCacheSchema = z
	.object({
		txHash: z.string().min(1),
		network: NetworkSchema,
		participantAddress: z.string().min(1),
		senderAddress: z.string().min(1),
		ciphertext: z.string().min(1).optional(),
		signature: z.string().min(1).optional(),
		content: z.string(),
		timestamp: z.number().nonnegative(),
		replyTo: z.string().min(1).optional(),
		reaction: z.string().min(1).nullable().optional(),
		isHidden: z.boolean().optional(),
		pinnedAt: z.number().nonnegative().nullable().optional(),
		integrityStatus: IntegrityStatusSchema.optional(),
		isOwn: z.boolean(),
		status: MessageStatusSchema
	})
	.strip();

const ConversationCacheSchema = z
	.object({
		network: NetworkSchema,
		participantAddress: z.string().min(1),
		participantName: z.string().min(1).optional(),
		lastMessage: z.string(),
		lastTimestamp: z.number().nonnegative(),
		lastIntegrityStatus: IntegrityStatusSchema.optional(),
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
