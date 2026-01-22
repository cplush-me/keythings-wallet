import { Effect, Data, Context } from 'effect';
import type { KeetaNetwork } from '../../../lib/wallet-provider';
import { getSessionStateEffect, sessionControllerLayer } from '../../session-controller-effect';

export class QueryHandlerError extends Data.TaggedError('QueryHandlerError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

interface AccountInfo {
	address: string;
	network: KeetaNetwork;
}

interface LockedState {
	isLocked: boolean;
	hasSession: boolean;
	network: KeetaNetwork | null;
}

export const getAccountsEffect = (): Effect.Effect<AccountInfo[], QueryHandlerError> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return ([]);
		}

		return ([{
			address: state.session.account.publicKeyString,
			network: state.session.network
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

export const getKeetaAccountEffect = (): Effect.Effect<AccountInfo & { publicKey: string }, QueryHandlerError> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new QueryHandlerError({
				operation: 'getKeetaAccount',
				message: 'Wallet is locked'
			})));
		}

		return ({
			address: state.session.account.publicKeyString,
			network: state.session.network,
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

export const getWalletLockedStateEffect = (): Effect.Effect<LockedState, QueryHandlerError> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		return ({
			isLocked: !state.hasUnlockedSeed || (state.session?.isLocked ?? true),
			hasSession: state.session !== null,
			network: state.session?.network ?? null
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

export const getNetworkEffect = (): Effect.Effect<KeetaNetwork, QueryHandlerError> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session) {
			return (yield* Effect.fail(new QueryHandlerError({
				operation: 'getNetwork',
				message: 'No session available'
			})));
		}

		return (state.session.network);
	}).pipe(
		Effect.mapError((error) =>
			new QueryHandlerError({
				operation: 'getNetwork',
				message: error instanceof Error ? error.message : 'Unknown error',
				cause: error
			})
		)
	);

export const isWalletLockedEffect = (): Effect.Effect<boolean, QueryHandlerError> =>
	getWalletLockedStateEffect().pipe(
		Effect.map((state) => state.isLocked),
		Effect.mapError((error) =>
			new QueryHandlerError({
				operation: 'isWalletLocked',
				message: error.message,
				cause: error.cause
			})
		)
	);

export type { AccountInfo, LockedState };
