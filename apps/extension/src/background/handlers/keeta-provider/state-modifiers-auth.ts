import { Effect, Data } from 'effect';
import type { KeetaCapability } from '../../../lib/wallet-provider';
import type { KeetaNetworkName } from '@keetanetwork/wallet-core';
import type { SessionControllerService } from '../../session-controller-effect';
import { getSessionStateEffect, sessionControllerLayer } from '../../session-controller-effect';
import { runBackgroundEffect } from '../../effect-runtime';

export class AuthHandlerError extends Data.TaggedError('AuthHandlerError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

interface AccountInfo {
	address: string;
	network: KeetaNetworkName;
}

interface RequestAccountsParams {
	capabilities?: unknown;
}

const isObject = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const toKeetaCapability = (value: string): KeetaCapability | null => {
	if (value === 'read' || value === 'sign' || value === 'transact' || value === 'network') {
		return (value);
	}
	return (null);
};

const parseRequestedCapabilities = (value: unknown): KeetaCapability[] => {
	if (value === undefined || value === null) {
		return (['read']);
	}

	if (typeof value === 'string') {
		const cap = toKeetaCapability(value);
		return (cap ? [cap] : ['read']);
	}

	if (Array.isArray(value)) {
		const capabilities: KeetaCapability[] = [];

		for (const entry of value) {
			if (typeof entry === 'string') {
				const cap = toKeetaCapability(entry);
				if (cap) {
					capabilities.push(cap);
				}
			}
		}

		return (capabilities.length > 0 ? capabilities : ['read']);
	}

	if (isObject(value)) {
		const caps = Reflect.get(value, 'capabilities');
		if (Array.isArray(caps)) {
			const capabilities: KeetaCapability[] = [];

			for (const entry of caps) {
				if (typeof entry === 'string') {
					const cap = toKeetaCapability(entry);
					if (cap) {
						capabilities.push(cap);
					}
				}
			}

			return (capabilities.length > 0 ? capabilities : ['read']);
		}
	}

	return (['read']);
};

const getErrorMessage = (error: unknown): string => {
	if (error instanceof Error) {
		return (error.message);
	}
	if (typeof error === 'string') {
		return (error);
	}
	return ('Unknown error');
};

const isKeetaNetworkName = (value: string): value is KeetaNetworkName => {
	return (value === 'test' || value === 'main');
};

const toKeetaNetworkName = (value: string): KeetaNetworkName => {
	if (isKeetaNetworkName(value)) {
		return (value);
	}
	return ('test');
};

// ============================================================================
// Auth Handler Effects - Pure Effect definitions
// ============================================================================

const getAccountsEffect = (): Effect.Effect<AccountInfo[], AuthHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return ([]);
		}

		return ([{
			address: state.session.account.publicKeyString,
			network: toKeetaNetworkName(state.session.network)
		}]);
	}).pipe(
		Effect.mapError((error) =>
			new AuthHandlerError({
				operation: 'getAccounts',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

const requestAccountsEffect = (
	params: RequestAccountsParams
): Effect.Effect<AccountInfo[], AuthHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const requestedCapabilities = parseRequestedCapabilities(params.capabilities);

		if (requestedCapabilities.length === 0) {
			return (yield* Effect.fail(new AuthHandlerError({
				operation: 'requestAccounts',
				message: 'No valid capabilities requested'
			})));
		}

		const accounts = yield* getAccountsEffect();

		return (accounts);
	}).pipe(
		Effect.mapError((error) =>
			error instanceof AuthHandlerError
				? error
				: new AuthHandlerError({
					operation: 'requestAccounts',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

// ============================================================================
// Async Wrapper Functions - Call from existing class methods
// ============================================================================

export const requestAccountsAsync = async (params: RequestAccountsParams): Promise<AccountInfo[]> => {
	return (await runBackgroundEffect(
		requestAccountsEffect(params).pipe(Effect.provide(sessionControllerLayer))
	));
};

export const getAccountsAsync = async (): Promise<AccountInfo[]> => {
	return (await runBackgroundEffect(
		getAccountsEffect().pipe(Effect.provide(sessionControllerLayer))
	));
};

export type { AccountInfo, RequestAccountsParams };
