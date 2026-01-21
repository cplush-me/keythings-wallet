
import { Schema } from 'effect';

export const MessageIdSchema = Schema.String;
export type MessageId = Schema.Schema.Type<typeof MessageIdSchema>;

export const ConversationIdSchema = Schema.String;
export type ConversationId = Schema.Schema.Type<typeof ConversationIdSchema>;

export const MessageStatusSchema = Schema.Union(
	Schema.Literal('pending'),
	Schema.Literal('sent'),
	Schema.Literal('delivered'),
	Schema.Literal('read'),
	Schema.Literal('failed')
);
export type MessageStatus = Schema.Schema.Type<typeof MessageStatusSchema>;

export const MessageSchema = Schema.Struct({
	id: MessageIdSchema,
	conversationId: ConversationIdSchema,
	senderId: Schema.String,
	recipientId: Schema.String,
	content: Schema.String,
	type: Schema.Union(
		Schema.Literal('text'),
		Schema.Literal('image'),
		Schema.Literal('file'),
		Schema.Literal('token'),
		Schema.Literal('storage')
	),
	timestamp: Schema.Number,
	status: Schema.optional(MessageStatusSchema),
	metadata: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown }))
});
export type Message = Schema.Schema.Type<typeof MessageSchema>;

export const ConversationSchema = Schema.Struct({
	id: ConversationIdSchema,
	participants: Schema.Array(Schema.String),
	lastMessage: Schema.optional(MessageSchema),
	unreadCount: Schema.Number,
	createdAt: Schema.Number,
	updatedAt: Schema.Number
});
export type Conversation = Schema.Schema.Type<typeof ConversationSchema>;

export interface MessagingState {
	conversations: Conversation[];
	messages: { [key: ConversationId]: Message[] };
	pendingMessages: Message[];
	isLoading: boolean;
}

export const MESSAGING_INITIAL_STATE: MessagingState = {
	conversations: [],
	messages: {},
	pendingMessages: [],
	isLoading: false
};

