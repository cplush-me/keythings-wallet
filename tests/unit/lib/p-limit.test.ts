import { describe, it, expect } from 'vitest';
import { pLimit } from '~/lib/p-limit';

type Deferred = {
	promise: Promise<void>;
	resolve: () => void;
	reject: (error: unknown) => void;
};

const createDeferred = (): Deferred => {
	let resolve!: () => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<void>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return({ promise, resolve, reject });
};

describe('pLimit', () => {
	it('respects concurrency and resolves when all tasks complete', async () => {
		const concurrency = 2;
		const items = ['a', 'b', 'c'] as const;

		let running = 0;
		let maxRunning = 0;

		const deferred = new Map<string, Deferred>();
		for (const item of items) {
			deferred.set(item, createDeferred());
		}

		const run = pLimit(concurrency, [...items], async (item) => {
			running += 1;
			maxRunning = Math.max(maxRunning, running);

			const entry = deferred.get(item);
			if (!entry) {
				throw(new Error('Missing deferred'));
			}
			await entry.promise;

			running -= 1;
		});

		// Let initial tasks start.
		await Promise.resolve();
		expect(maxRunning).toBe(2);

		deferred.get('a')?.resolve();
		await Promise.resolve();
		deferred.get('b')?.resolve();
		await Promise.resolve();
		deferred.get('c')?.resolve();

		await expect(run).resolves.toBeUndefined();
		expect(maxRunning).toBe(concurrency);
	});

	it('aggregates errors and rejects once all tasks have finished', async () => {
		const items = [1, 2, 3];
		const called: number[] = [];

		const run = pLimit(2, items, async (item) => {
			called.push(item);
			if (item === 2) {
				throw(new Error('boom'));
			}
		});

		await expect(run).rejects.toThrow('Failed 1 operations');
		expect(called.sort((a, b) => a - b)).toEqual([1, 2, 3]);
	});
});
