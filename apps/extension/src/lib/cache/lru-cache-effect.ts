import { Effect } from 'effect';
import { LRUCache, type LRUCacheOptions } from './lru-cache';

export type LruCacheEffect<K, V> = {
	get: (key: K) => Effect.Effect<V | undefined>;
	set: (key: K, value: V) => Effect.Effect<void>;
	delete: (key: K) => Effect.Effect<void>;
	clear: () => Effect.Effect<void>;
	has: (key: K) => Effect.Effect<boolean>;
	size: () => Effect.Effect<number>;
};

export const makeLruCacheEffect = <K, V>(
	options: LRUCacheOptions
): Effect.Effect<LruCacheEffect<K, V>> =>
	Effect.sync(() => {
		const cache = new LRUCache<K, V>(options);
		return ({
			get: (key) => Effect.sync(() => cache.get(key)),
			set: (key, value) => Effect.sync(() => cache.set(key, value)),
			delete: (key) => Effect.sync(() => cache.delete(key)),
			clear: () => Effect.sync(() => cache.clear()),
			has: (key) => Effect.sync(() => cache.has(key)),
			size: () => Effect.sync(() => cache.size())
		});
	});
