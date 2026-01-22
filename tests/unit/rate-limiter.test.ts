/* eslint-disable @typescript-eslint/no-deprecated */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type {
	RateLimiterConfig
} from '~/lib/rate-limiter';
import {
	RateLimiter,
	BalanceQueryThrottler,
	PendingRequestLimiter,
	SlidingWindowLimiter,
	CombinedRateLimiter
} from '~/lib/rate-limiter';

describe('RateLimiter', () => {
	let limiter: RateLimiter;
	const config: RateLimiterConfig = {
		windowMs: 1000,
		maxRequests: 2,
		cleanupIntervalMs: 0 // Disable auto cleanup for tests
	};

	beforeEach(() => {
		limiter = new RateLimiter(config);
		vi.useFakeTimers();
	});

	afterEach(() => {
		limiter.destroy();
		vi.useRealTimers();
	});

	it('allows requests within limit', () => {
		expect(() => limiter.checkLimit('origin1')).not.toThrow();
		expect(() => limiter.checkLimit('origin1')).not.toThrow();
	});

	it('throws when limit exceeded', () => {
		limiter.checkLimit('origin1');
		limiter.checkLimit('origin1');
		expect(() => limiter.checkLimit('origin1')).toThrow(/Rate limit exceeded/);
	});

	it('resets after window expires', () => {
		limiter.checkLimit('origin1');
		limiter.checkLimit('origin1');

		vi.advanceTimersByTime(1100);

		expect(() => limiter.checkLimit('origin1')).not.toThrow();
	});

	it('tracks origins independently', () => {
		limiter.checkLimit('origin1');
		limiter.checkLimit('origin1');
		expect(() => limiter.checkLimit('origin2')).not.toThrow();
	});

	it('implements exponential backoff', () => {
		// Fill limit
		limiter.checkLimit('origin3');
		limiter.checkLimit('origin3');

		// First violation
		try { limiter.checkLimit('origin3'); } catch { /* expected */ }

		// Default backoff is windowMs * 2^(violations-1) = 1000 * 2^0 = 1000ms
		// Wait 500ms (should still fail)
		vi.advanceTimersByTime(500);
		expect(() => limiter.checkLimit('origin3')).toThrow();

		// The previous check triggered another violation (count=2, violations=2).
		// New backoff = 1000 * 2^(2-1) = 2000ms.
		// ResetAt is now 500 + 2000 = 2500ms.
		// We are at 500ms. We need to reach 2500ms.

		vi.advanceTimersByTime(2100); // 500 + 2100 = 2600ms > 2500ms

		// Reset violates count on success? YES.
		expect(() => limiter.checkLimit('origin3')).not.toThrow();
	});
});

describe('BalanceQueryThrottler', () => {
	let throttler: BalanceQueryThrottler;

	beforeEach(() => {
		throttler = new BalanceQueryThrottler(1000); // 1 sec
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('throttles queries efficiently', () => {
		expect(throttler.checkLimit('origin1').allowed).toBe(true);
		expect(throttler.checkLimit('origin1').allowed).toBe(false);

		vi.advanceTimersByTime(1001);
		expect(throttler.checkLimit('origin1').allowed).toBe(true);
	});

	it('calculates wait time correctly', () => {
		throttler.checkLimit('origin1');
		vi.advanceTimersByTime(500);
		const waitTime = throttler.getWaitTime('origin1');
		expect(waitTime).toBeGreaterThan(0);
		expect(waitTime).toBeLessThanOrEqual(500);
	});
});

describe('PendingRequestLimiter', () => {
	it('limits pending requests', () => {
		const limiter = new PendingRequestLimiter(2);
		expect(() => limiter.checkLimit('origin1', 0)).not.toThrow();
		expect(() => limiter.checkLimit('origin1', 1)).not.toThrow();
		expect(() => limiter.checkLimit('origin1', 2)).toThrow(/Too many pending requests/);
	});
});

describe('SlidingWindowLimiter', () => {
	let limiter: SlidingWindowLimiter;

	beforeEach(() => {
		limiter = new SlidingWindowLimiter({ windowMs: 1000, maxRequests: 2 });
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('allows requests using sliding window', () => {
		expect(limiter.allowRequest('origin1')).toBe(true);
		vi.advanceTimersByTime(500);
		expect(limiter.allowRequest('origin1')).toBe(true);
		expect(limiter.allowRequest('origin1')).toBe(false); // 2 requests in last 1000ms

		vi.advanceTimersByTime(600);
		// Now t=1100. Window limit [100, 1100].
		// First request was at t=0. Second at t=500.
		// t=0 is outside. t=500 is inside. Count is 1.
		expect(limiter.allowRequest('origin1')).toBe(true);
	});
});

describe('CombinedRateLimiter', () => {
	it('initializes sub-limiters correctly', () => {
		const combined = new CombinedRateLimiter();
		expect(combined).toBeDefined();
		// Just verify it doesn't crash on init
		combined.destroy();
	});
});

