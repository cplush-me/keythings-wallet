import { describe, it, expect } from 'vitest';
import { encodeBase64, decodeBase64, bytesToBase64, base64ToBytes } from '../../src/utils/base64';

describe('Base64 Utils', () => {
	it('encodes and decodes correctly', () => {
		const original = 'Hello World';
		const encoded = encodeBase64(original);
		expect(encoded).toBe('SGVsbG8gV29ybGQ=');
		const decoded = decodeBase64(encoded);
		expect(decoded).toBe(original);
	});

	it('handles empty string', () => {
		expect(encodeBase64('')).toBe('');
		expect(decodeBase64('')).toBe('');
	});

	it('handles special characters', () => {
		const original = '🚀 Keeta';
		const encoded = encodeBase64(original);
		const decoded = decodeBase64(encoded);
		expect(decoded).toBe(original);
	});

	describe('bytes conversion', () => {
		it('converts bytes to base64 and back', () => {
			const bytes = new Uint8Array([1, 2, 3, 255]);
			const encoded = bytesToBase64(bytes);
			const decoded = base64ToBytes(encoded);
			expect(decoded).toEqual(bytes);
		});
	});
});
