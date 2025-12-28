import { Context, Data, Effect, Layer } from 'effect';
import type { CachedStorageRow } from './storage-cache';
import {
	hydrateStorageAccountsFromCache,
	invalidateStorageAccountsCache,
	isStorageCacheStale,
	persistStorageAccountsToCache
} from './storage-cache';

export class StorageCacheError extends Data.TaggedError('StorageCacheError')<{
	operation: string;
	cause?: unknown;
}> {}

export interface StorageCacheService {
	hydrate: (cacheKey: string) => Effect.Effect<CachedStorageRow[], StorageCacheError>;
	persist: (cacheKey: string, accounts: CachedStorageRow[]) => Effect.Effect<void, StorageCacheError>;
	invalidate: (cacheKey: string) => Effect.Effect<void, StorageCacheError>;
	isStale: (cacheKey: string, maxAgeMs?: number) => Effect.Effect<boolean, StorageCacheError>;
}

export const StorageCacheServiceTag = Context.GenericTag<StorageCacheService>('StorageCacheService');

const effectify = <A>(operation: string, action: () => Promise<A>): Effect.Effect<A, StorageCacheError> =>
	Effect.tryPromise({
		try: action,
		catch: (cause) => new StorageCacheError({ operation, cause })
	});

export const storageCacheServiceLive: StorageCacheService = {
	hydrate: (cacheKey) => effectify('hydrateStorageAccountsFromCache', () => hydrateStorageAccountsFromCache(cacheKey)),
	persist: (cacheKey, accounts) =>
		effectify('persistStorageAccountsToCache', () => persistStorageAccountsToCache(cacheKey, accounts)),
	invalidate: (cacheKey) => effectify('invalidateStorageAccountsCache', () => invalidateStorageAccountsCache(cacheKey)),
	isStale: (cacheKey, maxAgeMs) => effectify('isStorageCacheStale', () => isStorageCacheStale(cacheKey, maxAgeMs))
};

export const storageCacheLayer = Layer.succeed(StorageCacheServiceTag, storageCacheServiceLive);

export const provideStorageCache = <A>(
	effect: Effect.Effect<A, StorageCacheError, StorageCacheService>
): Effect.Effect<A, StorageCacheError> =>
	Effect.provide(effect, storageCacheLayer);

export const runStorageCacheEffect = <A>(
	effect: Effect.Effect<A, StorageCacheError, StorageCacheService>
): Promise<A> => Effect.runPromise(provideStorageCache(effect));

export const hydrateStorageAccountsFromCacheEffect = (cacheKey: string) =>
	StorageCacheServiceTag.pipe(Effect.flatMap((service) => service.hydrate(cacheKey)));

export const persistStorageAccountsToCacheEffect = (cacheKey: string, accounts: CachedStorageRow[]) =>
	StorageCacheServiceTag.pipe(Effect.flatMap((service) => service.persist(cacheKey, accounts)));

export const invalidateStorageAccountsCacheEffect = (cacheKey: string) =>
	StorageCacheServiceTag.pipe(Effect.flatMap((service) => service.invalidate(cacheKey)));

export const isStorageCacheStaleEffect = (cacheKey: string, maxAgeMs?: number) =>
	StorageCacheServiceTag.pipe(Effect.flatMap((service) => service.isStale(cacheKey, maxAgeMs)));
