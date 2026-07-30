import type * as KeetaNet from '~/lib/platform/keetanet-client';
import { recoverFromVotingConflict } from './keeta-sdk-service';
import { secureLogger } from './secure-logger';

/**
 * A representative refuses to vote when it has already voted for a successor to
 * the block a builder was based on. That means our view of the account chain is
 * stale — not that the operation was invalid — so the fix is to resync and
 * rebuild rather than to surface the raw SDK message.
 */
const VOTING_CONFLICT_MARKERS = [
	'we have an existing vote for a successor',
	'cannot vote for this block'
] as const;

export const isVotingConflictError = (error: unknown): boolean => {
	const message = error instanceof Error ? error.message : String(error);
	return (VOTING_CONFLICT_MARKERS.some((marker) => message.includes(marker)));
};

/**
 * Run `attempt`; on a voting conflict, resync the client and run it once more.
 *
 * `attempt` MUST rebuild whatever it publishes. A builder computed before the
 * resync still references the stale head, so reusing one would hit the same
 * conflict. Retrying cannot double-spend a fee: a block that loses this way was
 * never voted for, so it was never applied.
 *
 * Only one retry — if the chain head moves again immediately, something else is
 * publishing concurrently and looping would not help.
 */
export async function withVotingConflictRecovery<T>(
	client: KeetaNet.UserClient,
	attempt: () => Promise<T>
): Promise<T> {
	try {
		return (await attempt());
	} catch (error) {
		if (!isVotingConflictError(error)) {
			throw (error);
		}

		secureLogger.warn('Voting conflict detected; resyncing the client and retrying once');
		await recoverFromVotingConflict(client);

		try {
			return (await attempt());
		} catch (retryError) {
			if (isVotingConflictError(retryError)) {
				throw (new Error(
					'Network is still settling a previous transaction. Please try again in a few moments.'
				));
			}
			throw (retryError);
		}
	}
}
