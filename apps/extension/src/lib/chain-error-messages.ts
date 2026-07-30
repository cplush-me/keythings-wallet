/**
 * Human-readable renderings of the chain errors users actually hit.
 *
 * The SDK surfaces these as internal diagnostics — "Resulting balance becomes
 * negative at one+ point(s) during this transaction for account/token
 * keeta_aabu…/keeta_anqd…: change -49280000000000000" — which tells a user
 * nothing about what to do next.
 */

const messageOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);

/**
 * The account cannot cover the operation, almost always the network fee.
 *
 * The SDK phrases this as a balance going negative partway through the
 * transaction rather than as insufficient funds.
 */
export const isInsufficientBalanceError = (error: unknown): boolean =>
	messageOf(error).includes('Resulting balance becomes negative');

/**
 * A friendlier message for a known chain error, or null when the error is not
 * one this module recognises — in which case callers should keep their own
 * wording rather than inventing one.
 */
export const describeChainError = (error: unknown): string | null => {
	if (isInsufficientBalanceError(error)) {
		return ('Insufficient balance to cover the network fee for this operation. Add funds and try again.');
	}
	return (null);
};
