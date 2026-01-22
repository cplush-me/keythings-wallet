import { Effect, Data, Layer } from 'effect';
import type { KeetaNetworkName } from '@keetanetwork/wallet-core';
import { getSessionStateEffect, sessionControllerLayer, SessionControllerService } from '../../session-controller-effect';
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

const getAccountsEffect = (): Effect.Effect<Array<AccountInfo>, QueryHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return [];
		}

		return [{
			address: state.session.account.publicKeyString,
			network: state.session.network as NetworkName
		}];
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
			return yield* Effect.fail(new QueryHandlerError({
				operation: 'getKeetaAccount',
				message: 'Wallet is locked'
			}));
		}

		return {
			address: state.session.account.publicKeyString,
			network: state.session.network as NetworkName,
			publicKey: state.session.account.publicKeyString
		};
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

		return {
			isLocked: !state.hasUnlockedSeed || (state.session?.isLocked ?? true),
			hasSession: state.session !== null,
			network: state.session ? (state.session.network as NetworkName) : null
		};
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
			return yield* Effect.fail(new QueryHandlerError({
				operation: 'getNetwork',
				message: 'No session available'
			}));
		}

		return state.session.network as NetworkName;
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

export const getAccountsAsync = async (): Promise<Array<AccountInfo>> => {
	return runBackgroundEffect(
		getAccountsEffect().pipe(Effect.provide(sessionControllerLayer))
	);
};

export const getKeetaAccountAsync = async (): Promise<AccountInfo & { publicKey: string }> => {
	return runBackgroundEffect(
		getKeetaAccountEffect().pipe(Effect.provide(sessionControllerLayer))
	);
};

export const getWalletLockedStateAsync = async (): Promise<LockedState> => {
	return runBackgroundEffect(
		getWalletLockedStateEffect().pipe(Effect.provide(sessionControllerLayer))
	);
};

export const getNetworkAsync = async (): Promise<NetworkName> => {
	return runBackgroundEffect(
		getNetworkEffect().pipe(Effect.provide(sessionControllerLayer))
	);
};

export const isWalletLockedAsync = async (): Promise<boolean> => {
	const state = await getWalletLockedStateAsync();
	return state.isLocked;
};

export type { AccountInfo, LockedState, NetworkName };
