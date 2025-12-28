import { Context, Data, Effect, Layer } from 'effect';
import type { BuilderNetworkFeeSummary } from '~/types/dapp-requests';
import { getCachedNetworkFee, invalidateCachedNetworkFee, setCachedNetworkFee } from './network-fee-cache';

export type NetworkFeeCacheNetwork = 'test' | 'main';

export class NetworkFeeCacheError extends Data.TaggedError('NetworkFeeCacheError')<{
	operation: string;
	cause?: unknown;
}> {}

export interface NetworkFeeCacheService {
	getCachedNetworkFee: (network: NetworkFeeCacheNetwork) => Effect.Effect<BuilderNetworkFeeSummary | null, NetworkFeeCacheError>;
	setCachedNetworkFee: (network: NetworkFeeCacheNetwork, summary: BuilderNetworkFeeSummary) => Effect.Effect<void, NetworkFeeCacheError>;
	invalidateCachedNetworkFee: (network: NetworkFeeCacheNetwork) => Effect.Effect<void, NetworkFeeCacheError>;
}

export const NetworkFeeCacheServiceTag = Context.GenericTag<NetworkFeeCacheService>('NetworkFeeCacheService');

const effectify = <A>(operation: string, action: () => Promise<A>): Effect.Effect<A, NetworkFeeCacheError> =>
	Effect.tryPromise({
		try: action,
		catch: (cause) => new NetworkFeeCacheError({ operation, cause })
	});

export const networkFeeCacheServiceLive: NetworkFeeCacheService = {
	getCachedNetworkFee: (network) => effectify('getCachedNetworkFee', () => getCachedNetworkFee(network)),
	setCachedNetworkFee: (network, summary) => effectify('setCachedNetworkFee', () => setCachedNetworkFee(network, summary)),
	invalidateCachedNetworkFee: (network) =>
		effectify('invalidateCachedNetworkFee', () => invalidateCachedNetworkFee(network))
};

export const networkFeeCacheLayer = Layer.succeed(NetworkFeeCacheServiceTag, networkFeeCacheServiceLive);

export const provideNetworkFeeCache = <A>(
	effect: Effect.Effect<A, NetworkFeeCacheError, NetworkFeeCacheService>
): Effect.Effect<A, NetworkFeeCacheError> =>
	Effect.provide(effect, networkFeeCacheLayer);

export const runNetworkFeeCacheEffect = <A>(
	effect: Effect.Effect<A, NetworkFeeCacheError, NetworkFeeCacheService>
): Promise<A> => Effect.runPromise(provideNetworkFeeCache(effect));

export const getCachedNetworkFeeEffect = (network: NetworkFeeCacheNetwork) =>
	NetworkFeeCacheServiceTag.pipe(Effect.flatMap((service) => service.getCachedNetworkFee(network)));

export const setCachedNetworkFeeEffect = (network: NetworkFeeCacheNetwork, summary: BuilderNetworkFeeSummary) =>
	NetworkFeeCacheServiceTag.pipe(Effect.flatMap((service) => service.setCachedNetworkFee(network, summary)));

export const invalidateCachedNetworkFeeEffect = (network: NetworkFeeCacheNetwork) =>
	NetworkFeeCacheServiceTag.pipe(Effect.flatMap((service) => service.invalidateCachedNetworkFee(network)));
