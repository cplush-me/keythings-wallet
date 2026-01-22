import { Schema, Effect } from 'effect';
import type { RpcRequest } from '../background/rpc-router';

const isRuntimeMessagingAvailable =
	typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function';

interface RpcClientOptions {
	timeoutMs?: number;
}

class RpcClientError extends Error {
	constructor(message: string, public readonly code?: string) {
		super(message);
		this.name = 'RpcClientError';
	}
}

// ============================================================================
// Effect Schema Definitions for Response Validation
// ============================================================================

const MessageCacheDBSchema = Schema.Struct({
	txHash: Schema.String,
	network: Schema.Union(Schema.Literal('test'), Schema.Literal('main')),
	participantAddress: Schema.String,
	senderAddress: Schema.String,
	content: Schema.String,
	timestamp: Schema.Number,
	replyTo: Schema.optional(Schema.String),
	reaction: Schema.optional(Schema.NullOr(Schema.String)),
	isHidden: Schema.optional(Schema.Boolean),
	pinnedAt: Schema.optional(Schema.NullOr(Schema.Number)),
	isOwn: Schema.Boolean,
	status: Schema.Union(
		Schema.Literal('sending'),
		Schema.Literal('sent'),
		Schema.Literal('delivered'),
		Schema.Literal('failed')
	),
	isEncrypted: Schema.optional(Schema.Boolean)
});

const ConversationCacheDBSchema = Schema.Struct({
	network: Schema.Union(Schema.Literal('test'), Schema.Literal('main')),
	participantAddress: Schema.String,
	participantName: Schema.optional(Schema.String),
	lastMessage: Schema.String,
	lastTimestamp: Schema.Number,
	unreadCount: Schema.Number,
	updatedAt: Schema.Number
});

const MessageArraySchema = Schema.Array(MessageCacheDBSchema);
const ConversationArraySchema = Schema.Array(ConversationCacheDBSchema);

const ConversationsResponseSchema = Schema.Struct({
	ok: Schema.Literal(true),
	conversations: ConversationArraySchema
});

const MessagesResponseSchema = Schema.Struct({
	ok: Schema.Literal(true),
	messages: MessageArraySchema
});

const OkResponseSchema = Schema.Struct({
	ok: Schema.Literal(true)
});

const SessionStateResponseSchema = Schema.Struct({
	ok: Schema.Literal(true),
	hasMnemonic: Schema.Boolean,
	hasUnlockedSeed: Schema.Boolean,
	isLocked: Schema.Boolean,
	network: Schema.Union(Schema.Literal('test'), Schema.Literal('main'))
});

const SecretsResponseSchema = Schema.Struct({
	ok: Schema.Literal(true),
	mnemonic: Schema.NullOr(Schema.String),
	unlockedSeed: Schema.NullOr(Schema.String)
});

type ConversationsResponse = Schema.Schema.Type<typeof ConversationsResponseSchema>;
type MessagesResponse = Schema.Schema.Type<typeof MessagesResponseSchema>;
type OkResponse = Schema.Schema.Type<typeof OkResponseSchema>;
type SessionStateResponse = Schema.Schema.Type<typeof SessionStateResponseSchema>;
type SecretsResponse = Schema.Schema.Type<typeof SecretsResponseSchema>;

const getErrorFromResponse = (response: { error?: unknown }): string | undefined => {
	const error = response.error;
	if (typeof error === 'string') {
		return (error);
	}
	return (undefined);
};

interface RpcResponseObject {
	ok?: unknown;
	error?: unknown;
}

const isRpcResponseObject = (value: unknown): value is RpcResponseObject =>
	typeof value === 'object' && value !== null && 'ok' in value;

const sendRpcRequest = async <T>(
	request: RpcRequest,
	options?: RpcClientOptions
): Promise<T> => {
	if (!isRuntimeMessagingAvailable) {
		throw (new RpcClientError('Chrome runtime messaging is not available', 'UNAVAILABLE'));
	}

	const { timeoutMs } = options ?? {};

	return (await new Promise((resolve, reject) => {
		let timeoutId: ReturnType<typeof setTimeout> | null = null;

		const cleanup = (): void => {
			if (timeoutId !== null) {
				clearTimeout(timeoutId);
				timeoutId = null;
			}
		};

		const rejectWithError = (error: unknown): void => {
			cleanup();
			if (error instanceof Error) {
				reject(new RpcClientError(error.message));
			} else {
				reject(new RpcClientError('Unknown error', 'UNKNOWN'));
			}
		};

		if (typeof timeoutMs === 'number' && timeoutMs > 0) {
			timeoutId = setTimeout(() => {
				rejectWithError(new Error('Request timed out'));
			}, timeoutMs);
		}

		try {
			chrome.runtime.sendMessage({ type: '__EFFECT_RPC__', request }, (response) => {
				const runtime = typeof chrome !== 'undefined' ? chrome.runtime : undefined;
				if (!runtime) {
					rejectWithError(new RpcClientError('Chrome runtime unavailable', 'UNAVAILABLE'));
					return;
				}

				const lastError = runtime.lastError;
				if (lastError) {
					rejectWithError(new Error(lastError.message));
					return;
				}

				if (response === null || response === undefined) {
					rejectWithError(new RpcClientError('No response received', 'NO_RESPONSE'));
					return;
				}

				if (!isRpcResponseObject(response)) {
					rejectWithError(new RpcClientError('Invalid response format', 'INVALID_RESPONSE'));
					return;
				}

				const okValue = response.ok;
				if (typeof okValue !== 'boolean') {
					rejectWithError(new RpcClientError('Invalid response format: missing ok', 'INVALID_RESPONSE'));
					return;
				}

				if (!okValue) {
					const errorMessage = getErrorFromResponse(response) ?? 'Request failed';
					rejectWithError(new RpcClientError(errorMessage, errorMessage));
					return;
				}

				cleanup();
				// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
				resolve(response as T);
			});
		} catch (error) {
			rejectWithError(error);
		}
	}));
};

// ============================================================================
// Validated RPC Client using Effect Schema
// ============================================================================

export const messagingClient = {
	GetConversations: async (options?: RpcClientOptions): Promise<ConversationsResponse> => {
		const response = await sendRpcRequest<ConversationsResponse>({ tag: 'GetConversations' }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(ConversationsResponseSchema)(response)));
	},

	GetMessages: async (payload: { participantAddress: string }, options?: RpcClientOptions): Promise<MessagesResponse> => {
		const response = await sendRpcRequest<MessagesResponse>({ tag: 'GetMessages', payload }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(MessagesResponseSchema)(response)));
	},

	MarkRead: async (payload: { participantAddress: string }, options?: RpcClientOptions): Promise<OkResponse> => {
		const response = await sendRpcRequest<OkResponse>({ tag: 'MarkRead', payload }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(OkResponseSchema)(response)));
	},

	ToggleHidden: async (payload: { txHash: string }, options?: RpcClientOptions): Promise<OkResponse> => {
		const response = await sendRpcRequest<OkResponse>({ tag: 'ToggleHidden', payload }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(OkResponseSchema)(response)));
	},

	SetReaction: async (payload: { txHash: string; reaction: string | null }, options?: RpcClientOptions): Promise<OkResponse> => {
		const response = await sendRpcRequest<OkResponse>({ tag: 'SetReaction', payload }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(OkResponseSchema)(response)));
	},

	TogglePin: async (payload: { txHash: string }, options?: RpcClientOptions): Promise<OkResponse> => {
		const response = await sendRpcRequest<OkResponse>({ tag: 'TogglePin', payload }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(OkResponseSchema)(response)));
	},

	DeleteMessage: async (payload: { txHash: string }, options?: RpcClientOptions): Promise<OkResponse> => {
		const response = await sendRpcRequest<OkResponse>({ tag: 'DeleteMessage', payload }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(OkResponseSchema)(response)));
	},

	StoreOutgoing: async (payload: {
		txHash: string;
		participantAddress: string;
		content: string;
		timestamp: number;
		replyTo?: string;
		status?: 'sending' | 'sent' | 'delivered' | 'failed';
		isEncrypted?: boolean;
	}, options?: RpcClientOptions): Promise<OkResponse> => {
		const response = await sendRpcRequest<OkResponse>({ tag: 'StoreOutgoing', payload }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(OkResponseSchema)(response)));
	},

	MessageSync: async (options?: RpcClientOptions): Promise<OkResponse> => {
		const response = await sendRpcRequest<OkResponse>({ tag: 'MessageSync' }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(OkResponseSchema)(response)));
	},

	NetworkFeeUpdated: (payload: { network: 'test' | 'main' }): void => {
		if (!isRuntimeMessagingAvailable) {
			return;
		}
		try {
			void chrome.runtime.sendMessage({ type: '__EFFECT_RPC__', request: { tag: 'NetworkFeeUpdated', payload }});
		} catch {
			// Ignore errors for fire-and-forget notifications
		}
	},

	NetworkFeeInvalidated: (payload: { network: 'test' | 'main' }): void => {
		if (!isRuntimeMessagingAvailable) {
			return;
		}
		try {
			void chrome.runtime.sendMessage({ type: '__EFFECT_RPC__', request: { tag: 'NetworkFeeInvalidated', payload }});
		} catch {
			// Ignore errors for fire-and-forget notifications
		}
	},

	GetState: async (options?: RpcClientOptions): Promise<SessionStateResponse> => {
		const response = await sendRpcRequest<SessionStateResponse>({ tag: 'GetState' }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(SessionStateResponseSchema)(response)));
	},

	GetSecrets: async (options?: RpcClientOptions): Promise<SecretsResponse> => {
		const response = await sendRpcRequest<SecretsResponse>({ tag: 'GetSecrets' }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(SecretsResponseSchema)(response)));
	},

	SwitchNetwork: async (payload: { network: 'test' | 'main' }, options?: RpcClientOptions): Promise<OkResponse> => {
		const response = await sendRpcRequest<OkResponse>({ tag: 'SwitchNetwork', payload }, options);
		return (await Effect.runPromise(Schema.decodeUnknown(OkResponseSchema)(response)));
	}
};

// ============================================================================
// Schema Exports for Reuse
// ============================================================================

export {
	MessageCacheDBSchema,
	ConversationCacheDBSchema,
	MessageArraySchema,
	ConversationArraySchema,
	ConversationsResponseSchema,
	MessagesResponseSchema,
	OkResponseSchema,
	SessionStateResponseSchema,
	SecretsResponseSchema
};

export type {
	ConversationsResponse,
	MessagesResponse,
	OkResponse,
	SessionStateResponse,
	SecretsResponse,
	RpcClientOptions,
	RpcClientError
};
