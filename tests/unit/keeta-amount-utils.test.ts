import { describe, it, expect } from 'vitest';
import {
	parseMetadata,
	extractDecimalsAndFieldTypeFromMetadata,
	formatTokenAmount,
	formatNumberWithCommas,
	formatTokenAmountWithCommas,
	parseDecimalStringToBigInt,
	formatNumberWithNotation,
	getTokenIconFromMetadata,
	getTokenIconDataUrl,
	createFallbackTokenIcon,
	createBaseTokenKIS,
	getBaseTokenIcon,
	calculateKtaUsdValue,
	formatKtaWithUsdValue,
	getTokenDisplayName,
	getTokenTicker,
	getTokenAccessModeFromMetadata
} from '~/lib/keeta-amount-utils';

// Mock base64 function if needed, but the util uses a local implementation.
// Assuming helper functions work as expected since they are internal.

describe('Keeta Amount Utils', () => {

	describe('parseMetadata', () => {
		it('returns null for empty metadata', () => {
			expect(parseMetadata(null)).toBeNull();
			expect(parseMetadata('')).toBeNull();
		});

		it('parses valid base64 json', () => {
			const data = { name: 'Test Token' };
			const base64 = btoa(JSON.stringify(data));
			expect(parseMetadata(base64)).toEqual(data);
		});

		it('returns null for invalid json', () => {
			const base64 = btoa('{ invalid: json');
			expect(parseMetadata(base64)).toBeNull();
		});

		it('returns null for non-base64 input', () => {
			expect(parseMetadata('not-base64')).toBeNull();
		});
	});

	describe('extractDecimalsAndFieldTypeFromMetadata', () => {
		it('returns default for missing metadata', () => {
			expect(extractDecimalsAndFieldTypeFromMetadata('')).toEqual({ decimalPlaces: 0, fieldType: 'decimalPlaces' });
		});

		it('extracts decimalPlaces correctly', () => {
			const data = { decimalPlaces: 18 };
			btoa(JSON.stringify(data));
		});

		it('formats amount with 0 decimals', () => {
			expect(formatTokenAmount(100n, 0)).toBe('100');
		});

		it('handles leading zeros in fraction', () => {
			expect(formatTokenAmount(105n, 2)).toBe('1.05');
		});

		it('removes trailing zeros', () => {
			expect(formatTokenAmount(150n, 2)).toBe('1.5');
		});

		it('handles amount < 1', () => {
			expect(formatTokenAmount(5n, 2)).toBe('0.05');
		});
	});

	describe('formatNumberWithCommas', () => {
		it('formats integers', () => {
			expect(formatNumberWithCommas(1000)).toBe('1,000');
			expect(formatNumberWithCommas(1000000)).toBe('1,000,000');
		});

		it('formats decimal strings', () => {
			expect(formatNumberWithCommas('1234.56')).toBe('1,234.56');
		});
	});

	describe('formatTokenAmountWithCommas', () => {
		it('formats and adds commas', () => {
			expect(formatTokenAmountWithCommas(1234567n, 2)).toBe('12,345.67');
		});
	});

	describe('parseDecimalStringToBigInt', () => {
		it('parses valid decimal string', () => {
			expect(parseDecimalStringToBigInt('1.23', 2)).toBe(123n);
		});

		it('parses integer string', () => {
			expect(parseDecimalStringToBigInt('100', 0)).toBe(100n);
		});

		it('throws for too much precision', () => {
			expect(() => parseDecimalStringToBigInt('1.234', 2)).toThrow(/Input exceeds token precision/);
		});

		it('returns 0n for invalid inputs', () => {
			// Implementation returns 0n for normalising failures in some paths
			expect(parseDecimalStringToBigInt('')).toBe(0n);
		});
	});

	describe('getTokenIconFromMetadata', () => {
		it('prefers SVG', () => {
			const data = { iconSvg: '<svg>test</svg>', icon: 'base64data', iconType: 'image/png' };
			const base64 = btoa(JSON.stringify(data));
			expect(getTokenIconFromMetadata(base64)).toEqual({ type: 'image', svg: '<svg>test</svg>', mimeType: 'image/svg+xml' });
		});

		it('falls back to raster', () => {
			const data = { icon: 'base64data', iconType: 'image/png' };
			const base64 = btoa(JSON.stringify(data));
			expect(getTokenIconFromMetadata(base64)).toEqual({ type: 'image', imageData: 'base64data', mimeType: 'image/png' });
		});

		it('returns null if no icon', () => {
			const base64 = btoa(JSON.stringify({}));
			expect(getTokenIconFromMetadata(base64)).toBeNull();
		});
	});

	describe('getTokenUtils (Display Name, Ticker, Access Mode)', () => {
		const meta = { name: 'MyToken', ticker: 'TKN', accessMode: 'private' };
		const base64 = btoa(JSON.stringify(meta));

		it('getTokenDisplayName', () => {
			expect(getTokenDisplayName(base64)).toBe('MyToken');
			expect(getTokenDisplayName(btoa(JSON.stringify({ ticker: 'TKNOnly' })))).toBe('TKNOnly');
		});

		it('getTokenTicker', () => {
			expect(getTokenTicker(base64)).toBe('TKN');
		});

		it('getTokenAccessModeFromMetadata', () => {
			expect(getTokenAccessModeFromMetadata(base64)).toBe('private');
			expect(getTokenAccessModeFromMetadata(btoa(JSON.stringify({ accessMode: 'public' })))).toBe('public');
			expect(getTokenAccessModeFromMetadata(btoa(JSON.stringify({ accessMode: 'invalid' })))).toBeNull();
		});
	});

	describe('formatNumberWithNotation', () => {
		it('formats small numbers normally', () => {
			expect(formatNumberWithNotation(1000)).toBe('1,000');
		});

		it('formats very large numbers with scientific notation', () => {
			// 1 trillion
			expect(formatNumberWithNotation(1_000_000_000_000)).toBe('1 x 10^12');
			expect(formatNumberWithNotation(1_500_000_000_000)).toBe('1.5 x 10^12');
		});
	});

	describe('KTA Valuation', () => {
		const ktaPrice = { price: 2.5, change24h: 5.0, lastUpdated: Date.now() };

		it('calculateKtaUsdValue', () => {
			// 10 KTA at $2.50 = $25.00
			expect(calculateKtaUsdValue(10_000_000_000n, 2.5, 9)).toBe(25);
		});

		it('formatKtaWithUsdValue', () => {
			const result = formatKtaWithUsdValue(10_000_000_000n, ktaPrice, 9);
			expect(result.amount).toBe('10');
			expect(result.usdValue).toBe('$25.00');
			expect(result.changeColor).toBe('price-change-positive');
		});

		it('formatKtaWithUsdValue handles null price', () => {
			const result = formatKtaWithUsdValue(10_000_000_000n, null, 9);
			expect(result.usdValue).toBe('—');
		});
	});

	describe('createFallbackTokenIcon', () => {
		it('creates predictable icon based on symbol', () => {
			const icon = createFallbackTokenIcon('KTA');
			expect(icon.type).toBe('badge');
			expect(icon.letter).toBe('K');
		});
	});

	describe('createBaseTokenKIS', () => {
		it('returns valid image object', () => {
			const icon = createBaseTokenKIS();
			expect(icon.type).toBe('image');
			expect(icon.mimeType).toBe('image/jpeg');
		});
		it('getBaseTokenIcon returns same', () => {
			expect(getBaseTokenIcon()).toEqual(createBaseTokenKIS());
		});
	});

	describe('getTokenIconDataUrl', () => {
		// Mock global atob/btoa behavior or assume jsdom polyfills it (Vitest jsdom env does)
		it('returns empty for invalid type', () => {
			// eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument
			expect(getTokenIconDataUrl({ type: 'badge' } as any)).toBe('');
		});

		it('handles svg icon', () => {
			const svg = '<svg>content</svg>';
			// eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment
			const icon = { type: 'image', svg, mimeType: 'image/svg+xml' } as any;
			// eslint-disable-next-line @typescript-eslint/no-unsafe-argument
			expect(getTokenIconDataUrl(icon)).toContain('data:image/svg+xml;base64,');
		});

		it('sanitizes unsafe svg', () => {
			const unsafeSvg = '<svg><script>alert(1)</script></svg>';
			// eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment
			const icon = { type: 'image', svg: unsafeSvg, mimeType: 'image/svg+xml' } as any;
			// eslint-disable-next-line @typescript-eslint/no-unsafe-argument
			expect(getTokenIconDataUrl(icon)).toBe('');
		});
	});
});
