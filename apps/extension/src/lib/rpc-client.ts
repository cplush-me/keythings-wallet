import type { RpcRequest } from "../background/rpc-router";
import type { ConversationCacheDB, MessageCacheDB } from "./db";

const isRuntimeMessagingAvailable =
	typeof chrome !== "undefined" && typeof chrome.runtime?.sendMessage === "function";

interface RpcClientOptions {
	timeoutMs?: number;
}

class RpcClientError extends Error {
	constructor(message: string, public readonly code?: string) {
		super(message);
		this.name = "RpcClientError";
	}
}

const isObject = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === "object" && value !== null;

const hasStringProperty = (obj: { [key: string]: unknown }, prop: string): boolean => {
	const value = obj[prop];
	return (typeof value === "string");
};

const hasNumberProperty = (obj: { [key: string]: unknown }, prop: string): boolean => {
	const value = obj[prop];
	return (typeof value === "number");
};

const hasBooleanProperty = (obj: { [key: string]: unknown }, prop: string): boolean => {
	const value = obj[prop];
	return (typeof value === "boolean");
};

const hasArrayProperty = (obj: { [key: string]: unknown }, prop: string): boolean => {
	const value = obj[prop];
	return (Array.isArray(value));
};

const isValidConversationArray = (data: unknown): data is ConversationCacheDB[] => {
	if (!Array.isArray(data)) {
		return (false);
	}
	for (const item of data) {
		if (!isObject(item)) {
			return (false);
		}
		const conv = item;
		if (
			!hasStringProperty(conv, "network") ||
			!hasStringProperty(conv, "participantAddress") ||
			!hasStringProperty(conv, "lastMessage") ||
			!hasNumberProperty(conv, "lastTimestamp") ||
			!hasNumberProperty(conv, "unreadCount") ||
			!hasNumberProperty(conv, "updatedAt")
		) {
			return (false);
		}
	}
	return (true);
};

const isValidMessageArray = (data: unknown): data is MessageCacheDB[] => {
	if (!Array.isArray(data)) {
		return (false);
	}
	for (const item of data) {
		if (!isObject(item)) {
			return (false);
		}
		const msg = item;
		if (
			!hasStringProperty(msg, "txHash") ||
			!hasStringProperty(msg, "network") ||
			!hasStringProperty(msg, "participantAddress") ||
			!hasStringProperty(msg, "senderAddress") ||
			!hasStringProperty(msg, "content") ||
			!hasNumberProperty(msg, "timestamp") ||
			!hasBooleanProperty(msg, "isOwn") ||
			!hasStringProperty(msg, "status")
		) {
			return (false);
		}
	}
	return (true);
};

const getErrorFromResponse = (response: { [key: string]: unknown }): string | undefined => {
	const error = response.error;
	if (typeof error === "string") {
		return (error);
	}
	return (undefined);
};

const sendRpcRequest = async <T>(
	request: RpcRequest,
	options?: RpcClientOptions
): Promise<T> => {
	if (!isRuntimeMessagingAvailable) {
		throw (new RpcClientError("Chrome runtime messaging is not available", "UNAVAILABLE"));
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
				reject(new RpcClientError("Unknown error", "UNKNOWN"));
			}
		};

		if (typeof timeoutMs === "number" && timeoutMs > 0) {
			timeoutId = setTimeout(() => {
				rejectWithError(new Error("Request timed out"));
			}, timeoutMs);
		}

		try {
			chrome.runtime.sendMessage({ type: "__EFFECT_RPC__", request }, (response) => {
				const runtime = typeof chrome !== "undefined" ? chrome.runtime : undefined;
				if (!runtime) {
					rejectWithError(new RpcClientError("Chrome runtime unavailable", "UNAVAILABLE"));
					return;
				}

				const lastError = runtime.lastError;
				if (lastError) {
					rejectWithError(new Error(lastError.message));
					return;
				}

				if (response === null || response === undefined) {
					rejectWithError(new RpcClientError("No response received", "NO_RESPONSE"));
					return;
				}

				if (!isObject(response)) {
					rejectWithError(new RpcClientError("Invalid response format", "INVALID_RESPONSE"));
					return;
				}

				const okValue = response.ok;
				if (typeof okValue !== "boolean") {
					rejectWithError(new RpcClientError("Invalid response format: missing ok", "INVALID_RESPONSE"));
					return;
				}

				if (!okValue) {
					const errorMessage = getErrorFromResponse(response) ?? "Request failed";
					rejectWithError(new RpcClientError(errorMessage, errorMessage));
					return;
				}

				cleanup();
				// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
				resolve(response as unknown as T);
			});
		} catch (error) {
			rejectWithError(error);
		}
	}));
};

export const messagingClient = {
	GetConversations: (options?: RpcClientOptions): Promise<{ ok: true; conversations: ConversationCacheDB[] }> =>
		sendRpcRequest({ tag: "GetConversations" }, options).then((resp) => {
			if (!isObject(resp)) {
				throw (new RpcClientError("Invalid response format", "INVALID_RESPONSE"));
			}
			if (!hasArrayProperty(resp, "conversations") || !isValidConversationArray(resp.conversations)) {
				throw (new RpcClientError("Invalid conversations format", "INVALID_RESPONSE"));
			}
			return ({ ok: true as const, conversations: resp.conversations });
		}),

	GetMessages: (payload: { participantAddress: string }, options?: RpcClientOptions): Promise<{ ok: true; messages: MessageCacheDB[] }> =>
		sendRpcRequest({ tag: "GetMessages", payload }, options).then((resp) => {
			if (!isObject(resp)) {
				throw (new RpcClientError("Invalid response format", "INVALID_RESPONSE"));
			}
			if (!hasArrayProperty(resp, "messages") || !isValidMessageArray(resp.messages)) {
				throw (new RpcClientError("Invalid messages format", "INVALID_RESPONSE"));
			}
			return ({ ok: true as const, messages: resp.messages });
		}),

	MarkRead: (payload: { participantAddress: string }, options?: RpcClientOptions): Promise<{ ok: true }> =>
		sendRpcRequest({ tag: "MarkRead", payload }, options).then((resp) => {
			if (!isObject(resp)) {
				throw (new RpcClientError("Invalid response format", "INVALID_RESPONSE"));
			}
			return ({ ok: true as const });
		}),

	ToggleHidden: (payload: { txHash: string }, options?: RpcClientOptions): Promise<{ ok: true }> =>
		sendRpcRequest({ tag: "ToggleHidden", payload }, options).then((resp) => {
			if (!isObject(resp)) {
				throw (new RpcClientError("Invalid response format", "INVALID_RESPONSE"));
			}
			return ({ ok: true as const });
		}),

	SetReaction: (payload: { txHash: string; reaction: string | null }, options?: RpcClientOptions): Promise<{ ok: true }> =>
		sendRpcRequest({ tag: "SetReaction", payload }, options).then((resp) => {
			if (!isObject(resp)) {
				throw (new RpcClientError("Invalid response format", "INVALID_RESPONSE"));
			}
			return ({ ok: true as const });
		}),

	TogglePin: (payload: { txHash: string }, options?: RpcClientOptions): Promise<{ ok: true }> =>
		sendRpcRequest({ tag: "TogglePin", payload }, options).then((resp) => {
			if (!isObject(resp)) {
				throw (new RpcClientError("Invalid response format", "INVALID_RESPONSE"));
			}
			return ({ ok: true as const });
		}),

	DeleteMessage: (payload: { txHash: string }, options?: RpcClientOptions): Promise<{ ok: true }> =>
		sendRpcRequest({ tag: "DeleteMessage", payload }, options).then((resp) => {
			if (!isObject(resp)) {
				throw (new RpcClientError("Invalid response format", "INVALID_RESPONSE"));
			}
			return ({ ok: true as const });
		}),

	StoreOutgoing: (payload: {
		txHash: string;
		participantAddress: string;
		content: string;
		timestamp: number;
		replyTo?: string;
		status?: "sending" | "sent" | "delivered" | "failed";
		isEncrypted?: boolean;
	}, options?: RpcClientOptions): Promise<{ ok: true }> =>
		sendRpcRequest({ tag: "StoreOutgoing", payload }, options).then((resp) => {
			if (!isObject(resp)) {
				throw (new RpcClientError("Invalid response format", "INVALID_RESPONSE"));
			}
			return ({ ok: true as const });
		}),

	MessageSync: (options?: RpcClientOptions): Promise<{ ok: true }> =>
		sendRpcRequest({ tag: "MessageSync" }, options).then((resp) => {
			if (!isObject(resp)) {
				throw (new RpcClientError("Invalid response format", "INVALID_RESPONSE"));
			}
			return ({ ok: true as const });
		}),

	NetworkFeeUpdated: (payload: { network: "test" | "main" }): void => {
		if (!isRuntimeMessagingAvailable) {
			return;
		}
		try {
			void chrome.runtime.sendMessage({ type: "__EFFECT_RPC__", request: { tag: "NetworkFeeUpdated", payload }});
		} catch {
			// Ignore errors for fire-and-forget notifications
		}
	},

	NetworkFeeInvalidated: (payload: { network: "test" | "main" }): void => {
		if (!isRuntimeMessagingAvailable) {
			return;
		}
		try {
			void chrome.runtime.sendMessage({ type: "__EFFECT_RPC__", request: { tag: "NetworkFeeInvalidated", payload }});
		} catch {
			// Ignore errors for fire-and-forget notifications
		}
	}
};

export type { RpcClientOptions, RpcClientError };
