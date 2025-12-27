import { z } from 'zod';
import { KeetaAddressSchema } from './input-validation';
import { MessageCacheSchema, ConversationCacheSchema } from './messaging-cache';
import { ENCRYPTED_MEMO_MAX_PLAINTEXT } from './p2p-memo';

export const HIDDEN_MESSAGE_MARKER = '__hidden__';

export const RuntimeConversationListSchema = z.object({
	type: z.literal('CONVERSATION_LIST')
});

export const RuntimeMessageListSchema = z.object({
	type: z.literal('MESSAGE_LIST'),
	participantAddress: KeetaAddressSchema
});

export const RuntimeMessageMarkReadSchema = z.object({
	type: z.literal('MESSAGE_MARK_READ'),
	participantAddress: KeetaAddressSchema
});

export const RuntimeMessageToggleHiddenSchema = z.object({
	type: z.literal('MESSAGE_TOGGLE_HIDDEN'),
	txHash: z.string().min(1)
});

export const RuntimeMessageSetReactionSchema = z.object({
	type: z.literal('MESSAGE_SET_REACTION'),
	txHash: z.string().min(1),
	reaction: z.string().min(1).max(16).nullable()
});

export const RuntimeMessageTogglePinSchema = z.object({
	type: z.literal('MESSAGE_TOGGLE_PIN'),
	txHash: z.string().min(1)
});

export const RuntimeMessageDeleteSchema = z.object({
	type: z.literal('MESSAGE_DELETE'),
	txHash: z.string().min(1)
});

const OutgoingStatusSchema = z.enum(['sending', 'sent', 'failed']);

export const RuntimeMessageStoreOutgoingSchema = z.object({
	type: z.literal('MESSAGE_STORE_OUTGOING'),
	txHash: z.string().min(1),
	participantAddress: KeetaAddressSchema,
	content: z.string().min(1).max(ENCRYPTED_MEMO_MAX_PLAINTEXT),
	timestamp: z.number().int().nonnegative(),
	replyTo: z.string().min(1).optional(),
	status: OutgoingStatusSchema.optional(),
	isEncrypted: z.boolean().optional()
});

const ErrorResponseSchema = z.object({
	ok: z.literal(false),
	error: z.string().optional()
}).strip();

export const ConversationListResponseSchema = z.union([
	z.object({
		ok: z.literal(true),
		conversations: z.array(ConversationCacheSchema)
	}).strip(),
	ErrorResponseSchema
]);

export const MessageListResponseSchema = z.union([
	z.object({
		ok: z.literal(true),
		messages: z.array(MessageCacheSchema)
	}).strip(),
	ErrorResponseSchema
]);

export const MutationResponseSchema = z.union([
	z.object({
		ok: z.literal(true)
	}).strip(),
	ErrorResponseSchema
]);
