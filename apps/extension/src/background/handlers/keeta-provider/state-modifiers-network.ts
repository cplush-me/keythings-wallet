import { Effect, Data } from 'effect';
import type { KeetaNetworkName } from '@keetanetwork/wallet-core';
import type { SessionControllerService } from '../../session-controller-effect';
import { getSessionStateEffect, sessionControllerLayer } from '../../session-controller-effect';
import { runBackgroundEffect } from '../../effect-runtime';

export class NetworkHandlerError extends Data.TaggedError('NetworkHandlerError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

interface NetworkInfo {
	name: string;
	chainId: string;
	displayName: string;
	rpcUrl: string;
}

interface SwitchNetworkParams {
	network: KeetaNetworkName;
}

const isObject = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const parseNetworkName = (value: unknown): KeetaNetworkName => {
	if (value === 'main' || value === 'test') {
		return (value);
	}
	throw (new NetworkHandlerError({
		operation: 'parseNetworkName',
		message: 'Unsupported network'
	}));
};

const buildNetworkInfo = (network: KeetaNetworkName): NetworkInfo => ({
	name: network,
	chainId: '0x1',
	displayName: network === 'main' ? 'Keeta Main Network' : 'Keeta Test Network',
	rpcUrl: ''
});

const getErrorMessage = (error: unknown): string => {
	if (error instanceof Error) {
		return error.message;
	}
	if (typeof error === 'string') {
		return error;
	}
	return 'Unknown error';
};

// ============================================================================
// Network Handler Effects - Pure Effect definitions
// ============================================================================

const getNetworkEffect = (): Effect.Effect<KeetaNetworkName, NetworkHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session) {
			return ('test');
		}

		return (state.session.network as KeetaNetworkName);
	}).pipe(
		Effect.mapError((error) =>
			new NetworkHandlerError({
				operation: 'getNetwork',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

const switchNetworkEffect = (
	params: SwitchNetworkParams
): Effect.Effect<null, NetworkHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const networkName = parseNetworkName(params.network);

		const currentNetwork = yield* getNetworkEffect();

		if (currentNetwork === networkName) {
			return (null);
		}

		const networkInfo = buildNetworkInfo(networkName);

		yield* Effect.sync(() => {
			console.log('[NetworkHandler] Network switch requested:', {
				from: currentNetwork,
				to: networkName,
				chainId: networkInfo.chainId
			});
		});

		return (null);
	}).pipe(
		Effect.mapError((error) =>
			error instanceof NetworkHandlerError
				? error
				: new NetworkHandlerError({
					operation: 'switchNetwork',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

const getNetworkInfoEffect = (): Effect.Effect<NetworkInfo, NetworkHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const network = yield* getNetworkEffect();
		return (buildNetworkInfo(network));
	}).pipe(
		Effect.mapError((error) =>
			new NetworkHandlerError({
				operation: 'getNetworkInfo',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

// ============================================================================
// Async Wrapper Functions - Call from existing class methods
// ============================================================================

export const switchNetworkAsync = async (params: SwitchNetworkParams): Promise<null> => {
	return (await runBackgroundEffect(
		switchNetworkEffect(params).pipe(Effect.provide(sessionControllerLayer))
	));
};

export const getNetworkAsync = async (): Promise<KeetaNetworkName> => {
	return (await runBackgroundEffect(
		getNetworkEffect().pipe(Effect.provide(sessionControllerLayer))
	));
};

export const getNetworkInfoAsync = async (): Promise<NetworkInfo> => {
	return (await runBackgroundEffect(
		getNetworkInfoEffect().pipe(Effect.provide(sessionControllerLayer))
	));
};

export type { NetworkInfo, SwitchNetworkParams };
