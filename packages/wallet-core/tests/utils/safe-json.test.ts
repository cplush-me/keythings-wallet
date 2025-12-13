import { describe, it, expect } from 'vitest';
import { safeParseJson, safeParseJsonSimple, safeSerialize } from '../../src/utils/safe-json';
import { z } from 'zod';

describe('Safe JSON Utils', () => {
	describe('safeParseJson', () => {
		const schema = z.object({
			name: z.string(),
			age: z.number()
		});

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
			// Zod error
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
