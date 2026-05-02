import { Effect, Data, Duration, Schedule, Layer } from "effect";
import {
	WalletLockedError,
	CacheError,
	InvalidAddressError,
	NotAllowedError,
	NotFoundError,
	InvalidSenderError,
	EncryptionFailedError,
	RateLimitError
} from "../lib/rpc-schema";
import * as Controller from "./messaging-controller";
import { getSessionStateEffect, exportSessionSecretsForSenderEffect, sessionControllerLayer } from "./session-controller-effect";
import { runBackgroundMessageSync } from "./background-sync";
import { invalidateCachedNetworkFee } from "../lib/network-fee-cache";
import type { ConversationCacheDB, MessageCacheDB } from "../lib/db";
import { messagingCacheLayer } from "../lib/messaging-cache-effect";
import { switchNetworkEffect, NetworkHandlerError } from "./handlers/keeta-provider/state-modifiers-network";

// ============================================================================
// Phase 2: New RPC Response Types
// ============================================================================

interface SessionStateResponse {
	hasMnemonic: boolean;
	hasUnlockedSeed: boolean;
	isLocked: boolean;
	network: 'test' | 'main';
}

interface SecretsResponse {
	mnemonic: string | null;
	unlockedSeed: string | null;
}

const BACKGROUND_OPERATION_TIMEOUT_MS = 30_000;

class UnauthorizedSenderError extends Data.TaggedError("UnauthorizedSenderError") { }

const isTrustedRuntimeSender = (sender?: chrome.runtime.MessageSender): boolean => {
	if (!sender) {
		return (false);
	}

	if (sender.id !== chrome.runtime.id) {
		return (false);
	}

	const extensionOrigin = chrome.runtime.getURL("").replace(/\/$/, "");

	if (extensionOrigin) {
		if (typeof sender.origin === "string" && sender.origin === extensionOrigin) {
			return (true);
		}
		if (typeof sender.url === "string" && sender.url.startsWith(extensionOrigin)) {
			return (true);
		}
	}

	if (sender.tab && typeof sender.tab.id === "number") {
		if (sender.frameId !== undefined && sender.frameId !== 0) {
			return (false);
		}

		if (typeof sender.origin !== "string" || typeof sender.tab.url !== "string") {
			return (true);
		}

		return (true);
	}

	return (false);
};

const baseLayer = Layer.merge(sessionControllerLayer, messagingCacheLayer);

const retrySchedule = Schedule.exponential(1000).pipe(
	Schedule.modifyDelay((_out, duration) =>
		Duration.millis(Math.min(Duration.toMillis(duration), 5000))
	),
	Schedule.intersect(Schedule.recurs(2))
);

const networkRetrySchedule = Schedule.exponential(500).pipe(
	Schedule.modifyDelay((_out, duration) =>
		Duration.millis(Math.min(Duration.toMillis(duration), 5000))
	),
	Schedule.intersect(Schedule.recurs(3))
);

type RpcRequest =
	| { tag: "GetConversations"; payload?: undefined }
	| { tag: "GetMessages"; payload: { participantAddress: string }}
	| { tag: "MarkRead"; payload: { participantAddress: string }}
	| { tag: "ToggleHidden"; payload: { txHash: string }}
	| { tag: "SetReaction"; payload: { txHash: string; reaction: string | null }}
	| { tag: "TogglePin"; payload: { txHash: string }}
	| { tag: "DeleteMessage"; payload: { txHash: string }}
	| {
		tag: "StoreOutgoing"; payload: {
			txHash: string;
			participantAddress: string;
			content: string;
			timestamp: number;
			replyTo?: string;
			status?: "sending" | "sent" | "delivered" | "failed";
			isEncrypted?: boolean;
		}
	}
	| { tag: "MessageSync"; payload?: undefined }
	| { tag: "NetworkFeeUpdated"; payload: { network: "test" | "main" }}
	| { tag: "NetworkFeeInvalidated"; payload: { network: "test" | "main" }}
	// Phase 2: New RPC Operations
	| { tag: "GetState"; payload?: undefined }
	| { tag: "GetSecrets"; payload?: undefined }
	| { tag: "SwitchNetwork"; payload: { network: "test" | "main" }};

type RpcResponse = undefined | ConversationCacheDB[] | MessageCacheDB[] | SessionStateResponse | SecretsResponse;

type RpcError =
	| WalletLockedError
	| InvalidAddressError
	| CacheError
	| NotAllowedError
	| NotFoundError
	| InvalidSenderError
	| EncryptionFailedError
	| RateLimitError
	| UnauthorizedSenderError;

const mapToCacheError = (error: unknown): CacheError => {
	if (error instanceof CacheError) {
		return (error);
	}
	return (new CacheError(String(error)));
};

const handleGetConversations = (sender: chrome.runtime.MessageSender): Effect.Effect<RpcResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		const result = yield* Controller.getConversationsEffect;
		return (result);
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(BACKGROUND_OPERATION_TIMEOUT_MS)),
		Effect.mapError((error: unknown) => {
			if (error instanceof WalletLockedError || error instanceof CacheError) {
				return (error);
			}
			return (mapToCacheError(error));
		})
	);

const handleGetMessages = (payload: { participantAddress: string }, sender: chrome.runtime.MessageSender): Effect.Effect<RpcResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		const result = yield* Controller.getMessagesEffect(payload.participantAddress);
		return (result);
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(BACKGROUND_OPERATION_TIMEOUT_MS)),
		Effect.mapError((error: unknown) => {
			if (error instanceof WalletLockedError || error instanceof InvalidAddressError || error instanceof CacheError) {
				return (error);
			}
			return (mapToCacheError(error));
		})
	);

const handleMarkRead = (payload: { participantAddress: string }, sender: chrome.runtime.MessageSender): Effect.Effect<RpcResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		yield* Controller.markReadEffect(payload.participantAddress);
		return (undefined);
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(BACKGROUND_OPERATION_TIMEOUT_MS)),
		Effect.mapError((error: unknown) => {
			if (error instanceof WalletLockedError || error instanceof InvalidAddressError || error instanceof CacheError) {
				return (error);
			}
			return (mapToCacheError(error));
		})
	);

const handleToggleHidden = (payload: { txHash: string }, sender: chrome.runtime.MessageSender): Effect.Effect<RpcResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		yield* Controller.toggleHiddenEffect(payload.txHash);
		return (undefined);
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(BACKGROUND_OPERATION_TIMEOUT_MS)),
		Effect.mapError((error) => {
			if (
				error instanceof NotAllowedError ||
				error instanceof CacheError
			) {
				return (error);
			}
			return (mapToCacheError(error));
		})
	);

const handleSetReaction = (payload: { txHash: string; reaction: string | null }, sender: chrome.runtime.MessageSender): Effect.Effect<RpcResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		yield* Controller.setReactionEffect(payload.txHash, payload.reaction ?? null);
		return (undefined);
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(BACKGROUND_OPERATION_TIMEOUT_MS)),
		Effect.mapError((error) => {
			if (
				error instanceof NotAllowedError ||
				error instanceof CacheError
			) {
				return (error);
			}
			return (mapToCacheError(error));
		})
	);

const handleTogglePin = (payload: { txHash: string }, sender: chrome.runtime.MessageSender): Effect.Effect<RpcResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		yield* Controller.togglePinEffect(payload.txHash);
		return (undefined);
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(BACKGROUND_OPERATION_TIMEOUT_MS)),
		Effect.mapError((error) => {
			if (
				error instanceof NotFoundError ||
				error instanceof CacheError
			) {
				return (error);
			}
			return (mapToCacheError(error));
		})
	);

const handleDeleteMessage = (payload: { txHash: string }, sender: chrome.runtime.MessageSender): Effect.Effect<RpcResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		yield* Controller.deleteMessageEffect(payload.txHash);
		return (undefined);
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(BACKGROUND_OPERATION_TIMEOUT_MS)),
		Effect.mapError((error) => {
			if (
				error instanceof NotAllowedError ||
				error instanceof EncryptionFailedError ||
				error instanceof CacheError
			) {
				return (error);
			}
			return (mapToCacheError(error));
		})
	);

const handleStoreOutgoing = (payload: {
	txHash: string;
	participantAddress: string;
	content: string;
	timestamp: number;
	replyTo?: string;
	status?: "sending" | "sent" | "delivered" | "failed";
	isEncrypted?: boolean;
}, sender: chrome.runtime.MessageSender): Effect.Effect<RpcResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		yield* Controller.storeOutgoingEffect(payload);
		return (undefined);
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(BACKGROUND_OPERATION_TIMEOUT_MS)),
		Effect.mapError((error) => {
			if (
				error instanceof WalletLockedError ||
				error instanceof InvalidAddressError ||
				error instanceof InvalidSenderError ||
				error instanceof EncryptionFailedError ||
				error instanceof CacheError
			) {
				return (error);
			}
			return (mapToCacheError(error));
		})
	);

const handleMessageSync = (sender: chrome.runtime.MessageSender): Effect.Effect<RpcResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		const state = yield* getSessionStateEffect();
		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new WalletLockedError()));
		}
		yield* Effect.tryPromise({
			try: () => runBackgroundMessageSync(),
			catch: (cause) => cause
		}).pipe(
			Effect.retry(retrySchedule),
			Effect.catchAll(() => Effect.succeed(undefined))
		);
		return (undefined);
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(120_000)),
		Effect.mapError((error) => {
			if (
				error instanceof WalletLockedError ||
				error instanceof RateLimitError
			) {
				return (error);
			}
			return (mapToCacheError(error));
		})
	);

const handleNetworkFeeUpdated = (payload: { network: "test" | "main" }): Effect.Effect<RpcResponse, RpcError> =>
	Effect.tryPromise({
		try: () => invalidateCachedNetworkFee(payload.network),
		catch: (cause) => new CacheError(String(cause))
	}).pipe(
		Effect.retry(networkRetrySchedule),
		Effect.timeout(Duration.millis(10_000)),
		Effect.mapError((error) => mapToCacheError(error)),
		Effect.as(undefined)
	);

const handleNetworkFeeInvalidated = (payload: { network: "test" | "main" }): Effect.Effect<RpcResponse, RpcError> =>
	Effect.tryPromise({
		try: () => invalidateCachedNetworkFee(payload.network),
		catch: (cause) => new CacheError(String(cause))
	}).pipe(
		Effect.retry(networkRetrySchedule),
		Effect.timeout(Duration.millis(10_000)),
		Effect.mapError((error) => mapToCacheError(error)),
		Effect.as(undefined)
	);

// ============================================================================
// Phase 2: New RPC Operation Handlers
// ============================================================================

interface SessionStateResponse {
	hasMnemonic: boolean;
	hasUnlockedSeed: boolean;
	isLocked: boolean;
	network: 'test' | 'main';
}

interface SecretsResponse {
	mnemonic: string | null;
	unlockedSeed: string | null;
}

const handleGetState = (sender: chrome.runtime.MessageSender): Effect.Effect<SessionStateResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		const state = yield* getSessionStateEffect();
		return ({
			hasMnemonic: state.hasMnemonic,
			hasUnlockedSeed: state.hasUnlockedSeed,
			isLocked: state.session?.isLocked ?? true,
			network: state.session?.network ?? 'test'
		});
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(BACKGROUND_OPERATION_TIMEOUT_MS)),
		Effect.mapError((error: unknown) => {
			if (error instanceof WalletLockedError || error instanceof CacheError) {
				return (error);
			}
			return (mapToCacheError(error));
		})
	);

const handleGetSecrets = (sender: chrome.runtime.MessageSender): Effect.Effect<SecretsResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		const secrets = yield* exportSessionSecretsForSenderEffect(sender);
		if (!secrets) {
			return ({
				mnemonic: null,
				unlockedSeed: null
			});
		}
		return ({
			mnemonic: secrets.secrets.mnemonic,
			unlockedSeed: secrets.secrets.unlockedSeed ? JSON.stringify(secrets.secrets.unlockedSeed) : null
		});
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(BACKGROUND_OPERATION_TIMEOUT_MS)),
		Effect.mapError((error: unknown) => {
			if (error instanceof WalletLockedError || error instanceof CacheError) {
				return (error);
			}
			return (mapToCacheError(error));
		})
	);

const handleSwitchNetwork = (payload: { network: 'test' | 'main' }, sender: chrome.runtime.MessageSender): Effect.Effect<RpcResponse, RpcError> =>
	Effect.gen(function* () {
		if (!isTrustedRuntimeSender(sender)) {
			return (yield* Effect.fail(new UnauthorizedSenderError()));
		}
		yield* switchNetworkEffect(payload);
		return (undefined);
	}).pipe(
		Effect.provide(baseLayer),
		Effect.timeout(Duration.millis(BACKGROUND_OPERATION_TIMEOUT_MS)),
		Effect.mapError((error: unknown) => {
			if (error instanceof WalletLockedError || error instanceof CacheError || error instanceof UnauthorizedSenderError) {
				return (error);
			}
			if (error instanceof NetworkHandlerError) {
				return (new CacheError(error.message));
			}
			return (mapToCacheError(error));
		})
	);

const handleRequest = (request: RpcRequest, sender: chrome.runtime.MessageSender): Effect.Effect<RpcResponse, RpcError> => {
	switch (request.tag) {
		case "GetConversations":
			return (handleGetConversations(sender));
		case "GetMessages":
			return (handleGetMessages(request.payload, sender));
		case "MarkRead":
			return (handleMarkRead(request.payload, sender));
		case "ToggleHidden":
			return (handleToggleHidden(request.payload, sender));
		case "SetReaction":
			return (handleSetReaction(request.payload, sender));
		case "TogglePin":
			return (handleTogglePin(request.payload, sender));
		case "DeleteMessage":
			return (handleDeleteMessage(request.payload, sender));
		case "StoreOutgoing":
			return (handleStoreOutgoing(request.payload, sender));
		case "MessageSync":
			return (handleMessageSync(sender));
		case "NetworkFeeUpdated":
			return (handleNetworkFeeUpdated(request.payload));
		case "NetworkFeeInvalidated":
			return (handleNetworkFeeInvalidated(request.payload));
		// Phase 2: New RPC Operations
		case "GetState":
			return (handleGetState(sender));
		case "GetSecrets":
			return (handleGetSecrets(sender));
		case "SwitchNetwork":
			return (handleSwitchNetwork(request.payload, sender));
		default:
			return (Effect.fail(new CacheError("Unknown RPC tag")));
	}
};

export const rpcHandler = (
	request: RpcRequest,
	sender: chrome.runtime.MessageSender
): Effect.Effect<RpcResponse, RpcError> => {
	return (handleRequest(request, sender));
};

export type { RpcRequest, RpcResponse, RpcError };
export { UnauthorizedSenderError };
