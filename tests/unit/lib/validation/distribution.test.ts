import { describe, it, expect } from 'vitest';
import { Schema, Either } from 'effect';
import { createDistributionFormSchema, createDistributionSubmissionSchema } from '~/lib/validation/distribution';

const getFromSchema = (schema: Schema.Schema<any>): Schema.Schema<any> => schema;

describe('distribution validation schemas', () => {
	it('rejects invalid recipient characters', () => {
		const schema = createDistributionFormSchema({
			decimalPlaces: 0,
			fieldType: 'decimalPlaces'
		});

		const fromSchema = getFromSchema(schema);

		expect(Either.isLeft(Schema.validateEither(fromSchema)({ recipient: 'a b', amount: '1' }))).toBe(true);
	});

	it('rejects recipient that is too long', () => {
		const schema = createDistributionFormSchema({
			decimalPlaces: 0,
			fieldType: 'decimalPlaces'
		});

		const fromSchema = getFromSchema(schema);

		expect(Either.isLeft(Schema.validateEither(fromSchema)({ recipient: 'a'.repeat(129), amount: '1' }))).toBe(true);
	});

	it('rejects invalid amount format', () => {
		const schema = createDistributionFormSchema({
			decimalPlaces: 0,
			fieldType: 'decimalPlaces'
		});

		const fromSchema = getFromSchema(schema);

		expect(Either.isLeft(Schema.validateEither(fromSchema)({ recipient: 'abc', amount: 'not-a-number' }))).toBe(true);
	});

	it('rejects zero amount', () => {
		const schema = createDistributionFormSchema({
			decimalPlaces: 0,
			fieldType: 'decimalPlaces'
		});

		const fromSchema = getFromSchema(schema);

		expect(Either.isLeft(Schema.validateEither(fromSchema)({ recipient: 'abc', amount: '0' }))).toBe(true);
	});

	it('rejects invalid address with addressValidator', () => {
		const schema = createDistributionFormSchema({
			decimalPlaces: 0,
			fieldType: 'decimalPlaces',
			addressValidator: (value) => {
				if (value !== 'good') {
					throw(new Error('bad'));
				}
			}
		});

		const fromSchema = getFromSchema(schema);

		expect(Either.isLeft(Schema.validateEither(fromSchema)({ recipient: 'bad', amount: '1' }))).toBe(true);
	});

	it('accepts bigint amounts in submission schema', () => {
		const schema = createDistributionSubmissionSchema();

		const fromSchema = getFromSchema(schema);

		const result = Schema.validateEither(fromSchema)({ recipient: 'abc', amount: 150n });
		expect(Either.isRight(result)).toBe(true);
		if (Either.isRight(result)) {
			expect(result.right.amount).toBe(150n);
		}
	});

	it('validates submission payload with valid bigint amount', () => {
		const schema = createDistributionSubmissionSchema({
			maxAmount: 5n
		});

		const fromSchema = getFromSchema(schema);

		const validResult = Schema.validateEither(fromSchema)({ recipient: 'abc', amount: 5n });
		expect(Either.isRight(validResult)).toBe(true);
		if (Either.isRight(validResult)) {
			expect(validResult.right.amount).toBe(5n);
		}
	});

	it('rejects zero bigint amount in submission', () => {
		const schema = createDistributionSubmissionSchema({
			maxAmount: 5n
		});

		const fromSchema = getFromSchema(schema);

		expect(Either.isLeft(Schema.validateEither(fromSchema)({ recipient: 'abc', amount: 0n }))).toBe(true);
	});

	it('rejects bigint amount exceeding maxAmount in submission', () => {
		const schema = createDistributionSubmissionSchema({
			maxAmount: 5n
		});

		const fromSchema = getFromSchema(schema);

		expect(Either.isLeft(Schema.validateEither(fromSchema)({ recipient: 'abc', amount: 6n }))).toBe(true);
	});
});
