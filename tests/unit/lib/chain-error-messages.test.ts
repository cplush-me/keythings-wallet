import { describe, it, expect } from 'vitest';
import { describeChainError, isInsufficientBalanceError } from '~/lib/chain-error-messages';

/** Verbatim from a failed storage creation, addresses shortened. */
const INSUFFICIENT_BALANCE =
	'Resulting balance becomes negative at one+ point(s) during this transaction for account/token keeta_aabuqsoi.../keeta_anqdilpa...: change -49280000000000000';

describe('chain error messages', () => {
	it('recognises the SDK phrasing for insufficient funds', () => {
		expect(isInsufficientBalanceError(new Error(INSUFFICIENT_BALANCE))).toBe(true);
		expect(isInsufficientBalanceError(INSUFFICIENT_BALANCE)).toBe(true);
	});

	it('explains what the user has to do about it', () => {
		const described = describeChainError(new Error(INSUFFICIENT_BALANCE));

		expect(described).toContain('Insufficient balance');
		// The raw diagnostic must not leak through — it is what made the failure
		// unreadable in the first place.
		expect(described).not.toContain('Resulting balance becomes negative');
		expect(described).not.toContain('-49280000000000000');
	});

	it('returns null for errors it does not recognise, so callers keep their own wording', () => {
		expect(describeChainError(new Error('Something else entirely'))).toBeNull();
		expect(isInsufficientBalanceError(new Error('Something else entirely'))).toBe(false);
		expect(describeChainError(undefined)).toBeNull();
	});
});
