import { Effect, Data } from 'effect';
import type { KeetaNetworkName } from '@keetanetwork/wallet-core';
import type { SessionControllerService } from '../../session-controller-effect';
import { getSessionStateEffect, sessionControllerLayer } from '../../session-controller-effect';
import { runBackgroundEffect } from '../../effect-runtime';

export class QueryHandlerError extends Data.TaggedError('QueryHandlerError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

type NetworkName = KeetaNetworkName;

interface AccountInfo {
	address: string;
	network: NetworkName;
}

interface LockedState {
	isLocked: boolean;
	hasSession: boolean;
	network: NetworkName | null;
}

// ============================================================================
// Query Handler Effects - Pure Effect definitions
// ============================================================================

const getAccountsEffect = (): Effect.Effect<AccountInfo[], QueryHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return ([]);
		}

		const networkName = state.session.network;
		if (networkName !== 'test' && networkName !== 'main') {
			return ([]);
		}

		return ([{
			address: state.session.account.publicKeyString,
			network: networkName
		}]);
	}).pipe(
		Effect.mapError((error) =>
			new QueryHandlerError({
				operation: 'getAccounts',
				message: error instanceof Error ? error.message : 'Unknown error',
				cause: error
			})
		)
	);

const getKeetaAccountEffect = (): Effect.Effect<AccountInfo & { publicKey: string }, QueryHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new QueryHandlerError({
				operation: 'getKeetaAccount',
				message: 'Wallet is locked'
			})));
		}

		const networkName = state.session.network;
		if (networkName !== 'test' && networkName !== 'main') {
			return (yield* Effect.fail(new QueryHandlerError({
				operation: 'getKeetaAccount',
				message: 'Invalid network'
			})));
		}

		return ({
			address: state.session.account.publicKeyString,
			network: networkName,
			publicKey: state.session.account.publicKeyString
		});
	}).pipe(
		Effect.mapError((error) =>
			new QueryHandlerError({
				operation: 'getKeetaAccount',
				message: error instanceof Error ? error.message : 'Unknown error',
				cause: error
			})
		)
	);

const getWalletLockedStateEffect = (): Effect.Effect<LockedState, QueryHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		const networkValue = state.session?.network;
		const network: NetworkName | null = (networkValue === 'test' || networkValue === 'main')
			? networkValue
			: null;

		return ({
			isLocked: !state.hasUnlockedSeed || (state.session?.isLocked ?? true),
			hasSession: state.session !== null,
			network
		});
	}).pipe(
		Effect.mapError((error) =>
			new QueryHandlerError({
				operation: 'getWalletLockedState',
				message: error instanceof Error ? error.message : 'Unknown error',
				cause: error
			})
		)
	);

const getNetworkEffect = (): Effect.Effect<NetworkName, QueryHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session) {
			return (yield* Effect.fail(new QueryHandlerError({
				operation: 'getNetwork',
				message: 'No session available'
			})));
		}

		const networkName = state.session.network;
		if (networkName !== 'test' && networkName !== 'main') {
			return (yield* Effect.fail(new QueryHandlerError({
				operation: 'getNetwork',
				message: 'Invalid network'
			})));
		}

		return (networkName);
	}).pipe(
		Effect.mapError((error) =>
			new QueryHandlerError({
				operation: 'getNetwork',
				message: error instanceof Error ? error.message : 'Unknown error',
				cause: error
			})
		)
	);

// ============================================================================
// Async Wrapper Functions - Call from existing class methods
// ============================================================================

export const getAccountsAsync = async (): Promise<AccountInfo[]> => {
	return (await runBackgroundEffect(
		getAccountsEffect().pipe(Effect.provide(sessionControllerLayer))
	));
};

export const getKeetaAccountAsync = async (): Promise<AccountInfo & { publicKey: string }> => {
	return (await runBackgroundEffect(
		getKeetaAccountEffect().pipe(Effect.provide(sessionControllerLayer))
	));
};

export const getWalletLockedStateAsync = async (): Promise<LockedState> => {
	return (await runBackgroundEffect(
		getWalletLockedStateEffect().pipe(Effect.provide(sessionControllerLayer))
	));
};

export const getNetworkAsync = async (): Promise<NetworkName> => {
	return (await runBackgroundEffect(
		getNetworkEffect().pipe(Effect.provide(sessionControllerLayer))
	));
};

export const isWalletLockedAsync = async (): Promise<boolean> => {
	const state = await getWalletLockedStateAsync();
	return (state.isLocked);
};

export type { AccountInfo, LockedState, NetworkName };
