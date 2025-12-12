import { describe, it, expect } from 'vitest';
import {
	parseDecimalStringToBigInt,
	tokenAmountToNumber,
	calculateUsdValue,
	isValidDecimalAmount
} from '../../src/amount/parse';

describe('Amount Parsing', () => {
	describe('parseDecimalStringToBigInt', () => {
		it('parses basic decimals', () => {
			expect(parseDecimalStringToBigInt('1.0', 6)).toBe(1000000n);
			expect(parseDecimalStringToBigInt('0.5', 6)).toBe(500000n);
		});

		it('handles integers', () => {
			expect(parseDecimalStringToBigInt('100', 6)).toBe(100000000n);
		});

		it('handles commas', () => {
			expect(parseDecimalStringToBigInt('1,000.5', 6)).toBe(1000500000n);
		});

		it('handles precision truncation/error', () => {
			// Implementation throws on overflow of precision usually
			expect(() => parseDecimalStringToBigInt('1.0000001', 6)).toThrow();
		});

		it('handles zero decimals', () => {
			expect(parseDecimalStringToBigInt('100', 0)).toBe(100n);
		});

		it('returns 0n for invalid inputs (via internal normalize)', () => {
			// Testing lines 17, 22, 32, 82 indirectly
			expect(parseDecimalStringToBigInt('')).toBe(0n);
			expect(parseDecimalStringToBigInt('   ')).toBe(0n);
			expect(parseDecimalStringToBigInt('-')).toBe(0n);
			expect(parseDecimalStringToBigInt('+')).toBe(0n);
		});
	});

	describe('tokenAmountToNumber', () => {
		it('converts bigint to number', () => {
			expect(tokenAmountToNumber(1000000n, 6)).toBe(1.0);
			expect(tokenAmountToNumber(500000n, 6)).toBe(0.5);
		});
	});

	describe('calculateUsdValue', () => {
		it('calculates value properly', () => {
			expect(calculateUsdValue(1000000n, 2.5, 6)).toBe(2.5); // 1.0 * 2.5
			expect(calculateUsdValue(2000000n, 10, 6)).toBe(20);
		});
	});

	describe('isValidDecimalAmount', () => {
		it('validates formats', () => {
			expect(isValidDecimalAmount('1.0')).toBe(true);
			expect(isValidDecimalAmount('1,000')).toBe(true);
			expect(isValidDecimalAmount('abc')).toBe(false);
			expect(isValidDecimalAmount('1.2.3')).toBe(false);
			expect(isValidDecimalAmount('.')).toBe(false); // empty parts
		});
	});


});
