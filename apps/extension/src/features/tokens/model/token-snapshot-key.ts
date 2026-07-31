import type { NormalizedBalance } from '~/lib/keeta-provider';

/**
 * Cache key for the dashboard's processed-token snapshot.
 *
 * The snapshot exists to skip expensive metadata reprocessing between effect
 * runs. It was keyed on `account:network` alone, which meant a run that saw
 * fresh balances for the same account early-returned the OLD snapshot — the
 * refetch triggered by a send, the refresh button, the balance poll and the
 * post-transaction invalidation all fetched fresh data that was then thrown
 * away at render time.
 *
 * Keying on the balance content makes the display follow the data:
 *  - balances changed (send, receive, refresh) → key differs → reprocess
 *  - poll returned identical balances → key matches → cheap early return,
 *    no skeleton flash
 *  - account or network switch → key differs via the account part
 *
 * Content, not object identity: react-query's structural sharing keeps the
 * array reference stable only while every element is a plain object, and
 * NormalizedBalance can carry SDK class instances in `tokenAccount`.
 */
export const tokenSnapshotKey = (
	accountKey: string,
	balances: readonly Pick<NormalizedBalance, 'token' | 'balance'>[] | undefined
): string => {
	if (balances === undefined) {
		return (`${accountKey}|unloaded`);
	}
	const fingerprint = balances
		.map((entry) => `${entry.token}=${String(entry.balance)}`)
		.sort()
		.join(',');
	return (`${accountKey}|${fingerprint}`);
};
