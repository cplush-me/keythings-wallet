import { describe, expect, it } from 'vitest';
import { normalizeHistoryTimestamp, safeParseHistoryRecord } from '~/features/history/model/history-types';

describe('safeParseHistoryRecord', () => {
	it('accepts valid records and strips unknown fields', () => {
		const parsed = safeParseHistoryRecord({
			id: 'tx1',
			timestamp: '12345',
			type: 7,
			amount: '100',
			extra: 'nope'
		});

		expect(parsed.ok).toBe(true);
		if (parsed.ok) {
			expect(parsed.data.id).toBe('tx1');
			expect('extra' in parsed.data).toBe(false);
		}
	});

	it('rejects non-object inputs', () => {
		const parsed = safeParseHistoryRecord(null);
		expect(parsed.ok).toBe(false);
	});
});

describe('normalizeHistoryTimestamp', () => {
	it('normalizes numeric inputs', () => {
		expect(normalizeHistoryTimestamp(1234)).toBe(1234);
		expect(normalizeHistoryTimestamp(1234.9)).toBe(1234);
	});

	it('normalizes string and bigint inputs', () => {
		expect(normalizeHistoryTimestamp(' 5678 ')).toBe(5678);
		expect(normalizeHistoryTimestamp(999n)).toBe(999);
	});

	it('rejects invalid timestamps', () => {
		expect(normalizeHistoryTimestamp('nope')).toBeNull();
		expect(normalizeHistoryTimestamp(0)).toBeNull();
		expect(normalizeHistoryTimestamp(-10)).toBeNull();
	});
});
