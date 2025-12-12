import { describe, it, expect } from 'vitest';
import {
	parseTokenMetadata,
	extractDecimalsFromMetadata,
	getTokenDisplayName,
	getTokenTicker,
	getTokenCurrencyCode,
	getTokenAccessMode
} from '../../src/token/metadata';
import { encodeBase64 } from '../../src/utils/base64';

describe('Token Metadata', () => {
	const sampleMetadata = {
		name: 'Keeta Token',
		ticker: 'KTA',
		decimalPlaces: 8,
		currencyCode: 'USD',
		accessMode: 'public',
		extraNumber: '123' // for coerceNumber check
	};
	// Base64 encode JSON
	const encodedMetadata = encodeBase64(JSON.stringify(sampleMetadata));

	describe('parseTokenMetadata', () => {
		it('parses valid base64 metadata', () => {
			const parsed = parseTokenMetadata(encodedMetadata);
			expect(parsed).toEqual(sampleMetadata);
		});

		it('returns null for invalid base64', () => {
			expect(parseTokenMetadata('invalid-base64')).toBeNull();
		});

		it('returns null for valid base64 but invalid JSON', () => {
			const badJson = encodeBase64('{ key: missing-quote }');
			expect(parseTokenMetadata(badJson)).toBeNull();
		});

		it('returns null for null/undefined input', () => {
			expect(parseTokenMetadata(null)).toBeNull();
			expect(parseTokenMetadata(undefined)).toBeNull();
			expect(parseTokenMetadata('')).toBeNull();
		});
	});

	describe('extractDecimalsFromMetadata', () => {
		it('extracts correctly', () => {
			expect(extractDecimalsFromMetadata(encodedMetadata)).toEqual({ decimalPlaces: 8, fieldType: 'decimalPlaces' });
		});

		it('defaults to 0 if missing', () => {
			const emptyMeta = encodeBase64(JSON.stringify({}));
			expect(extractDecimalsFromMetadata(emptyMeta)).toEqual({ decimalPlaces: 0, fieldType: 'decimalPlaces' });
		});

		it('handles string decimalPlaces via coercion', () => {
			const strDecimals = encodeBase64(JSON.stringify({ decimalPlaces: "18" }));
			expect(extractDecimalsFromMetadata(strDecimals)).toEqual({ decimalPlaces: 18, fieldType: 'decimalPlaces' });
		});

		it('defaults to 0 for invalid string decimals', () => {
			const badDecimals = encodeBase64(JSON.stringify({ decimalPlaces: "abc" }));
			expect(extractDecimalsFromMetadata(badDecimals)).toEqual({ decimalPlaces: 0, fieldType: 'decimalPlaces' });
		});

		it('handles non-finite numbers', () => {
			const badDecimals = encodeBase64(JSON.stringify({ decimalPlaces: Infinity }));
			expect(extractDecimalsFromMetadata(badDecimals)).toEqual({ decimalPlaces: 0, fieldType: 'decimalPlaces' });
		});

		it('handles empty string decimals', () => {
			const badDecimals = encodeBase64(JSON.stringify({ decimalPlaces: "   " }));
			expect(extractDecimalsFromMetadata(badDecimals)).toEqual({ decimalPlaces: 0, fieldType: 'decimalPlaces' });
		});

		it('returns default if metadata unparseable', () => {
			expect(extractDecimalsFromMetadata('invalid-base64')).toEqual({ decimalPlaces: 0, fieldType: 'decimalPlaces' });
		});
	});

	describe('getTokenDisplayName', () => {
		it('prefers name', () => {
			expect(getTokenDisplayName(encodedMetadata)).toBe('Keeta Token');
		});

		it('falls back to ticker', () => {
			const noName = encodeBase64(JSON.stringify({ ticker: 'KTA' }));
			expect(getTokenDisplayName(noName)).toBe('KTA');
		});

		it('returns empty string if null', () => {
			expect(getTokenDisplayName(null)).toBe('');
		});
	});

	describe('getTokenTicker', () => {
		it('extracts ticker', () => {
			expect(getTokenTicker(encodedMetadata)).toBe('KTA');
		});

		it('returns empty if null', () => {
			expect(getTokenTicker(null)).toBe('');
		});

		it('returns empty if parsing fails entirely', () => {
			// 'invalid-base64' causes parseTokenMetadata to return null
			expect(getTokenTicker('invalid-base64')).toBe('');
		});

		it('handles non-string/non-coercible ticker', () => {
			// e.g. object
			const badTicker = encodeBase64(JSON.stringify({ ticker: {}}));
			expect(getTokenTicker(badTicker)).toBe('');
		});

		it('coerces non-string ticker', () => {
			// Though unlikely, coerceString handles numbers
			const numTicker = encodeBase64(JSON.stringify({ ticker: 123 }));
			expect(getTokenTicker(numTicker)).toBe('123');
		});
	});

	describe('getTokenCurrencyCode', () => {
		it('extracts currency', () => {
			expect(getTokenCurrencyCode(encodedMetadata)).toBe('USD');
		});

		it('returns undefined if null', () => {
			expect(getTokenCurrencyCode(null)).toBeUndefined();
		});
	});

	describe('getTokenAccessMode', () => {
		it('extracts access mode', () => {
			expect(getTokenAccessMode(encodedMetadata)).toBe('public');
		});

		it('returns null if null metadata', () => {
			expect(getTokenAccessMode(null)).toBeNull();
		});

		it('returns null if invalid access mode', () => {
			const invalidMode = encodeBase64(JSON.stringify({ accessMode: 'weird' }));
			expect(getTokenAccessMode(invalidMode)).toBeNull();
		});
	});
});
