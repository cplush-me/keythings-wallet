import { describe, it, expect, beforeEach, vi } from 'vitest';
import { scheduleChunks, useIdleTasks } from '~/lib/use-idle-tasks';

describe('use-idle-tasks', () => {
	beforeEach(() => {
		// vi.unstubAllGlobals() not available in this Vitest version
		vi.useRealTimers();
	});

	it('scheduleChunks uses requestIdleCallback when available', async () => {
		const ric = vi.fn((cb: (deadline: IdleDeadline) => void) => {
			cb({
				didTimeout: false,
				timeRemaining: () => 100
			});
			return (0);
		});

		Object.defineProperty(globalThis, 'requestIdleCallback', { value: ric, writable: true, configurable: true });

		const results = await scheduleChunks([1, 2, 3, 4], 2, (chunk) => chunk.reduce((a, b) => a + b, 0), {
			timeout: 10
		});

		expect(results).toEqual([3, 7]);
		expect(ric).toHaveBeenCalled();
	});

	it('scheduleChunks falls back to setTimeout when requestIdleCallback is unavailable', async () => {
		Object.defineProperty(globalThis, 'requestIdleCallback', { value: undefined, writable: true, configurable: true });
		vi.useFakeTimers();

		const promise = scheduleChunks([1, 2, 3], 1, (chunk) => chunk[0]);
		vi.runAllTimers();
		await new Promise(resolve => setTimeout(resolve, 0));

		await expect(promise).resolves.toEqual([1, 2, 3]);
	});

	it('scheduleChunks rejects when processor throws', async () => {
		Object.defineProperty(globalThis, 'requestIdleCallback', { value: undefined, writable: true, configurable: true });
		vi.useFakeTimers();

		const promise = scheduleChunks([1], 1, () => {
			throw (new Error('boom'));
		});
		const assertion = expect(promise).rejects.toThrow('boom');
		vi.runAllTimers();
		await new Promise(resolve => setTimeout(resolve, 0));
		await assertion;
	});

	it('useIdleTasks schedules tasks via requestIdleCallback and resolves the result', async () => {
		const ric = vi.fn((cb: (deadline: IdleDeadline) => void) => {
			cb({
				didTimeout: false,
				timeRemaining: () => 100
			});
			return (0);
		});

		Object.defineProperty(globalThis, 'requestIdleCallback', { value: ric, writable: true, configurable: true });

		const { scheduleTask } = useIdleTasks();
		await expect(scheduleTask(() => 42)).resolves.toBe(42);
		expect(ric).toHaveBeenCalled();
	});

	it('useIdleTasks retries when no time remains', async () => {
		let calls = 0;
		const ric = vi.fn((cb: (deadline: IdleDeadline) => void) => {
			calls += 1;
			if (calls === 1) {
				cb({ didTimeout: false, timeRemaining: () => 0 });
			} else {
				cb({ didTimeout: false, timeRemaining: () => 100 });
			}
			return (0);
		});

		Object.defineProperty(globalThis, 'requestIdleCallback', { value: ric, writable: true, configurable: true });

		const { scheduleTask } = useIdleTasks();
		await expect(scheduleTask(() => 'ok')).resolves.toBe('ok');
		expect(calls).toBeGreaterThanOrEqual(2);
	});
});
