import { describe, it, expect } from 'vitest';
import {
	formatTokenAmount,
	formatTokenAmountWithCommas,
	formatNumberWithCommas,
	formatLargeNumber,
	trimTrailingZeros,
	shortenAddress,
	formatCurrency,
	formatPercentage
} from '../../src/amount/format';

describe('Amount Formatting', () => {
	describe('formatTokenAmount', () => {
		it('formats basic amounts correctly', () => {
			expect(formatTokenAmount(1000000n, 6)).toBe('1');
			expect(formatTokenAmount(123456n, 6)).toBe('0.123456');
			expect(formatTokenAmount(123456789n, 6)).toBe('123.456789');
		});

		it('handles zero decimals', () => {
			expect(formatTokenAmount(100n, 0)).toBe('100');
		});

		it('handles zero amount', () => {
			expect(formatTokenAmount(0n, 6)).toBe('0');
		});

		it('trims trailing zeros when specified (implementation detail usually handled by other func)', () => {
			// The base function returns full padding
			expect(formatTokenAmount(100n, 2)).toBe('1');
		});

		it('handles small amounts with high precision', () => {
			expect(formatTokenAmount(1n, 18)).toBe('0.000000000000000001');
		});
	});

	describe('formatTokenAmountWithCommas', () => {
		it('formats with commas and trims zeros', () => {
			expect(formatTokenAmountWithCommas(123456789000000n, 6)).toBe('123,456,789'); // 123456789.000000 -> trimmed
			expect(formatTokenAmountWithCommas(123456789123456n, 6)).toBe('123,456,789.123456');
		});

		it('handles small numbers', () => {
			expect(formatTokenAmountWithCommas(123456n, 6)).toBe('0.123456');
		});
	});

	describe('formatNumberWithCommas', () => {
		it('adds commas to integers', () => {
			expect(formatNumberWithCommas('1000')).toBe('1,000');
			expect(formatNumberWithCommas(1000000)).toBe('1,000,000');
			expect(formatNumberWithCommas(123456789)).toBe('123,456,789');
		});

		it('adds commas to bigints', () => {
			expect(formatNumberWithCommas(1000000000000n)).toBe('1,000,000,000,000');
		});

		it('handles decimals', () => {
			expect(formatNumberWithCommas('1234.5678')).toBe('1,234.5678');
			expect(formatNumberWithCommas(1234.56)).toBe('1,234.56');
		});

		it('ignoes small numbers', () => {
			expect(formatNumberWithCommas(123)).toBe('123');
		});
	});

	describe('formatLargeNumber', () => {
		it('uses scientific notation for > 1T', () => {
			expect(formatLargeNumber(1000000000000n)).toBe('1 x 10^12');
			expect(formatLargeNumber(1500000000000n)).toBe('1.5 x 10^12');
		});

		it('uses regular comma format for < 1T', () => {
			expect(formatLargeNumber(999999999999n)).toBe('999,999,999,999');
		});

		it('handles large number inputs', () => {
			expect(formatLargeNumber(2.5e13)).toBe('2.5 x 10^13');
		});

		it('handles very large BigInts (>MAX_SAFE_INTEGER)', () => {
			const huge = 100000000000000000000n; // 10^20
			expect(formatLargeNumber(huge)).toBe('1 x 10^20');
		});

		it('handles string input', () => {
			expect(formatLargeNumber("1500000000000")).toBe('1.5 x 10^12');
		});
	});

	describe('trimTrailingZeros', () => {
		it('hides unnecessary zeros', () => {
			expect(trimTrailingZeros('1.0000')).toBe('1');
			expect(trimTrailingZeros('1.5000')).toBe('1.5');
			expect(trimTrailingZeros('0.0000')).toBe('0');
		});

		it('leaves non-decimal strings alone', () => {
			expect(trimTrailingZeros('1000')).toBe('1000');
		});
	});

	describe('shortenAddress', () => {
		it('shortens valid address', () => {
			expect(shortenAddress('0x1234567890abcdef1234567890abcdef12345678')).toBe('0x1234...5678');
		});

		it('returns original if too short', () => {
			expect(shortenAddress('short')).toBe('short');
		});

		it('handles custom lengths', () => {
			expect(shortenAddress('0x1234567890abcdef', 4, 4)).toBe('0x12...cdef');
		});
	});

	describe('formatCurrency', () => {
		it('formats USD by default', () => {
			expect(formatCurrency(1234.56)).toBe('$1,234.56');
		});

		it('handles other currencies', () => {
			expect(formatCurrency(1234.56, 'EUR')).toBe('€1,234.56');
		});
	});

	describe('formatPercentage', () => {
		it('formats percentage with sign', () => {
			expect(formatPercentage(5.5)).toBe('+5.50%');
			expect(formatPercentage(-2.3)).toBe('-2.30%');
			expect(formatPercentage(0)).toBe('+0.00%');
		});

		it('supports signed option', () => {
			expect(formatPercentage(5.5, { signed: false })).toBe('5.50%');
		});
	});
});
