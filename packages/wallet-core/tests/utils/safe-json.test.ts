import { describe, it, expect } from 'vitest';
import { Schema } from 'effect';
import { safeParseJson, safeParseJsonSimple, safeSerialize } from '../../src/utils/safe-json';

type Person = { name: string; age: number };

describe('Safe JSON Utils', () => {
	describe('safeParseJson', () => {
		// safeParseJson accepts anything exposing safeParse (the Zod-style shape).
		// This is a structural stand-in: zod is not a dependency of this package,
		// and importing it here only resolved through workspace hoisting.
		const schema = {
			safeParse: (value: unknown) => {
				const isPerson = (v: unknown): v is Person =>
					typeof v === 'object' && v !== null &&
					typeof (v as Person).name === 'string' &&
					typeof (v as Person).age === 'number';
				return (isPerson(value)
					? { success: true as const, data: value }
					: { success: false as const, error: new Error('Schema mismatch') });
			}
		};

		it('parses valid JSON matching schema', () => {
			const json = JSON.stringify({ name: 'Alice', age: 30 });
			const result = safeParseJson(json, schema, 'test');
			expect(result.success).toBe(true);
			if (result.success) {
				expect(result.data).toEqual({ name: 'Alice', age: 30 });
			}
		});

		it('fails on invalid JSON syntax', () => {
			const result = safeParseJson('{ invalid json }', schema, 'test');
			expect(result.success).toBe(false);
			if (!result.success) {
				expect(result.error.message).toBeTruthy();
			}
		});

		it('fails on schema mismatch', () => {
			const json = JSON.stringify({ name: 'Alice', age: 'not a number' });
			const result = safeParseJson(json, schema, 'test');
			expect(result.success).toBe(false);
		});
	});

	describe('safeParseJson with an Effect Schema', () => {
		// The wallet migrated from Zod to Effect Schema, so this is the branch
		// production code actually exercises.
		const effectSchema = Schema.Struct({
			name: Schema.String,
			age: Schema.Number
		});

		it('parses valid JSON matching schema', () => {
			const json = JSON.stringify({ name: 'Alice', age: 30 });
			const result = safeParseJson(json, effectSchema, 'test');
			expect(result.success).toBe(true);
			if (result.success) {
				expect(result.data).toEqual({ name: 'Alice', age: 30 });
			}
		});

		it('fails on schema mismatch', () => {
			const json = JSON.stringify({ name: 'Alice', age: 'not a number' });
			const result = safeParseJson(json, effectSchema, 'test');
			expect(result.success).toBe(false);
		});
	});

	describe('safeParseJsonSimple', () => {
		it('parses valid JSON', () => {
			expect(safeParseJsonSimple('{"a":1}')).toEqual({ a: 1 });
		});

		it('returns null on invalid JSON', () => {
			expect(safeParseJsonSimple('{ bad }')).toBeNull();
		});
	});

	describe('safeSerialize', () => {
		it('serializes objects', () => {
			expect(safeSerialize({ a: 1 })).toEqual({ a: 1 });
		});

		it('removes non-serializable fields (via JSON.stringify behavior)', () => {
			const obj: { a: number; b?: unknown } = { a: 1 };
			obj.b = obj;
			expect(safeSerialize(obj)).toBeNull();
		});
	});
});
