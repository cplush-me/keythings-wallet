
import { z } from 'zod';

export const MessageIdSchema = z.string();
export type MessageId = z.infer<typeof MessageIdSchema>;

export const ConversationIdSchema = z.string();
export type ConversationId = z.infer<typeof ConversationIdSchema>;

export const MessageStatusSchema = z.enum(['pending', 'sent', 'delivered', 'read', 'failed']);
export type MessageStatus = z.infer<typeof MessageStatusSchema>;

export const MessageSchema = z.object({
	id: MessageIdSchema,
	conversationId: ConversationIdSchema,
	senderId: z.string(),
	recipientId: z.string(),
	content: z.string(),
	type: z.enum(['text', 'image', 'file', 'token', 'storage']),
	timestamp: z.number(),
	status: MessageStatusSchema.optional(),
	metadata: z.record(z.string(), z.unknown()).optional()
});
export type Message = z.infer<typeof MessageSchema>;

export const ConversationSchema = z.object({
	id: ConversationIdSchema,
	participants: z.array(z.string()),
	lastMessage: MessageSchema.optional(),
	unreadCount: z.number().default(0),
	createdAt: z.number(),
	updatedAt: z.number()
});
export type Conversation = z.infer<typeof ConversationSchema>;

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

