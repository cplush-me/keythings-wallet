import { describe, it, expect } from 'vitest';
import { tokenSnapshotKey } from '~/features/tokens/model/token-snapshot-key';

/**
 * The dashboard's processed-token snapshot was keyed on account alone, so a
 * run that saw fresh balances early-returned the OLD snapshot: sends, the
 * refresh button, the poll and the post-transaction invalidation all fetched
 * fresh data that was then discarded at render time.
 */
describe('tokenSnapshotKey', () => {
	const account = 'keeta_aabu:test';

	it('changes when a balance changes — the bug this exists to prevent', () => {
		const before = tokenSnapshotKey(account, [{ token: 'kta', balance: 10_000n }]);
		const after = tokenSnapshotKey(account, [{ token: 'kta', balance: 9_999n }]);

		expect(after).not.toBe(before);
	});

	it('is stable for identical content in fresh objects — a poll must not flash skeletons', () => {
		const first = tokenSnapshotKey(account, [
			{ token: 'kta', balance: 10n },
			{ token: 'usd', balance: 5n }
		]);
		const second = tokenSnapshotKey(account, [
			{ token: 'usd', balance: 5n },
			{ token: 'kta', balance: 10n }
		]);

		expect(second).toBe(first);
	});

	it('changes when a token appears or disappears', () => {
		const one = tokenSnapshotKey(account, [{ token: 'kta', balance: 10n }]);
		const two = tokenSnapshotKey(account, [
			{ token: 'kta', balance: 10n },
			{ token: 'usd', balance: 1n }
		]);

		expect(two).not.toBe(one);
	});

	it('separates accounts, and unloaded from an empty list', () => {
		expect(tokenSnapshotKey('a:test', [])).not.toBe(tokenSnapshotKey('b:test', []));
		expect(tokenSnapshotKey(account, undefined)).not.toBe(tokenSnapshotKey(account, []));
	});
});
