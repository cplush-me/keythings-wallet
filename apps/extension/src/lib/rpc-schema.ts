import { Schema } from "effect";
import { Data } from "effect";

const makeErrorSchema = <T extends string>(tag: T) =>
	Schema.Struct({ _tag: Schema.Literal(tag) }).pipe(Schema.annotations({ identifier: tag }));

const makeErrorSchemaWithProps = <T extends string, P extends Schema.Struct.Fields>(tag: T, props: P) =>
	Schema.Struct({ _tag: Schema.Literal(tag), ...props }).pipe(Schema.annotations({ identifier: tag }));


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
