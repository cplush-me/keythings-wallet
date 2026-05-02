import { Schema } from "effect";
import { Rpc } from "@effect/rpc";
import { Data } from "effect";

export const NetworkSchema = Schema.Literal("test", "main");
export const MessageStatusSchema = Schema.Literal("sending", "sent", "delivered", "failed");

export const MessageCacheSchema = Schema.Struct({
	txHash: Schema.String.pipe(Schema.minLength(1)),
	network: NetworkSchema,
	participantAddress: Schema.String.pipe(Schema.minLength(1)),
	senderAddress: Schema.String.pipe(Schema.minLength(1)),
	content: Schema.String,
	timestamp: Schema.Number.pipe(Schema.nonNegative()),
	replyTo: Schema.optional(Schema.String.pipe(Schema.minLength(1))),
	reaction: Schema.optional(Schema.NullOr(Schema.String.pipe(Schema.minLength(1)))),
	isHidden: Schema.optional(Schema.Boolean),
	pinnedAt: Schema.optional(Schema.NullOr(Schema.Number.pipe(Schema.nonNegative()))),
	isOwn: Schema.Boolean,
	status: MessageStatusSchema,
	isEncrypted: Schema.optional(Schema.Boolean)
});

export const ConversationCacheSchema = Schema.Struct({
	network: NetworkSchema,
	participantAddress: Schema.String.pipe(Schema.minLength(1)),
	participantName: Schema.optional(Schema.String.pipe(Schema.minLength(1))),
	lastMessage: Schema.String,
	lastTimestamp: Schema.Number.pipe(Schema.nonNegative()),
	unreadCount: Schema.Number.pipe(Schema.int(), Schema.nonNegative()),
	updatedAt: Schema.Number.pipe(Schema.nonNegative())
});

const makeErrorSchema = <T extends string>(tag: T) =>
	Schema.Struct({ _tag: Schema.Literal(tag) }).pipe(Schema.annotations({ identifier: tag }));

const makeErrorSchemaWithProps = <T extends string, P extends Schema.Struct.Fields>(tag: T, props: P) =>
	Schema.Struct({ _tag: Schema.Literal(tag), ...props }).pipe(Schema.annotations({ identifier: tag }));

export const WalletLockedErrorSchema = makeErrorSchema("WalletLockedError");
export const InvalidAddressErrorSchema = makeErrorSchema("InvalidAddressError");
export const CacheErrorSchema = makeErrorSchemaWithProps("CacheError", { message: Schema.String });
export const NotAllowedErrorSchema = makeErrorSchema("NotAllowedError");
export const NotFoundErrorSchema = makeErrorSchema("NotFoundError");
export const InvalidSenderErrorSchema = makeErrorSchema("InvalidSenderError");
export const EncryptionFailedErrorSchema = makeErrorSchema("EncryptionFailedError");
export const RateLimitErrorSchema = makeErrorSchemaWithProps("RateLimitError", { retryAfterMs: Schema.Number });

export const WalletProviderErrorSchema = makeErrorSchemaWithProps("WalletProviderError", {
	code: Schema.Number,
	message: Schema.String
});

export const ValidationErrorSchema = makeErrorSchemaWithProps("ValidationError", {
	message: Schema.String,
	field: Schema.optional(Schema.String)
});

export const BuilderErrorSchema = makeErrorSchemaWithProps("BuilderError", {
	message: Schema.String,
	operation: Schema.optional(Schema.String)
});

export const ApprovalTimeoutErrorSchema = makeErrorSchema("ApprovalTimeoutError");
export const UserRejectedErrorSchema = makeErrorSchema("UserRejectedError");
export const InvalidTransactionErrorSchema = makeErrorSchemaWithProps("InvalidTransactionError", { message: Schema.String });
export const NetworkNotSupportedErrorSchema = makeErrorSchemaWithProps("NetworkNotSupportedError", { network: Schema.String });
export const AccountNotFoundErrorSchema = makeErrorSchemaWithProps("AccountNotFoundError", { message: Schema.String });
export const UnauthorizedSenderErrorSchema = makeErrorSchema("UnauthorizedSenderError");

export class WalletLockedError extends Data.TaggedError("WalletLockedError") {}
export class InvalidAddressError extends Data.TaggedError("InvalidAddressError") {}
export class CacheError extends Data.TaggedError("CacheError") { constructor(public readonly message: string) { super(); } }
export class NotAllowedError extends Data.TaggedError("NotAllowedError") {}
export class NotFoundError extends Data.TaggedError("NotFoundError") {}
export class InvalidSenderError extends Data.TaggedError("InvalidSenderError") {}
export class EncryptionFailedError extends Data.TaggedError("EncryptionFailedError") {}
export class RateLimitError extends Data.TaggedError("RateLimitError") { constructor(public readonly retryAfterMs: number) { super(); } }

export class WalletProviderError extends Data.TaggedError("WalletProviderError") {
	constructor(
		public readonly code: number,
		public readonly message: string
	) { super(); }
}

export class ValidationError extends Data.TaggedError("ValidationError") {
	constructor(
		public readonly message: string,
		public readonly field?: string
	) { super(); }
}

export class BuilderError extends Data.TaggedError("BuilderError") {
	constructor(
		public readonly message: string,
		public readonly operation?: string
	) { super(); }
}

export class ApprovalTimeoutError extends Data.TaggedError("ApprovalTimeoutError") {}
export class UserRejectedError extends Data.TaggedError("UserRejectedError") {}
export class InvalidTransactionError extends Data.TaggedError("InvalidTransactionError") { constructor(public readonly message: string) { super(); } }
export class NetworkNotSupportedError extends Data.TaggedError("NetworkNotSupportedError") { constructor(public readonly network: string) { super(); } }
export class AccountNotFoundError extends Data.TaggedError("AccountNotFoundError") { constructor(public readonly message: string) { super(); } }
export class UnauthorizedSenderError extends Data.TaggedError("UnauthorizedSenderError") {}

export const GetConversations = Rpc.make("GetConversations", {
	success: Schema.Array(ConversationCacheSchema),
	error: Schema.Union(WalletLockedErrorSchema, CacheErrorSchema)
});

export const GetMessages = Rpc.make("GetMessages", {
	payload: { participantAddress: Schema.String },
	success: Schema.Array(MessageCacheSchema),
	error: Schema.Union(WalletLockedErrorSchema, InvalidAddressErrorSchema, CacheErrorSchema)
});

export const MarkRead = Rpc.make("MarkRead", {
	payload: { participantAddress: Schema.String },
	success: Schema.Void,
	error: Schema.Union(WalletLockedErrorSchema, InvalidAddressErrorSchema, CacheErrorSchema)
});

export const ToggleHidden = Rpc.make("ToggleHidden", {
	payload: { txHash: Schema.String },
	success: Schema.Void,
	error: Schema.Union(NotAllowedErrorSchema, CacheErrorSchema)
});

export const SetReaction = Rpc.make("SetReaction", {
	payload: { txHash: Schema.String, reaction: Schema.NullOr(Schema.String) },
	success: Schema.Void,
	error: Schema.Union(NotAllowedErrorSchema, CacheErrorSchema)
});

export const TogglePin = Rpc.make("TogglePin", {
	payload: { txHash: Schema.String },
	success: Schema.Void,
	error: Schema.Union(NotFoundErrorSchema, CacheErrorSchema)
});

export const DeleteMessage = Rpc.make("DeleteMessage", {
	payload: { txHash: Schema.String },
	success: Schema.Void,
	error: Schema.Union(NotAllowedErrorSchema, CacheErrorSchema)
});

export const StoreOutgoing = Rpc.make("StoreOutgoing", {
	payload: {
		txHash: Schema.String,
		participantAddress: Schema.String,
		content: Schema.String,
		timestamp: Schema.Number,
		replyTo: Schema.optional(Schema.String),
		status: Schema.optional(MessageStatusSchema),
		isEncrypted: Schema.optional(Schema.Boolean)
	},
	success: Schema.Void,
	error: Schema.Union(
		WalletLockedErrorSchema,
		InvalidAddressErrorSchema,
		InvalidSenderErrorSchema,
		EncryptionFailedErrorSchema,
		CacheErrorSchema
	)
});

export const MessageSync = Rpc.make("MessageSync", {
	success: Schema.Void,
	error: Schema.Union(WalletLockedErrorSchema, RateLimitErrorSchema)
});

export const NetworkFeeUpdated = Rpc.make("NetworkFeeUpdated", {
	payload: { network: NetworkSchema },
	success: Schema.Void,
	error: Schema.Never
});

export const NetworkFeeInvalidated = Rpc.make("NetworkFeeInvalidated", {
	payload: { network: NetworkSchema },
	success: Schema.Void,
	error: Schema.Never
});

export const GetState = Rpc.make("GetState", {
	success: Schema.Struct({
		hasMnemonic: Schema.Boolean,
		hasUnlockedSeed: Schema.Boolean,
		isLocked: Schema.Boolean,
		network: NetworkSchema
	}),
	error: Schema.Union(WalletLockedErrorSchema, CacheErrorSchema)
});

export const GetSecrets = Rpc.make("GetSecrets", {
	success: Schema.Struct({
		mnemonic: Schema.NullOr(Schema.String),
		unlockedSeed: Schema.NullOr(Schema.String)
	}),
	error: CacheErrorSchema
});

export const SwitchNetwork = Rpc.make("SwitchNetwork", {
	payload: { network: NetworkSchema },
	success: Schema.Void,
	error: Schema.Union(CacheErrorSchema, WalletLockedErrorSchema, UnauthorizedSenderErrorSchema)
});
