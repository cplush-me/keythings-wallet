import { Effect } from 'effect';
import { RPCCache } from './rpc-cache';

export type RpcCacheEffect = {
	get: (method: string, params?: unknown[]) => Effect.Effect<unknown>;
	set: (method: string, params: unknown[] | undefined, value: unknown) => Effect.Effect<void>;
	invalidate: (method?: string) => Effect.Effect<void>;
	getStats: () => Effect.Effect<{ [key: string]: { size: number; ttl: number }}>;
};

export const makeRpcCacheEffect = (maxSizePerMethod: number = 50): Effect.Effect<RpcCacheEffect> =>
	Effect.sync(() => {
		const cache = new RPCCache(maxSizePerMethod);
		return ({
			get: (method, params) => Effect.sync(() => cache.get(method, params)),
			set: (method, params, value) => Effect.sync(() => cache.set(method, params, value)),
			invalidate: (method) => Effect.sync(() => cache.invalidate(method)),
			getStats: () => Effect.sync(() => cache.getStats())
		});
	});
