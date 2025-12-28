import { Context, Data, Effect, Layer } from 'effect';
import { clearUnlockedSeedCache, persistUnlockedSeedCache, restoreUnlockedSeedCache } from './unlocked-seed-cache';

export class UnlockedSeedCacheError extends Data.TaggedError('UnlockedSeedCacheError')<{
	operation: string;
	cause?: unknown;
}> {}

export interface UnlockedSeedCacheService {
	clear: () => Effect.Effect<void, UnlockedSeedCacheError>;
	persist: (seed: Uint8Array, expiresAt: number | null) => Effect.Effect<void, UnlockedSeedCacheError>;
	restore: () => Effect.Effect<{ seed: Uint8Array; expiresAt: number | null } | null, UnlockedSeedCacheError>;
}

export const UnlockedSeedCacheServiceTag = Context.GenericTag<UnlockedSeedCacheService>('UnlockedSeedCacheService');

const effectify = <A>(operation: string, action: () => Promise<A>): Effect.Effect<A, UnlockedSeedCacheError> =>
	Effect.tryPromise({
		try: action,
		catch: (cause) => new UnlockedSeedCacheError({ operation, cause })
	});

export const unlockedSeedCacheServiceLive: UnlockedSeedCacheService = {
	clear: () => effectify('clearUnlockedSeedCache', () => clearUnlockedSeedCache()),
	persist: (seed, expiresAt) => effectify('persistUnlockedSeedCache', () => persistUnlockedSeedCache(seed, expiresAt)),
	restore: () => effectify('restoreUnlockedSeedCache', () => restoreUnlockedSeedCache())
};

export const unlockedSeedCacheLayer = Layer.succeed(UnlockedSeedCacheServiceTag, unlockedSeedCacheServiceLive);

export const provideUnlockedSeedCache = <A>(
	effect: Effect.Effect<A, UnlockedSeedCacheError, UnlockedSeedCacheService>
): Effect.Effect<A, UnlockedSeedCacheError> =>
	Effect.provide(effect, unlockedSeedCacheLayer);

export const clearUnlockedSeedCacheEffect = () =>
	UnlockedSeedCacheServiceTag.pipe(Effect.flatMap((service) => service.clear()));

export const persistUnlockedSeedCacheEffect = (seed: Uint8Array, expiresAt: number | null) =>
	UnlockedSeedCacheServiceTag.pipe(Effect.flatMap((service) => service.persist(seed, expiresAt)));

export const restoreUnlockedSeedCacheEffect = () =>
	UnlockedSeedCacheServiceTag.pipe(Effect.flatMap((service) => service.restore()));
