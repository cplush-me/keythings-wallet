import { describe, it, expect } from 'vitest';
import { getFlagSvg } from '@keetanetwork/currency-info';
import { currencyFlagCode } from '~/popup/components/CountryFlag';

/**
 * The flag shown beside a fiat-backed token is derived from its ticker rather
 * than configured, so the derivation is worth pinning: ISO 4217 builds a
 * currency code from the ISO 3166-1 alpha-2 country code plus a letter for the
 * currency. These are the tickers the Buy flow actually offers.
 */
const OFFERED = {
	USD: 'US',
	CAD: 'CA',
	AED: 'AE',
	GBP: 'GB',
	HKD: 'HK',
	JPY: 'JP',
	MXN: 'MX',
	CNY: 'CN'
} as const;

describe('currencyFlagCode', () => {
	it('maps every offered currency to its issuing country', () => {
		const resolved = Object.fromEntries(
			Object.keys(OFFERED).map((code) => [code, currencyFlagCode(code)])
		);

		expect(resolved).toEqual(OFFERED);
	});

	it('maps the euro to the EU flag rather than a member state', () => {
		expect(currencyFlagCode('EUR')).toBe('EU');
	});

	it('is case- and whitespace-insensitive', () => {
		expect(currencyFlagCode(' usd ')).toBe('US');
	});

	it('returns null for a ticker that is not a currency, so callers can fall back', () => {
		expect(currencyFlagCode('KTA')).toBeNull();
		expect(currencyFlagCode('')).toBeNull();
	});

	it('the derived codes actually resolve to a flag in the package', async () => {
		const svgs = await Promise.all(
			Object.values(OFFERED).map(async (country) => await getFlagSvg(country))
		);

		for (const svg of svgs) {
			expect(svg).toContain('<svg');
		}
	});
});
