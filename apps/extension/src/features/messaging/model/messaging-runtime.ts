import { Schema } from 'effect';
import { KeetaAddressSchema } from '~/lib/input-validation';
import { MessageCacheSchema, ConversationCacheSchema } from './messaging-cache';
import { ENCRYPTED_MEMO_MAX_PLAINTEXT } from '~/lib/p2p-memo';

export const HIDDEN_MESSAGE_MARKER = '__hidden__';

/**
 * The memo budget is in UTF-8 bytes, so a character cap would let a short
 * multi-byte message through: 600 emoji is 2400 bytes, four times the limit.
 */
const MemoSizedContentSchema = Schema.String.pipe(
	Schema.minLength(1),
	Schema.filter(
		(value: string) => new TextEncoder().encode(value).length <= ENCRYPTED_MEMO_MAX_PLAINTEXT,
		{ message: () => `Message must be at most ${ENCRYPTED_MEMO_MAX_PLAINTEXT} UTF-8 bytes` }
	)
);

export const RuntimeConversationListSchema = Schema.Struct({
	type: Schema.Literal('CONVERSATION_LIST')
});

export const RuntimeMessagesUnreadCountSchema = Schema.Struct({
	type: Schema.Literal('MESSAGES_UNREAD_COUNT')
});

export const MessagesUnreadCountResponseSchema = Schema.Union(
	Schema.Struct({ ok: Schema.Literal(true), count: Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(0)) }),
	Schema.Struct({ ok: Schema.Literal(false), error: Schema.String })
);

export const RuntimeMessageListSchema = Schema.Struct({
	type: Schema.Literal('MESSAGE_LIST'),
	participantAddress: KeetaAddressSchema
});

export const RuntimeMessageMarkReadSchema = Schema.Struct({
	type: Schema.Literal('MESSAGE_MARK_READ'),
	participantAddress: KeetaAddressSchema
});

export const RuntimeMessageToggleHiddenSchema = Schema.Struct({
	type: Schema.Literal('MESSAGE_TOGGLE_HIDDEN'),
	txHash: Schema.String.pipe(Schema.minLength(1))
});

export const RuntimeMessageTogglePinSchema = Schema.Struct({
	type: Schema.Literal('MESSAGE_TOGGLE_PIN'),
	txHash: Schema.String.pipe(Schema.minLength(1))
});

export const RuntimeMessageDeleteSchema = Schema.Struct({
	type: Schema.Literal('MESSAGE_DELETE'),
	txHash: Schema.String.pipe(Schema.minLength(1))
});

const OutgoingStatusSchema = Schema.Union(Schema.Literal('sending'), Schema.Literal('sent'), Schema.Literal('failed'));

export const RuntimeMessageStoreOutgoingSchema = Schema.Struct({
	type: Schema.Literal('MESSAGE_STORE_OUTGOING'),
	txHash: Schema.String.pipe(Schema.minLength(1)),
	participantAddress: KeetaAddressSchema,
	content: MemoSizedContentSchema,
	timestamp: Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(0)),
	status: Schema.optional(OutgoingStatusSchema),
	isEncrypted: Schema.optional(Schema.Boolean)
});

const ErrorResponseSchema = Schema.Struct({
	ok: Schema.Literal(false),
	error: Schema.optional(Schema.String)
});

export const ConversationListResponseSchema = Schema.Union(
	Schema.Struct({
		ok: Schema.Literal(true),
		conversations: Schema.Array(ConversationCacheSchema)
	}),
	ErrorResponseSchema
);

export const MessageListResponseSchema = Schema.Union(
	Schema.Struct({
		ok: Schema.Literal(true),
		messages: Schema.Array(MessageCacheSchema)
	}),
	ErrorResponseSchema
);

export const MutationResponseSchema = Schema.Union(
	Schema.Struct({
		ok: Schema.Literal(true)
	}),
	ErrorResponseSchema
);
