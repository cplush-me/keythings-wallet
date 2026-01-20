/* eslint-disable @typescript-eslint/consistent-type-assertions */
import { Effect } from 'effect';
import {
	KETA_ERROR_CODES,
	makeSerializedError,
	type SerializedKeetaError
} from './wallet-provider';
import type {
	WalletProviderError,
	ValidationError,
	BuilderError,
	ApprovalTimeoutError,
	UserRejectedError,
	InvalidTransactionError,
	NetworkNotSupportedError,
	AccountNotFoundError
} from './rpc-schema';
import { runBackgroundEffect } from '../background/effect-runtime';

const ERROR_CODE_MAP: Partial<{ [key: string]: number }> = {
	WalletProviderError: KETA_ERROR_CODES.UNKNOWN_ERROR,
	ValidationError: KETA_ERROR_CODES.UNKNOWN_ERROR,
	BuilderError: KETA_ERROR_CODES.UNKNOWN_ERROR,
	ApprovalTimeoutError: KETA_ERROR_CODES.USER_REJECTED_REQUEST,
	UserRejectedError: KETA_ERROR_CODES.USER_REJECTED_REQUEST,
	InvalidTransactionError: KETA_ERROR_CODES.UNKNOWN_ERROR,
	NetworkNotSupportedError: KETA_ERROR_CODES.UNKNOWN_ERROR,
	AccountNotFoundError: KETA_ERROR_CODES.UNKNOWN_ERROR
};

export const walletProviderErrorToSerialized = (error: WalletProviderError): SerializedKeetaError =>
	makeSerializedError(error.code, error.message);

export const validationErrorToSerialized = (error: ValidationError): SerializedKeetaError =>
	makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);

export const builderErrorToSerialized = (error: BuilderError): SerializedKeetaError =>
	makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);

export const approvalTimeoutErrorToSerialized = (_ignoreError: ApprovalTimeoutError): SerializedKeetaError =>
	makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'Approval timed out');

export const userRejectedErrorToSerialized = (_ignoreError: UserRejectedError): SerializedKeetaError =>
	makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'User rejected the request');

export const invalidTransactionErrorToSerialized = (error: InvalidTransactionError): SerializedKeetaError =>
	makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);

export const networkNotSupportedErrorToSerialized = (error: NetworkNotSupportedError): SerializedKeetaError =>
	makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, `Network not supported: ${error.network}`);

export const accountNotFoundErrorToSerialized = (error: AccountNotFoundError): SerializedKeetaError =>
	makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);

export const effectErrorToSerialized = (error: unknown): SerializedKeetaError => {
	const errorTag = typeof error === 'object' && error !== null ? (error as { _tag?: string })._tag : undefined;
	if (typeof errorTag === 'string') {
		switch (errorTag) {
			case 'WalletProviderError':
				return (walletProviderErrorToSerialized(error as WalletProviderError));
			case 'ValidationError':
				return (validationErrorToSerialized(error as ValidationError));
			case 'BuilderError':
				return (builderErrorToSerialized(error as BuilderError));
			case 'ApprovalTimeoutError':
				return (approvalTimeoutErrorToSerialized(error as ApprovalTimeoutError));
			case 'UserRejectedError':
				return (userRejectedErrorToSerialized(error as UserRejectedError));
			case 'InvalidTransactionError':
				return (invalidTransactionErrorToSerialized(error as InvalidTransactionError));
			case 'NetworkNotSupportedError':
				return (networkNotSupportedErrorToSerialized(error as NetworkNotSupportedError));
			case 'AccountNotFoundError':
				return (accountNotFoundErrorToSerialized(error as AccountNotFoundError));
			default: {
				const code = ERROR_CODE_MAP[errorTag] ?? KETA_ERROR_CODES.UNKNOWN_ERROR;
				const message = error instanceof Error ? error.message : 'Unknown error';
				return (makeSerializedError(code, message));
			}
		}
	}
	if (error instanceof Error) {
		return (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
	}
	return (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unknown error'));
};

export const serializeWalletProviderEffect = <A, E extends WalletProviderError | ValidationError | BuilderError | ApprovalTimeoutError | UserRejectedError | InvalidTransactionError | NetworkNotSupportedError | AccountNotFoundError>(
	effect: Effect.Effect<A, E>
): Effect.Effect<A, SerializedKeetaError> =>
	effect.pipe(
		Effect.mapError(effectErrorToSerialized)
	);

export const runWalletProviderEffect = async <A, E extends WalletProviderError | ValidationError | BuilderError | ApprovalTimeoutError | UserRejectedError | InvalidTransactionError | NetworkNotSupportedError | AccountNotFoundError>(
	effect: Effect.Effect<A, E>
): Promise<A> => {
	return (await (runBackgroundEffect(serializeWalletProviderEffect(effect))));
};
