import { describe, it, expect } from 'vitest';
import { createDistributionFormSchema, createDistributionSubmissionSchema } from '~/lib/validation/distribution';

describe('distribution validation schemas', () => {
	it('parses a valid form payload and trims/coerces fields', () => {
		const schema = createDistributionFormSchema({
			decimalPlaces: 2,
			fieldType: 'decimalPlaces'
		});

		const parsed = schema.parse({
			recipient: '  abcDEF_123  ',
			amount: '1,234.50'
		});

		expect(parsed.recipient).toBe('abcDEF_123');
		expect(parsed.amount).toBe(123450n);
	});

	it('rejects invalid recipient characters and enforces length', () => {
		const schema = createDistributionFormSchema({
			decimalPlaces: 0,
			fieldType: 'decimalPlaces'
		});

		expect(() => schema.parse({ recipient: 'a b', amount: '1' })).toThrow('Recipient address contains invalid characters');
		expect(() => schema.parse({ recipient: 'a'.repeat(129), amount: '1' })).toThrow('Recipient address is too long');
	});

	it('rejects invalid amount format and non-positive values', () => {
		const schema = createDistributionFormSchema({
			decimalPlaces: 0,
			fieldType: 'decimalPlaces'
		});

		expect(() => schema.parse({ recipient: 'abc', amount: 'not-a-number' })).toThrow('Enter a valid amount.');
		expect(() => schema.parse({ recipient: 'abc', amount: '0' })).toThrow('Amount must be greater than 0');
	});

	it('enforces maxAmount with formatted error message (form schema)', () => {
		const schema = createDistributionFormSchema({
			decimalPlaces: 0,
			fieldType: 'decimalPlaces',
			maxAmount: 10n,
			formatMaxAmount: (value) => `${value.toString()} TOK`,
			maxAmountMessage: (formatted) => `Too big: ${formatted}`
		});

		expect(() => schema.parse({ recipient: 'abc', amount: '11' })).toThrow('Too big: 10 TOK');
	});

	it('uses optional addressValidator and reports invalid addresses', () => {
		const schema = createDistributionFormSchema({
			decimalPlaces: 0,
			fieldType: 'decimalPlaces',
			addressValidator: (value) => {
				if (value !== 'good') {
					throw(new Error('bad'));
				}
			}
		});

		expect(() => schema.parse({ recipient: 'bad', amount: '1' })).toThrow('Enter a valid Keeta address.');
		expect(schema.parse({ recipient: 'good', amount: '1' }).recipient).toBe('good');
	});

	it('validates submission payload (bigint amount) and maxAmount', () => {
		const schema = createDistributionSubmissionSchema({
			maxAmount: 5n
		});

		expect(schema.parse({ recipient: 'abc', amount: 5n }).amount).toBe(5n);
		expect(() => schema.parse({ recipient: 'abc', amount: 0n })).toThrow('Amount must be greater than 0');
		expect(() => schema.parse({ recipient: 'abc', amount: 6n })).toThrow('Amount cannot exceed 5');
	});
});
