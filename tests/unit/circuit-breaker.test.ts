/* eslint-disable @typescript-eslint/no-deprecated */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
	CircuitBreaker,
	RequestThrottler,
	EnhancedNetworkErrorHandler
} from '~/lib/circuit-breaker';

describe('CircuitBreaker', () => {
	let breaker: CircuitBreaker;
	const options = {
		failureThreshold: 3,
		recoveryTimeout: 100,
		monitoringPeriod: 1000,
		halfOpenMaxCalls: 1,
		halfOpenSuccessThreshold: 1
	};

	beforeEach(() => {
		breaker = new CircuitBreaker('test-breaker', options);
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('starts closed', () => {
		expect(breaker.getState().isOpen).toBe(false);
		expect(breaker.canExecute()).toBe(true);
	});

	it('opens after threshold failures', () => {
		breaker.onFailure();
		breaker.onFailure();
		expect(breaker.getState().isOpen).toBe(false); // 2/3
		breaker.onFailure();
		expect(breaker.getState().isOpen).toBe(true); // 3/3
		expect(breaker.canExecute()).toBe(false);
	});

	it('allows recovery attempts after timeout', () => {
		breaker.onFailure(); breaker.onFailure(); breaker.onFailure();
		expect(breaker.canExecute()).toBe(false);

		vi.advanceTimersByTime(options.recoveryTimeout + 10);

		expect(breaker.canExecute()).toBe(true);
		expect(breaker.getState().isOpen).toBe(false);
		expect(breaker.getState().failureCount).toBe(0);
	});

	it('closes on success', () => {
		breaker.onFailure(); breaker.onFailure(); breaker.onFailure();
		expect(breaker.getState().isOpen).toBe(true);

		breaker.onSuccess();
		expect(breaker.getState().isOpen).toBe(false);
		expect(breaker.getState().failureCount).toBe(0);
	});

	it('resets state correctly', () => {
		breaker.onFailure();
		breaker.reset();
		expect(breaker.getState().failureCount).toBe(0);
		expect(breaker.getState().isOpen).toBe(false);
	});
});

describe('RequestThrottler', () => {
	it('limits concurrent requests', async () => {
		const throttler = new RequestThrottler(2);

		const task = async () => {
			await new Promise(resolve => setTimeout(resolve, 50));
			return('done');
		};

		const p1 = throttler.execute(task);
		const p2 = throttler.execute(task);
		const p3 = throttler.execute(task);

		// p1 and p2 should run immediately, p3 should wait
		// We can't easily assert internal state without spying or using exposing methods
		// But we can check status
		expect(throttler.getStatus().active).toBeLessThanOrEqual(2);

		await Promise.all([p1, p2, p3]);
		expect(throttler.getStatus().active).toBe(0);
	});
});

describe('EnhancedNetworkErrorHandler', () => {
	it('detects resource exhaustion errors', () => {
		expect(EnhancedNetworkErrorHandler.isResourceExhaustionError(new Error('ERR_INSUFFICIENT_RESOURCES'))).toBe(true);
		expect(EnhancedNetworkErrorHandler.isResourceExhaustionError('429 Too Many Requests')).toBe(true);
		expect(EnhancedNetworkErrorHandler.isResourceExhaustionError(new Error('Random Error'))).toBe(false);
	});

	it('executes protected requests successfully', async () => {
		const result = await EnhancedNetworkErrorHandler.executeWithProtection(
			async () => 'success',
			() => 'fallback'
		);
		expect(result).toBe('success');
	});

	it('uses fallback on resource exhaustion', async () => {
		// Mock a resource exhaustion error
		const exhaustionError = new Error('ERR_INSUFFICIENT_RESOURCES');
		const result = await EnhancedNetworkErrorHandler.executeWithProtection(
			async () => { throw(exhaustionError); },
			() => 'fallback'
		);
		expect(result).toBe('fallback');
	});

	it('propagates normal errors', async () => {
		const normalError = new Error('Normal Error');
		await expect(EnhancedNetworkErrorHandler.executeWithProtection(
			async () => { throw(normalError); },
			() => 'fallback'
		)).rejects.toThrow('Normal Error');
	});
});

