import { describe, it, expect, vi, beforeEach } from 'vitest';

const recoverMock = vi.hoisted(() => vi.fn<(client: unknown) => Promise<void>>());

vi.mock('~/lib/keeta-sdk-service', () => ({
	recoverFromVotingConflict: recoverMock
}));

vi.mock('~/lib/secure-logger', () => ({
	secureLogger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }
}));

const { isVotingConflictError, withVotingConflictRecovery } = await import('~/lib/voting-conflict');

/** The message the representative actually returns, trimmed of its vote dump. */
const CONFLICT_MESSAGE =
	'We cannot vote for this block (hash=EF2EF566), we have an existing vote for a successor (previous votes = [...])';

// The helper only forwards this to recoverFromVotingConflict, which is mocked.
const client = {} as never;

beforeEach(() => {
	recoverMock.mockReset();
	recoverMock.mockResolvedValue(undefined);
});

describe('isVotingConflictError', () => {
	it('recognises the representative message', () => {
		expect(isVotingConflictError(new Error(CONFLICT_MESSAGE))).toBe(true);
	});

	it('recognises the other phrasing, and plain strings', () => {
		expect(isVotingConflictError('cannot vote for this block')).toBe(true);
	});

	it('does not match unrelated failures', () => {
		expect(isVotingConflictError(new Error('Insufficient balance'))).toBe(false);
		expect(isVotingConflictError(undefined)).toBe(false);
	});
});

describe('withVotingConflictRecovery', () => {
	it('passes the result straight through when nothing conflicts', async () => {
		const attempt = vi.fn().mockResolvedValue('ok');

		await expect(withVotingConflictRecovery(client, attempt)).resolves.toBe('ok');
		expect(attempt).toHaveBeenCalledTimes(1);
		expect(recoverMock).not.toHaveBeenCalled();
	});

	it('resyncs and rebuilds after a conflict, then succeeds', async () => {
		const attempt = vi
			.fn()
			.mockRejectedValueOnce(new Error(CONFLICT_MESSAGE))
			.mockResolvedValueOnce('ok');

		await expect(withVotingConflictRecovery(client, attempt)).resolves.toBe('ok');

		// Called again — that re-entry is what rebuilds the builder against the
		// refreshed head. Reusing the old one would hit the same conflict.
		expect(attempt).toHaveBeenCalledTimes(2);
		expect(recoverMock).toHaveBeenCalledTimes(1);
	});

	it('recovers before retrying, not after', async () => {
		const order: string[] = [];
		recoverMock.mockImplementation(async () => {
			order.push('recover');
		});
		const attempt = vi.fn().mockImplementation(async () => {
			order.push('attempt');
			if (order.filter((entry) => entry === 'attempt').length === 1) {
				throw (new Error(CONFLICT_MESSAGE));
			}
			return ('ok');
		});

		await withVotingConflictRecovery(client, attempt);

		expect(order).toEqual(['attempt', 'recover', 'attempt']);
	});

	it('does not retry or recover for an unrelated error', async () => {
		const failure = new Error('Insufficient balance');
		const attempt = vi.fn().mockRejectedValue(failure);

		await expect(withVotingConflictRecovery(client, attempt)).rejects.toThrow(failure);
		expect(attempt).toHaveBeenCalledTimes(1);
		expect(recoverMock).not.toHaveBeenCalled();
	});

	it('retries only once, reporting a settling network', async () => {
		const attempt = vi.fn().mockRejectedValue(new Error(CONFLICT_MESSAGE));

		await expect(withVotingConflictRecovery(client, attempt)).rejects.toThrow(
			/still settling a previous transaction/
		);
		expect(attempt).toHaveBeenCalledTimes(2);
	});

	it('surfaces a non-conflict failure from the retry as-is', async () => {
		const attempt = vi
			.fn()
			.mockRejectedValueOnce(new Error(CONFLICT_MESSAGE))
			.mockRejectedValueOnce(new Error('Insufficient balance'));

		await expect(withVotingConflictRecovery(client, attempt)).rejects.toThrow('Insufficient balance');
	});
});
