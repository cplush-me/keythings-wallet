import { describe, it, expect, beforeEach, vi } from 'vitest';
import { scheduleChunks, useIdleTasks } from '~/lib/use-idle-tasks';

describe('use-idle-tasks', () => {
	beforeEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	it('scheduleChunks uses requestIdleCallback when available', async () => {
		const ric = vi.fn((cb: (deadline: IdleDeadline) => void) => {
			cb({
				didTimeout: false,
				timeRemaining: () => 100
			} as IdleDeadline);
			return(0);
		});

		vi.stubGlobal('requestIdleCallback', ric);

		const results = await scheduleChunks([1, 2, 3, 4], 2, (chunk) => chunk.reduce((a, b) => a + b, 0), {
			timeout: 10
		});

		expect(results).toEqual([3, 7]);
		expect(ric).toHaveBeenCalled();
	});

	it('scheduleChunks falls back to setTimeout when requestIdleCallback is unavailable', async () => {
		vi.stubGlobal('requestIdleCallback', undefined);
		vi.useFakeTimers();

		const promise = scheduleChunks([1, 2, 3], 1, (chunk) => chunk[0]);
		await vi.runAllTimersAsync();

		await expect(promise).resolves.toEqual([1, 2, 3]);
	});

	it('scheduleChunks rejects when processor throws', async () => {
		vi.stubGlobal('requestIdleCallback', undefined);
		vi.useFakeTimers();

		const promise = scheduleChunks([1], 1, () => {
			throw(new Error('boom'));
		});
		const assertion = expect(promise).rejects.toThrow('boom');
		await vi.runAllTimersAsync();
		await assertion;
	});

	it('useIdleTasks schedules tasks via requestIdleCallback and resolves the result', async () => {
		const ric = vi.fn((cb: (deadline: IdleDeadline) => void) => {
			cb({
				didTimeout: false,
				timeRemaining: () => 100
			} as IdleDeadline);
			return(0);
		});

		vi.stubGlobal('requestIdleCallback', ric);

		const { scheduleTask } = useIdleTasks();
		await expect(scheduleTask(() => 42)).resolves.toBe(42);
		expect(ric).toHaveBeenCalled();
	});

	it('useIdleTasks retries when no time remains', async () => {
		let calls = 0;
		const ric = vi.fn((cb: (deadline: IdleDeadline) => void) => {
			calls += 1;
			if (calls === 1) {
				cb({ didTimeout: false, timeRemaining: () => 0 } as IdleDeadline);
			} else {
				cb({ didTimeout: false, timeRemaining: () => 100 } as IdleDeadline);
			}
			return(0);
		});

		vi.stubGlobal('requestIdleCallback', ric);

		const { scheduleTask } = useIdleTasks();
		await expect(scheduleTask(() => 'ok')).resolves.toBe('ok');
		expect(calls).toBeGreaterThanOrEqual(2);
	});
});
