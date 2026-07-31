import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('~/lib/secure-logger', () => ({
	secureLogger: {
		warn: vi.fn(),
		debug: vi.fn(),
		error: vi.fn(),
		info: vi.fn()
	}
}));

import { __testing } from '~/lib/use-storage-accounts';
import { secureLogger } from '~/lib/secure-logger';

const row = (address: string) => ({
	address,
	name: `Storage ${address}`,
	supply: 10n,
	distributed: 4n,
	held: 6n
});

/**
 * Validation used to decode the whole array at once, which is all-or-nothing:
 * one storage account with an unexpected shape rejected every other account
 * with it, and Manage Storage then rendered "No storage accounts found" —
 * indistinguishable from genuinely owning none, and logged only at debug.
 */
describe('storage account validation', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('keeps every well-formed row', () => {
		const rows = [row('keeta_one'), row('keeta_two')];

		expect(__testing.validateStorageAccounts(rows)).toHaveLength(2);
	});

	it('drops only the malformed row and keeps the rest', () => {
		// An empty address is what a shape change surfaces as here.
		const rows = [row('keeta_one'), row(''), row('keeta_three')];

		const result = __testing.validateStorageAccounts(rows);

		expect(result).toHaveLength(2);
		expect(result.map((entry) => entry.address)).toStrictEqual(['keeta_one', 'keeta_three']);
	});

	it('reports what it dropped, loudly enough to be seen', () => {
		__testing.validateStorageAccounts([row('keeta_one'), row('')]);

		expect(secureLogger.warn).toHaveBeenCalledWith(
			expect.stringContaining('failed validation'),
			expect.objectContaining({ rejected: 1, kept: 1, total: 2 })
		);
	});

	it('says nothing when every row is fine', () => {
		__testing.validateStorageAccounts([row('keeta_one')]);

		expect(secureLogger.warn).not.toHaveBeenCalled();
	});

	it('returns empty for genuinely empty input without warning', () => {
		expect(__testing.validateStorageAccounts([])).toStrictEqual([]);
		expect(secureLogger.warn).not.toHaveBeenCalled();
	});
});
