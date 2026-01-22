import { Effect, Data } from 'effect';
import type { SessionControllerService } from '../../session-controller-effect';
import { getSessionStateEffect, sessionControllerLayer } from '../../session-controller-effect';
import { runBackgroundEffect } from '../../effect-runtime';

export class TokenOpsHandlerError extends Data.TaggedError('TokenOpsHandlerError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

interface SendTokensParams {
	recipient: string;
	amount: string;
	token: string;
}

interface ReceiveTokensParams {
	sender: string;
	amount: string;
	token: string;
}

interface TokenOperationResult {
	success: boolean;
	transactionHash?: string;
	error?: string;
}

const getErrorMessage = (error: unknown): string => {
	if (error instanceof Error) {
		return (error.message);
	}
	if (typeof error === 'string') {
		return (error);
	}
	return ('Unknown error');
};

const isValidAddress = (value: string): boolean => {
	return (typeof value === 'string' && value.trim().length > 0 && /^[a-z2-7]+$/.test(value.trim()));
};

const isValidAmount = (value: string): boolean => {
	return (typeof value === 'string' && value.trim().length > 0);
};

const isValidTokenAddress = (value: string): boolean => {
	return (typeof value === 'string' && value.trim().length > 0);
};

// ============================================================================
// Token Operations Effects - Pure Effect definitions
// ============================================================================

const sendTokensEffect = (
	params: SendTokensParams
): Effect.Effect<TokenOperationResult, TokenOpsHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		if (!isValidAddress(params.recipient)) {
			return (yield* Effect.fail(new TokenOpsHandlerError({
				operation: 'sendTokens',
				message: 'Invalid recipient address'
			})));
		}

		if (!isValidAmount(params.amount)) {
			return (yield* Effect.fail(new TokenOpsHandlerError({
				operation: 'sendTokens',
				message: 'Invalid amount'
			})));
		}

		if (!isValidTokenAddress(params.token)) {
			return (yield* Effect.fail(new TokenOpsHandlerError({
				operation: 'sendTokens',
				message: 'Invalid token address'
			})));
		}

		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new TokenOpsHandlerError({
				operation: 'sendTokens',
				message: 'Wallet is locked'
			})));
		}

		return ({
			success: true,
			transactionHash: undefined
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TokenOpsHandlerError
				? error
				: new TokenOpsHandlerError({
					operation: 'sendTokens',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

const receiveTokensEffect = (
	params: ReceiveTokensParams
): Effect.Effect<TokenOperationResult, TokenOpsHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		if (!isValidAddress(params.sender)) {
			return (yield* Effect.fail(new TokenOpsHandlerError({
				operation: 'receiveTokens',
				message: 'Invalid sender address'
			})));
		}

		if (!isValidAmount(params.amount)) {
			return (yield* Effect.fail(new TokenOpsHandlerError({
				operation: 'receiveTokens',
				message: 'Invalid amount'
			})));
		}

		if (!isValidTokenAddress(params.token)) {
			return (yield* Effect.fail(new TokenOpsHandlerError({
				operation: 'receiveTokens',
				message: 'Invalid token address'
			})));
		}

		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new TokenOpsHandlerError({
				operation: 'receiveTokens',
				message: 'Wallet is locked'
			})));
		}

		return ({
			success: true,
			transactionHash: undefined
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TokenOpsHandlerError
				? error
				: new TokenOpsHandlerError({
					operation: 'receiveTokens',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

// ============================================================================
// Async Wrapper Functions - Call from existing class methods
// ============================================================================

export const sendTokensAsync = async (params: SendTokensParams): Promise<TokenOperationResult> => {
	return (await runBackgroundEffect(
		sendTokensEffect(params).pipe(Effect.provide(sessionControllerLayer))
	));
};

export const receiveTokensAsync = async (params: ReceiveTokensParams): Promise<TokenOperationResult> => {
	return (await runBackgroundEffect(
		receiveTokensEffect(params).pipe(Effect.provide(sessionControllerLayer))
	));
};

export type { SendTokensParams, ReceiveTokensParams, TokenOperationResult };
