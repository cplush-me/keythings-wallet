import { describe, it, expect, beforeEach } from 'vitest';
import { Country, Currency, getFlagSvg } from '~/lib/shims/currency-info';

describe('currency-info shim', () => {
	beforeEach(() => {
		// Reset any prior allowlist changes
		Currency.allowCurrencies(Currency.allCurrencyCodes);
		Country.allowCountries(Country.allCountryCodes);
	});

	it('builds a deterministic SVG flag for a known country code', async () => {
		const svg = await getFlagSvg('AF');
		expect(svg).toContain('<svg');
		expect(svg).toContain('AF');
	});

	it('throws for invalid country code in getFlagSvg', async () => {
		const module = await import('~/lib/shims/currency-info');
		const fn = Reflect.get(module, 'getFlagSvg');
		if (typeof fn !== 'function') {
			throw(new Error('Expected getFlagSvg export to be a function'));
		}
		await expect(Reflect.apply(fn, undefined, ['ZZ'])).rejects.toThrow('Invalid country code');
	});

	it('normalizes and validates currency codes and ISO numbers', () => {
		expect(Currency.isCurrencyCode('usd')).toBe(true);
		expect(Currency.isCurrencyCode('ZZZ')).toBe(false);

		expect(Currency.isISOCurrencyNumber('840')).toBe(true);
		expect(Currency.isISOCurrencyNumber('999999')).toBe(false);

		expect(Currency.assertCurrencyCode('usd')).toBe('USD');
		expect(() => Currency.assertCurrencyCode('nope')).toThrow('Invalid currency code');
	});

	it('enforces currency allowlist when constructing Currency instances', () => {
		const usd = Currency.assertCurrencyCode('USD');
		const eur = Currency.assertCurrencyCode('EUR');

		Currency.allowCurrencies([usd]);
		expect(() => new Currency(usd)).not.toThrow();
		expect(() => new Currency(eur)).toThrow('Currency code not allowed');
	});

	it('normalizes country codes including long and numeric forms', () => {
		expect(Country.isCountryCode('af')).toBe(true);
		expect(Country.assertCountryCode(4)).toBe('AF');
		expect(Country.isLongCountryCode('AFG')).toBe(true);
		expect(() => Country.assertCountryCode('ZZ')).toThrow('Invalid country code');
	});

	it('finds countries by currency and resolves country currency', async () => {
		const eur = Currency.assertCurrencyCode('EUR');
		const countries = Country.findByCurrencyCode(eur);
		expect(countries.length).toBeGreaterThan(0);

		const first = countries[0];
		const currency = first.currency;
		expect(currency.code).toBe(eur);

		const flag = await first.getFlag();
		expect(flag).toContain('<svg');

		const json = first.toJSON();
		expect(typeof json.name).toBe('string');
		expect(typeof json.code).toBe('string');
	});

	it('provides country list for a currency', () => {
		const currency = new Currency(Currency.assertCurrencyCode('USD'));
		const countryEntries = currency.country;
		expect(countryEntries.length).toBeGreaterThan(0);
		expect(countryEntries[0].code.length).toBe(2);
		expect(countryEntries[0].toJSON().code).toBe(countryEntries[0].code);
	});
});
