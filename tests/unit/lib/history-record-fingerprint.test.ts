import { describe, it, expect } from 'vitest';
import { historyRecordFingerprint } from '~/features/history/model';

/**
 * "I keep losing history" came from deduplication treating distinct records
 * as duplicates. Two mechanisms, both pinned here and in the sync scoping:
 * id-less records fingerprinted as timestamp-type-amount alone (several sends
 * in one block share all three), and fingerprints matched globally across
 * accounts (a transaction appears in both parties' history under one id).
 */
describe('historyRecordFingerprint', () => {
	const ts = 1_753_900_000_000;

	it('uses the record id when present, case-normalised', () => {
		expect(historyRecordFingerprint({ id: 'ABCDef' }, ts)).toBe('abcdef');
	});

	it('separates same-block sends to different recipients', () => {
		const base = { type: 'SEND', amount: '1', block: 'B1' };
		const one = historyRecordFingerprint({ ...base, to: 'keeta_alice' }, ts);
		const two = historyRecordFingerprint({ ...base, to: 'keeta_bob' }, ts);

		expect(two).not.toBe(one);
	});

	it('separates identical transfers in different blocks — the reported loss', () => {
		const base = { type: 'SEND', amount: '1', to: 'keeta_alice' };
		const one = historyRecordFingerprint({ ...base, block: 'B1' }, ts);
		const two = historyRecordFingerprint({ ...base, block: 'B2' }, ts);

		expect(two).not.toBe(one);
	});

	it('separates transfers of different tokens', () => {
		const base = { type: 'SEND', amount: '5', block: 'B1', to: 'keeta_alice' };
		const kta = historyRecordFingerprint({ ...base, token: 'keeta_tokA' }, ts);
		const usd = historyRecordFingerprint({ ...base, token: 'keeta_tokB' }, ts);

		expect(usd).not.toBe(kta);
	});

	it('is stable for the same record seen twice, including address-shaped fields', () => {
		const asObject = { publicKeyString: { get: () => 'KEETA_ALICE' }};
		const one = historyRecordFingerprint({ type: 'SEND', amount: '1', block: 'B1', to: 'keeta_alice' }, ts);
		const two = historyRecordFingerprint({ type: 'SEND', amount: '1', block: 'B1', to: asObject }, ts);

		// String and account-object forms of the same address must agree, or a
		// re-sync would duplicate every row.
		expect(two).toBe(one);
	});
});
