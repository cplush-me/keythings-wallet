import { Context, Effect, Layer, Ref, Schedule } from 'effect';
import { KETA_ERROR_CODES, makeSerializedError } from './wallet-provider';
import type { RateLimiterConfig } from './rate-limiter';
import type { SerializedKeetaError } from './wallet-provider';

type RateLimitRecord = {
	count: number;
	resetAt: number;
	violations: number;
};

const DEFAULT_RATE_LIMITER_CONFIG: RateLimiterConfig = {
	windowMs: 60000,
	maxRequests: 100,
	cleanupIntervalMs: 300000
};

const resolveRateLimiterConfig = (config?: RateLimiterConfig): RateLimiterConfig =>
	config ?? DEFAULT_RATE_LIMITER_CONFIG;

const getCleanupIntervalMs = (config?: RateLimiterConfig): number | undefined =>
	config ? config.cleanupIntervalMs : DEFAULT_RATE_LIMITER_CONFIG.cleanupIntervalMs;

export interface RateLimiterService {
	checkLimit: (origin: string) => Effect.Effect<void, SerializedKeetaError>;
	getUsage: (origin: string) => Effect.Effect<{ count: number; limit: number; resetAt: number } | null>;
	reset: (origin: string) => Effect.Effect<void>;
	cleanup: () => Effect.Effect<void>;
	destroy: () => Effect.Effect<void>;
}

export const RateLimiterServiceTag = Context.GenericTag<RateLimiterService>('RateLimiterService');

export const makeRateLimiterService = (
	config?: RateLimiterConfig,
	now: () => number = Date.now
): Effect.Effect<RateLimiterService> =>
	Effect.gen(function* (_ignore) {
		const resolvedConfig = resolveRateLimiterConfig(config);
		const recordsRef = yield* Ref.make<Map<string, RateLimitRecord>>(new Map());

		const checkLimit = (origin: string): Effect.Effect<void, SerializedKeetaError> =>
			Ref.modify(recordsRef, (records): [{ error: SerializedKeetaError | null }, Map<string, RateLimitRecord>] => {
				const nowValue = now();
				const record = records.get(origin);

				if (!record || nowValue > record.resetAt) {
					const next = new Map(records);
					next.set(origin, {
						count: 1,
						resetAt: nowValue + resolvedConfig.windowMs,
						violations: 0
					});
					return ([{ error: null }, next]);
				}

				if (record.count >= resolvedConfig.maxRequests) {
					const violations = record.violations + 1;
					const backoffMs = Math.min(
						resolvedConfig.windowMs * Math.pow(2, violations - 1),
						3600000
					);
					const next = new Map(records);
					next.set(origin, {
						count: record.count,
						resetAt: nowValue + backoffMs,
						violations
					});
					const error = makeSerializedError(
						KETA_ERROR_CODES.RATE_LIMITED,
						`Rate limit exceeded. Too many requests. Please try again in ${Math.ceil(backoffMs / 1000)} seconds.`
					);
					return ([{ error }, next]);
				}

				const next = new Map(records);
				next.set(origin, {
					count: record.count + 1,
					resetAt: record.resetAt,
					violations: 0
				});
				return ([{ error: null }, next]);
			}).pipe(
				Effect.flatMap(({ error }) => (error ? Effect.fail(error) : Effect.succeed(undefined)))
			);

		const getUsage = (origin: string): Effect.Effect<{ count: number; limit: number; resetAt: number } | null> =>
			Ref.get(recordsRef).pipe(
				Effect.map((records) => {
					const record = records.get(origin);
					if (!record) {
						return (null);
					}
					return ({
						count: record.count,
						limit: resolvedConfig.maxRequests,
						resetAt: record.resetAt
					});
				})
			);

		const reset = (origin: string): Effect.Effect<void> =>
			Ref.update(recordsRef, (records) => {
				if (!records.has(origin)) {
					return (records);
				}
				const next = new Map(records);
				next.delete(origin);
				return (next);
			});

		const cleanup = (): Effect.Effect<void> =>
			Ref.update(recordsRef, (records) => {
				const nowValue = now();
				const next = new Map(records);
				for (const [origin, record] of records.entries()) {
					if (nowValue > record.resetAt && record.count === 0) {
						next.delete(origin);
					}
				}
				return (next);
			});

		const destroy = (): Effect.Effect<void> => Ref.set(recordsRef, new Map());

		return ({
			checkLimit,
			getUsage,
			reset,
			cleanup,
			destroy
		});
	});

export const makeRateLimiterLayer = (
	config?: RateLimiterConfig,
	now: () => number = Date.now
) =>
	Layer.scoped(
		RateLimiterServiceTag,
		Effect.gen(function* (_ignore) {
			const service = yield* makeRateLimiterService(config, now);
			const cleanupIntervalMs = getCleanupIntervalMs(config);
			if (typeof cleanupIntervalMs === 'number' && cleanupIntervalMs > 0) {
				const cleanupLoop = Effect.sleep(cleanupIntervalMs).pipe(
					Effect.zipRight(Effect.repeat(service.cleanup(), Schedule.spaced(cleanupIntervalMs)))
				);
				yield* Effect.forkScoped(cleanupLoop);
			}
			return (service);
		})
	);

export interface BalanceQueryThrottlerService {
	checkLimit: (origin: string) => Effect.Effect<{ allowed: boolean; waitTimeMs: number }>;
	getWaitTime: (origin: string) => Effect.Effect<number>;
	reset: (origin: string) => Effect.Effect<void>;
	cleanup: () => Effect.Effect<void>;
}

export const BalanceQueryThrottlerServiceTag = Context.GenericTag<BalanceQueryThrottlerService>('BalanceQueryThrottlerService');

export const makeBalanceQueryThrottlerService = (
	minIntervalMs: number = 1000,
	now: () => number = Date.now
): Effect.Effect<BalanceQueryThrottlerService> =>
	Effect.gen(function* (_ignore) {
		const lastQueryRef = yield* Ref.make<Map<string, number>>(new Map());

		const checkLimit = (origin: string): Effect.Effect<{ allowed: boolean; waitTimeMs: number }> =>
			Ref.modify(lastQueryRef, (records): [{ allowed: boolean; waitTimeMs: number }, Map<string, number>] => {
				const nowValue = now();
				const last = records.get(origin);
				if (last && nowValue - last < minIntervalMs) {
					return ([{
						allowed: false,
						waitTimeMs: minIntervalMs - (nowValue - last)
					}, records]);
				}

				const next = new Map(records);
				next.set(origin, nowValue);
				return ([{
					allowed: true,
					waitTimeMs: 0
				}, next]);
			});

		const getWaitTime = (origin: string): Effect.Effect<number> =>
			Ref.get(lastQueryRef).pipe(
				Effect.map((records) => {
					const nowValue = now();
					const last = records.get(origin);
					if (!last) {
						return (0);
					}

					const elapsed = nowValue - last;
					if (elapsed >= minIntervalMs) {
						return (0);
					}

					return (minIntervalMs - elapsed);
				})
			);

		const reset = (origin: string): Effect.Effect<void> =>
			Ref.update(lastQueryRef, (records) => {
				if (!records.has(origin)) {
					return (records);
				}
				const next = new Map(records);
				next.delete(origin);
				return (next);
			});

		const cleanup = (): Effect.Effect<void> =>
			Ref.update(lastQueryRef, (records) => {
				const nowValue = now();
				const next = new Map(records);
				for (const [origin, timestamp] of records.entries()) {
					if (nowValue - timestamp > minIntervalMs * 100) {
						next.delete(origin);
					}
				}
				return (next);
			});

		return ({
			checkLimit,
			getWaitTime,
			reset,
			cleanup
		});
	});

export const makeBalanceQueryThrottlerLayer = (
	minIntervalMs: number = 1000,
	now: () => number = Date.now
) => Layer.effect(
	BalanceQueryThrottlerServiceTag,
	makeBalanceQueryThrottlerService(minIntervalMs, now)
);

export interface PendingRequestLimiterService {
	checkLimit: (origin: string, currentCount: number) => Effect.Effect<void, SerializedKeetaError>;
	getLimit: () => Effect.Effect<number>;
}

export const PendingRequestLimiterServiceTag = Context.GenericTag<PendingRequestLimiterService>('PendingRequestLimiterService');

export const makePendingRequestLimiterService = (
	maxPendingPerOrigin: number = 10
): Effect.Effect<PendingRequestLimiterService> =>
	Effect.succeed({
		checkLimit: (origin: string, currentCount: number): Effect.Effect<void, SerializedKeetaError> => {
			if (currentCount >= maxPendingPerOrigin) {
				return (Effect.fail(makeSerializedError(
					KETA_ERROR_CODES.RATE_LIMITED,
					`Too many pending requests for ${origin}. Please complete or cancel existing requests before submitting more. (Max: ${maxPendingPerOrigin}, Current: ${currentCount})`
				)));
			}
			return (Effect.succeed(undefined));
		},
		getLimit: (): Effect.Effect<number> => Effect.succeed(maxPendingPerOrigin)
	});

export const makePendingRequestLimiterLayer = (maxPendingPerOrigin: number = 10) =>
	Layer.effect(PendingRequestLimiterServiceTag, makePendingRequestLimiterService(maxPendingPerOrigin));

export interface SlidingWindowLimiterService {
	allowRequest: (origin: string) => Effect.Effect<boolean>;
	getRequestCount: (origin: string) => Effect.Effect<number>;
	cleanup: () => Effect.Effect<void>;
	reset: (origin: string) => Effect.Effect<void>;
}

export const SlidingWindowLimiterServiceTag = Context.GenericTag<SlidingWindowLimiterService>('SlidingWindowLimiterService');

export const makeSlidingWindowLimiterService = (
	config: { windowMs: number; maxRequests: number },
	now: () => number = Date.now
): Effect.Effect<SlidingWindowLimiterService> =>
	Effect.gen(function* (_ignore) {
		const logRef = yield* Ref.make<Map<string, number[]>>(new Map());

		const allowRequest = (origin: string): Effect.Effect<boolean> =>
			Ref.modify(logRef, (logs) => {
				const nowValue = now();
				const windowStart = nowValue - config.windowMs;
				const log = logs.get(origin) ?? [];
				const filtered = log.filter((timestamp) => timestamp > windowStart);

				if (filtered.length >= config.maxRequests) {
					return ([false, logs]);
				}

				const next = new Map(logs);
				next.set(origin, [...filtered, nowValue]);
				return ([true, next]);
			});

		const getRequestCount = (origin: string): Effect.Effect<number> =>
			Ref.get(logRef).pipe(
				Effect.map((logs) => {
					const nowValue = now();
					const windowStart = nowValue - config.windowMs;
					const log = logs.get(origin) ?? [];
					return (log.filter((timestamp) => timestamp > windowStart).length);
				})
			);

		const cleanup = (): Effect.Effect<void> =>
			Ref.update(logRef, (logs) => {
				const nowValue = now();
				const cutoff = nowValue - config.windowMs;
				const next = new Map(logs);

				for (const [origin, log] of logs.entries()) {
					const filtered = log.filter((timestamp) => timestamp > cutoff);
					if (filtered.length === 0) {
						next.delete(origin);
					} else {
						next.set(origin, filtered);
					}
				}

				return (next);
			});

		const reset = (origin: string): Effect.Effect<void> =>
			Ref.update(logRef, (logs) => {
				if (!logs.has(origin)) {
					return (logs);
				}
				const next = new Map(logs);
				next.delete(origin);
				return (next);
			});

		return ({
			allowRequest,
			getRequestCount,
			cleanup,
			reset
		});
	});

export const makeSlidingWindowLimiterLayer = (
	config: { windowMs: number; maxRequests: number },
	now: () => number = Date.now
) => Layer.effect(SlidingWindowLimiterServiceTag, makeSlidingWindowLimiterService(config, now));

export interface CombinedRateLimiterService {
	checkApiLimit: (origin: string) => Effect.Effect<void, SerializedKeetaError>;
	checkBalanceQuery: (origin: string) => Effect.Effect<{ allowed: boolean; waitTimeMs: number }>;
	checkPendingRequests: (origin: string, currentCount: number) => Effect.Effect<void, SerializedKeetaError>;
	getApiUsage: (origin: string) => Effect.Effect<{ count: number; limit: number; resetAt: number } | null>;
	getBalanceWaitTime: (origin: string) => Effect.Effect<number>;
	resetAll: (origin: string) => Effect.Effect<void>;
	cleanup: () => Effect.Effect<void>;
	destroy: () => Effect.Effect<void>;
}

export const CombinedRateLimiterServiceTag = Context.GenericTag<CombinedRateLimiterService>('CombinedRateLimiterService');

export const makeCombinedRateLimiterService = (
	config?: {
		apiLimit?: RateLimiterConfig;
		balanceIntervalMs?: number;
		maxPendingRequests?: number;
	},
	now: () => number = Date.now
): Effect.Effect<CombinedRateLimiterService> =>
	Effect.gen(function* (_ignore) {
		const apiLimiter = yield* makeRateLimiterService(config?.apiLimit, now);
		const balanceThrottler = yield* makeBalanceQueryThrottlerService(config?.balanceIntervalMs ?? 1000, now);
		const pendingLimiter = yield* makePendingRequestLimiterService(config?.maxPendingRequests ?? 10);

		const checkApiLimit = (origin: string) => apiLimiter.checkLimit(origin);
		const checkBalanceQuery = (origin: string) => balanceThrottler.checkLimit(origin);
		const checkPendingRequests = (origin: string, currentCount: number) =>
			pendingLimiter.checkLimit(origin, currentCount);
		const getApiUsage = (origin: string) => apiLimiter.getUsage(origin);
		const getBalanceWaitTime = (origin: string) => balanceThrottler.getWaitTime(origin);
		const resetAll = (origin: string) =>
			Effect.all([
				apiLimiter.reset(origin),
				balanceThrottler.reset(origin)
			]).pipe(Effect.asVoid);
		const cleanup = () =>
			Effect.all([
				apiLimiter.cleanup(),
				balanceThrottler.cleanup()
			]).pipe(Effect.asVoid);
		const destroy = () => apiLimiter.destroy();

		return ({
			checkApiLimit,
			checkBalanceQuery,
			checkPendingRequests,
			getApiUsage,
			getBalanceWaitTime,
			resetAll,
			cleanup,
			destroy
		});
	});

export const makeCombinedRateLimiterLayer = (
	config?: {
		apiLimit?: RateLimiterConfig;
		balanceIntervalMs?: number;
		maxPendingRequests?: number;
	},
	now: () => number = Date.now
) =>
	Layer.scoped(
		CombinedRateLimiterServiceTag,
		Effect.gen(function* (_ignore) {
			const service = yield* makeCombinedRateLimiterService(config, now);
			const cleanupIntervalMs = getCleanupIntervalMs(config?.apiLimit);
			if (typeof cleanupIntervalMs === 'number' && cleanupIntervalMs > 0) {
				const cleanupLoop = Effect.sleep(cleanupIntervalMs).pipe(
					Effect.zipRight(Effect.repeat(service.cleanup(), Schedule.spaced(cleanupIntervalMs)))
				);
				yield* Effect.forkScoped(cleanupLoop);
			}
			return (service);
		})
	);
