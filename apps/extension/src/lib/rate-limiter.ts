/* eslint-disable @typescript-eslint/no-deprecated */
/**
 * Rate Limiting Utilities for Keeta Wallet API
 *
 * @deprecated Use rate-limiter-effect.ts instead for Effect-TS integration
 *
 * Provides DoS protection through:
 * - Request rate limiting per origin
 * - Pending request queue limits
 * - Balance query throttling
 * - Exponential backoff for repeated failures
 */

import { makeSerializedError, KETA_ERROR_CODES } from './wallet-provider';

// ============================================================================
// Rate Limiter for General API Requests
// ============================================================================

/**
 * Configuration for general API rate limiting
 */
export interface RateLimiterConfig {
	/** Time window in milliseconds */
	windowMs: number;
	/** Maximum requests per window */
	maxRequests: number;
	/** Cleanup interval in milliseconds */
	cleanupIntervalMs?: number;
}

/**
 * Request tracking record
 */
interface RateLimitRecord {
	/** Number of requests in current window */
	count: number;
	/** Timestamp when window resets */
	resetAt: number;
	/** Number of consecutive violations */
	violations: number;
}

/**
 * General-purpose rate limiter using sliding window algorithm
 *
 * @deprecated Use RateLimiterService from rate-limiter-effect.ts instead
 *
 * Default: 100 requests per minute per origin
 *
 * @example
 * const limiter = new RateLimiter();
 *
 * // Check if request is allowed
 * limiter.checkLimit('https://example.com');
 * // Throws if rate limit exceeded
 */
export class RateLimiter {
	private requestCounts = new Map<string, RateLimitRecord>();
	private cleanupTimer: ReturnType<typeof setInterval> | null = null;

	constructor(
		private config: RateLimiterConfig = {
			windowMs: 60000, // 1 minute
			maxRequests: 100, // 100 requests per minute
			cleanupIntervalMs: 300000 // Cleanup every 5 minutes
		}
	) {
		// Start periodic cleanup
		if (config.cleanupIntervalMs) {
			this.cleanupTimer = setInterval(() => {
				this.cleanup();
			}, config.cleanupIntervalMs);
		}
	}

	/**
   * Check if a request from the given origin is allowed
   *
   * @param origin - The origin making the request
   * @throws {SerializedKeetaError} If rate limit exceeded
   */
	checkLimit(origin: string): void {
		const now = Date.now();
		const record = this.requestCounts.get(origin);

		// First request or window expired
		if (!record || now > record.resetAt) {
			this.requestCounts.set(origin, {
				count: 1,
				resetAt: now + this.config.windowMs,
				violations: 0
			});
			return;
		}

		// Check if limit exceeded
		if (record.count >= this.config.maxRequests) {
			record.violations++;

			// Exponential backoff for repeated violations
			const backoffMs = Math.min(
				this.config.windowMs * Math.pow(2, record.violations - 1),
				3600000 // Max 1 hour
			);

			record.resetAt = now + backoffMs;

			throw (makeSerializedError(
				KETA_ERROR_CODES.RATE_LIMITED,
				`Rate limit exceeded. Too many requests. Please try again in ${Math.ceil(backoffMs / 1000)} seconds.`
			));
		}

		// Increment counter
		record.count++;
		record.violations = 0; // Reset violations on successful request
	}

	/**
   * Get current usage statistics for an origin
   *
   * @param origin - The origin to check
   * @returns Usage statistics or null if no record exists
   */
	getUsage(origin: string): { count: number; limit: number; resetAt: number } | null {
		const record = this.requestCounts.get(origin);
		if (!record) { return (null); }

		return ({
			count: record.count,
			limit: this.config.maxRequests,
			resetAt: record.resetAt
		});
	}

	/**
   * Manually reset rate limit for an origin (for testing or admin purposes)
   *
   * @param origin - The origin to reset
   */
	reset(origin: string): void {
		this.requestCounts.delete(origin);
	}

	/**
   * Clean up expired records
   */
	cleanup(): void {
		const now = Date.now();
		for (const [origin, record] of this.requestCounts.entries()) {
			if (now > record.resetAt && record.count === 0) {
				this.requestCounts.delete(origin);
			}
		}
	}

	/**
   * Stop the cleanup timer and clear storage
   */
	destroy(): void {
		if (this.cleanupTimer) {
			clearInterval(this.cleanupTimer);
			this.cleanupTimer = null;
		}
		this.requestCounts.clear();
	}
}

// ============================================================================
// Balance Query Throttler
// ============================================================================

/**
 * Throttles balance queries to prevent polling abuse
 *
 * @deprecated Use BalanceQueryThrottlerService from rate-limiter-effect.ts instead
 *
 * Default: 1 query per second per origin
 *
 * @example
 * const throttler = new BalanceQueryThrottler();
 *
 * const result = throttler.checkLimit('https://example.com');
 * // result.allowed will be false if queried too recently
 */
export class BalanceQueryThrottler {
	private lastQuery = new Map<string, number>();

	constructor(
		private minIntervalMs = 1000 // 1 second between queries
	) { }

	/**
   * Check if a balance query is allowed
   *
   * @param origin - The origin making the request
   * @returns Result indicating if the request is allowed and remaining wait time
   */
	checkLimit(origin: string): { allowed: boolean; waitTimeMs: number } {
		const now = Date.now();
		const last = this.lastQuery.get(origin);

		if (last && now - last < this.minIntervalMs) {
			return ({
				allowed: false,
				waitTimeMs: this.minIntervalMs - (now - last)
			});
		}

		this.lastQuery.set(origin, now);

		return ({
			allowed: true,
			waitTimeMs: 0
		});
	}

	/**
   * Get time until next query is allowed
   *
   * @param origin - The origin to check
   * @returns Milliseconds until next query allowed, or 0 if allowed now
   */
	getWaitTime(origin: string): number {
		const now = Date.now();
		const last = this.lastQuery.get(origin);

		if (!last) { return (0); }

		const elapsed = now - last;
		if (elapsed >= this.minIntervalMs) { return (0); }

		return (this.minIntervalMs - elapsed);
	}

	/**
   * Reset throttle for an origin
   *
   * @param origin - The origin to reset
   */
	reset(origin: string): void {
		this.lastQuery.delete(origin);
	}

	/**
   * Clean up old entries
   */
	cleanup(): void {
		const now = Date.now();
		for (const [origin, timestamp] of this.lastQuery.entries()) {
			if (now - timestamp > this.minIntervalMs * 100) {
				this.lastQuery.delete(origin);
			}
		}
	}
}

// ============================================================================
// Pending Request Queue Limiter
// ============================================================================

/**
 * Limits the number of pending requests per origin
 *
 * @deprecated Use PendingRequestLimiterService from rate-limiter-effect.ts instead
 *
 * Default: 10 pending requests per origin
 *
 * @example
 * const limiter = new PendingRequestLimiter();
 *
 * limiter.checkLimit('https://example.com', 5);
 * // Throws if current count exceeds limit
 */
export class PendingRequestLimiter {
	constructor(
		private maxPendingPerOrigin = 10
	) { }

	/**
   * Check if adding another pending request is allowed
   *
   * @param origin - The origin making the request
   * @param currentCount - Current number of pending requests for this origin
   * @throws {SerializedKeetaError} If limit exceeded
   */
	checkLimit(origin: string, currentCount: number): void {
		if (currentCount >= this.maxPendingPerOrigin) {
			throw (makeSerializedError(
				KETA_ERROR_CODES.RATE_LIMITED,
				`Too many pending requests for ${origin}. Please complete or cancel existing requests before submitting more. (Max: ${this.maxPendingPerOrigin}, Current: ${currentCount})`
			));
		}
	}

	/**
   * Get the configured limit
   */
	getLimit(): number {
		return (this.maxPendingPerOrigin);
	}
}

// ============================================================================
// Sliding Window Counter
// ============================================================================

/**
 * Sliding window rate limiter for more precise rate limiting
 *
 * @deprecated Use SlidingWindowLimiterService from rate-limiter-effect.ts instead
 *
 * Uses a sliding log approach for accurate request tracking
 *
 * @example
 * const limiter = new SlidingWindowLimiter({
 *   windowMs: 60000,
 *   maxRequests: 10
 * });
 *
 * limiter.allowRequest('https://example.com');
 * // Returns true if allowed, false if rate limited
 */
export class SlidingWindowLimiter {
	private requestLog = new Map<string, number[]>();

	constructor(
		private config: {
			windowMs: number;
			maxRequests: number;
		}
	) { }

	/**
   * Check if request is allowed and record it if so
   *
   * @param origin - The origin making the request
   * @returns true if allowed, false if rate limited
   */
	allowRequest(origin: string): boolean {
		const now = Date.now();
		const windowStart = now - this.config.windowMs;

		// Get existing request log
		let log = this.requestLog.get(origin) ?? [];

		// Remove requests outside the window
		log = log.filter(timestamp => timestamp > windowStart);

		// Check if limit exceeded
		if (log.length >= this.config.maxRequests) {
			return (false);
		}

		// Record this request
		log.push(now);
		this.requestLog.set(origin, log);

		return (true);
	}

	/**
   * Get number of requests in current window
   *
   * @param origin - The origin to check
   * @returns Number of requests in current window
   */
	getRequestCount(origin: string): number {
		const now = Date.now();
		const windowStart = now - this.config.windowMs;
		const log = this.requestLog.get(origin) ?? [];

		return (log.filter(timestamp => timestamp > windowStart).length);
	}

	/**
   * Clean up old request logs
   */
	cleanup(): void {
		const now = Date.now();
		const cutoff = now - this.config.windowMs;

		for (const [origin, log] of this.requestLog.entries()) {
			const filtered = log.filter(timestamp => timestamp > cutoff);

			if (filtered.length === 0) {
				this.requestLog.delete(origin);
			} else {
				this.requestLog.set(origin, filtered);
			}
		}
	}

	/**
   * Reset rate limit for an origin
   *
   * @param origin - The origin to reset
   */
	reset(origin: string): void {
		this.requestLog.delete(origin);
	}
}

// ============================================================================
// Combined Rate Limiter
// ============================================================================

/**
 * Combines multiple rate limiting strategies
 *
 * @deprecated Use CombinedRateLimiterService from rate-limiter-effect.ts instead
 *
 * Provides:
 * - General API rate limiting (100 req/min)
 * - Balance query throttling (1 req/sec)
 * - Pending request queue limiting (10 concurrent)
 *
 * @example
 * const limiter = new CombinedRateLimiter();
 *
 * // Check API rate limit
 * limiter.checkApiLimit('https://example.com');
 *
 * // Check balance query throttle
 * const balanceResult = limiter.checkBalanceQuery('https://example.com');
 * if (!balanceResult.allowed) {
 *   // handle throttled request
 * }
 *
 * // Check pending request queue
 * limiter.checkPendingRequests('https://example.com', 5);
 */
export class CombinedRateLimiter {
	private apiLimiter: RateLimiter;
	private balanceThrottler: BalanceQueryThrottler;
	private pendingLimiter: PendingRequestLimiter;

	constructor(config?: {
		apiLimit?: RateLimiterConfig;
		balanceIntervalMs?: number;
		maxPendingRequests?: number;
	}) {
		this.apiLimiter = new RateLimiter(config?.apiLimit);
		this.balanceThrottler = new BalanceQueryThrottler(config?.balanceIntervalMs);
		this.pendingLimiter = new PendingRequestLimiter(config?.maxPendingRequests);
	}

	/**
   * Check API rate limit
   */
	checkApiLimit(origin: string): void {
		this.apiLimiter.checkLimit(origin);
	}

	/**
   * Check balance query throttle
   *
   * @returns Result indicating if the request is allowed and remaining wait time
   */
	checkBalanceQuery(origin: string): { allowed: boolean; waitTimeMs: number } {
		return (this.balanceThrottler.checkLimit(origin));
	}

	/**
   * Check pending request queue limit
   */
	checkPendingRequests(origin: string, currentCount: number): void {
		this.pendingLimiter.checkLimit(origin, currentCount);
	}

	/**
   * Get API usage statistics
   */
	getApiUsage(origin: string) {
		return (this.apiLimiter.getUsage(origin));
	}

	/**
   * Get balance query wait time
   */
	getBalanceWaitTime(origin: string): number {
		return (this.balanceThrottler.getWaitTime(origin));
	}

	/**
   * Reset all limits for an origin
   */
	resetAll(origin: string): void {
		this.apiLimiter.reset(origin);
		this.balanceThrottler.reset(origin);
	}

	/**
   * Clean up all limiters
   */
	cleanup(): void {
		this.apiLimiter.cleanup();
		this.balanceThrottler.cleanup();
	}

	/**
	* Destroy and clean up resources
	*/
	destroy(): void {
		this.apiLimiter.destroy();
	}
}

// ============================================================================
// Effect-TS Exports (for backward compatibility)
// ============================================================================

export type { RateLimiterService } from './rate-limiter-effect';
export { RateLimiterServiceTag, makeRateLimiterService, makeRateLimiterLayer } from './rate-limiter-effect';

export type { BalanceQueryThrottlerService } from './rate-limiter-effect';
export { BalanceQueryThrottlerServiceTag, makeBalanceQueryThrottlerService, makeBalanceQueryThrottlerLayer } from './rate-limiter-effect';

export type { PendingRequestLimiterService } from './rate-limiter-effect';
export { PendingRequestLimiterServiceTag, makePendingRequestLimiterService, makePendingRequestLimiterLayer } from './rate-limiter-effect';

export type { SlidingWindowLimiterService } from './rate-limiter-effect';
export { SlidingWindowLimiterServiceTag, makeSlidingWindowLimiterService, makeSlidingWindowLimiterLayer } from './rate-limiter-effect';

export type { CombinedRateLimiterService } from './rate-limiter-effect';
export { CombinedRateLimiterServiceTag, makeCombinedRateLimiterService, makeCombinedRateLimiterLayer } from './rate-limiter-effect';
