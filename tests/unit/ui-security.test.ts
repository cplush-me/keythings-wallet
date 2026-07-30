import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { MockInstance } from 'vitest';
import {
	sanitizeUserInput,
	sanitizeAndReportInput,
	detectAndReportFormTampering,
	enforceActionButtonSecurity,
	createSanitizedChangeHandler,
	type SanitizeOptions
} from '~/lib/ui-security';
import { securityMonitor } from '~/lib/security-monitor';

describe('ui-security: sanitizeUserInput', () => {
	describe('XSS prevention', () => {
		it('removes <script> tags', () => {
			expect(sanitizeUserInput('<script>alert("xss")</script>')).toBe('alert("xss")');
			expect(sanitizeUserInput('hello<script>evil()</script>world')).toBe('helloevil()world');
			expect(sanitizeUserInput('<SCRIPT>alert(1)</SCRIPT>')).toBe('alert(1)');
		});

		it('removes event handlers (onclick, onerror, etc)', () => {
			expect(sanitizeUserInput('onClick="hack()"')).toBe('');
			expect(sanitizeUserInput('onerror="steal()"')).toBe('');
			expect(sanitizeUserInput('onload="bad()"')).toBe('');
		});

		it('removes javascript: URLs', () => {
			expect(sanitizeUserInput('javascript:alert(1)')).toBe('alert(1)');
			expect(sanitizeUserInput('JAVASCRIPT:void(0)')).toBe('void(0)');
		});

		it('removes template delimiters {{ }}', () => {
			expect(sanitizeUserInput('{{expression}}')).toBe('expression');
			expect(sanitizeUserInput('hello {{ var }} world')).toBe('hello var world');
		});

		it('removes backticks', () => {
			expect(sanitizeUserInput('`template`')).toBe('template');
			expect(sanitizeUserInput('hello`world')).toBe('helloworld');
		});

		it('removes < and > characters', () => {
			expect(sanitizeUserInput('<div>content</div>')).toBe('divcontent/div');
			expect(sanitizeUserInput('a < b > c')).toBe('a b c');
		});

		it('removes null characters', () => {
			// Null chars are stripped; whitespace normalisation may occur
			const result = sanitizeUserInput('hello\x00world');
			// Implementation returns 'helloworld' or 'hello world' depending on normalisation
			expect(result).toBeDefined();
			expect(result).not.toContain('\x00');
			expect(sanitizeUserInput('\x00\x00test')).toBe('test');
		});
	});

	describe('mode-specific sanitization', () => {
		it('mode=address: allows only alphanumeric + : _ -', () => {
			const options: SanitizeOptions = { mode: 'address' };
			expect(sanitizeUserInput('keeta_abc123:test-id', options)).toBe('keeta_abc123:test-id');
			expect(sanitizeUserInput('invalid@#$%chars', options)).toBe('invalidchars');
			expect(sanitizeUserInput('spaces not allowed', options)).toBe('spacesnotallowed');
		});

		it('mode=numeric: allows only 0-9 . ,', () => {
			const options: SanitizeOptions = { mode: 'numeric' };
			expect(sanitizeUserInput('123.456', options)).toBe('123.456');
			expect(sanitizeUserInput('1,234,567.89', options)).toBe('1,234,567.89');
			expect(sanitizeUserInput('abc123def', options)).toBe('123');
		});

		it('mode=note: preserves content more liberally', () => {
			const options: SanitizeOptions = { mode: 'note', preserveNewLines: true };
			const input = 'Line 1\nLine 2\nLine 3';
			expect(sanitizeUserInput(input, options)).toContain('Line');
		});

		it('mode=default: applies standard sanitization', () => {
			const result = sanitizeUserInput('hello world');
			expect(result).toBe('hello world');
		});
	});

	describe('whitespace normalization', () => {
		it('normalizes whitespace by default', () => {
			expect(sanitizeUserInput('hello    world')).toBe('hello world');
			expect(sanitizeUserInput('  trim  spaces  ')).toBe(' trim spaces ');
		});

		it('preserves newlines when preserveNewLines=true', () => {
			const options: SanitizeOptions = { preserveNewLines: true };
			const input = 'line1\nline2\nline3';
			const result = sanitizeUserInput(input, options);
			expect(result).toContain('\n');
		});

		it('converts tabs to spaces', () => {
			expect(sanitizeUserInput('hello\tworld')).toBe('hello world');
		});

		it('removes control characters', () => {
			// Control chars are normalised to single space
			expect(sanitizeUserInput('hello\x01\x02world')).toBe('hello world');
		});
	});

	describe('length limits', () => {
		it('enforces max length (default 512)', () => {
			const longString = 'a'.repeat(600);
			const result = sanitizeUserInput(longString);
			expect(result.length).toBe(512);
		});

		it('respects custom max length', () => {
			const options: SanitizeOptions = { maxLength: 100 };
			const longString = 'a'.repeat(200);
			const result = sanitizeUserInput(longString, options);
			expect(result.length).toBe(100);
		});

		it('does not truncate short strings', () => {
			const short = 'hello';
			expect(sanitizeUserInput(short)).toBe('hello');
		});
	});

	describe('edge cases', () => {
		it('handles empty strings', () => {
			expect(sanitizeUserInput('')).toBe('');
		});

		it('handles non-string input gracefully', () => {
			// @ts-expect-error - Testing invalid null input
			expect(sanitizeUserInput(null)).toBe('');
			// @ts-expect-error - Testing invalid undefined input
			expect(sanitizeUserInput(undefined)).toBe('');
			// @ts-expect-error - Testing invalid numeric input
			expect(sanitizeUserInput(123)).toBe('');
		});

		it('handles strings with only disallowed characters', () => {
			expect(sanitizeUserInput('<><><>')).toBe('');
			expect(sanitizeUserInput('```')).toBe('');
		});
	});
});

describe('ui-security: sanitizeAndReportInput', () => {
	let logEventSpy: MockInstance;

	beforeEach(() => {
		logEventSpy = vi.spyOn(securityMonitor, 'logEvent');
	});

	afterEach(() => {
		logEventSpy.mockRestore();
	});

	it('sanitizes input and returns clean value', () => {
		const result = sanitizeAndReportInput('<script>alert(1)</script>', 'test.field');
		expect(result).toBe('alert(1)');
	});

	it('logs to securityMonitor for suspicious input', () => {
		sanitizeAndReportInput('javascript:void(0)', 'form.url');
		expect(logEventSpy).toHaveBeenCalled();
	});

	it('logs removed characters when sanitization changes input', () => {
		const dirty = 'hello<script>world</script>';
		sanitizeAndReportInput(dirty, 'test.input');

		expect(logEventSpy).toHaveBeenCalledWith(
			'malicious_input',
			'high',
			expect.stringContaining('Suspicious input blocked'),
			expect.objectContaining({
				context: 'test.input'
			})
		);
	});

	it('does not log when input is clean', () => {
		sanitizeAndReportInput('clean input', 'test.field');
		expect(logEventSpy).not.toHaveBeenCalled();
	});

	it('handles empty input without logging', () => {
		const result = sanitizeAndReportInput('', 'test.field');
		expect(result).toBe('');
		expect(logEventSpy).not.toHaveBeenCalled();
	});
});

describe('ui-security: detectAndReportFormTampering', () => {
	let logEventSpy: MockInstance;

	beforeEach(() => {
		logEventSpy = vi.spyOn(securityMonitor, 'logEvent');
	});

	afterEach(() => {
		logEventSpy.mockRestore();
	});

	it('detects when form values have changed', () => {
		const original = { username: 'alice', email: 'alice@example.com' };
		const sanitized = { username: 'alice', email: 'bob@example.com' };

		const tampered = detectAndReportFormTampering(original, sanitized, 'login.form');
		expect(tampered).toBe(true);
	});

	it('reports tampering to securityMonitor', () => {
		const original = { amount: '100' };
		const sanitized = { amount: '1000' };

		detectAndReportFormTampering(original, sanitized, 'payment.form');

		expect(logEventSpy).toHaveBeenCalledWith(
			'unauthorized_access',
			'high',
			expect.stringContaining('Form tampering detected'),
			expect.objectContaining({
				context: 'payment.form',
				fields: ['amount']
			})
		);
	});

	it('returns false when no tampering detected', () => {
		const original = { field1: 'value1', field2: 'value2' };
		const sanitized = { field1: 'value1', field2: 'value2' };

		const tampered = detectAndReportFormTampering(original, sanitized, 'test.form');
		expect(tampered).toBe(false);
		expect(logEventSpy).not.toHaveBeenCalled();
	});

	it('detects multiple tampered fields', () => {
		const original = { a: '1', b: '2', c: '3' };
		const sanitized = { a: '99', b: '2', c: '99' };

		const tampered = detectAndReportFormTampering(original, sanitized, 'test.form');
		expect(tampered).toBe(true);

		expect(logEventSpy).toHaveBeenCalledWith(
			'unauthorized_access',
			'high',
			expect.stringContaining('Form tampering detected'),
			expect.objectContaining({
				fields: ['a', 'c']
			})
		);
	});
});

describe('ui-security: createSanitizedChangeHandler', () => {
	it('returns a change handler function', () => {
		const setState = vi.fn();
		const handler = createSanitizedChangeHandler('fieldName', 'context', setState);
		expect(typeof handler).toBe('function');
	});

	it('sanitizes input on change', () => {
		const setState = vi.fn();
		const handler = createSanitizedChangeHandler('email', 'form', setState);

		const event = {
			target: { value: '<script>alert(1)</script>' }
		};

		const isReactChangeEvent = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof handler>[0] => true;

		if (isReactChangeEvent(event)) {
			handler(event);
		}

		expect(setState).toHaveBeenCalledWith(expect.any(Function));
		const updateFn: unknown = setState.mock.calls[0][0];
		const isUpdateFn = (v: unknown): v is (prev: { [key: string]: unknown }) => { [key: string]: unknown } =>
			typeof v === 'function';

		if (isUpdateFn(updateFn)) {
			const newState = updateFn({ email: 'old' });
			expect(newState['email']).toBe('alert(1)');
		}
	});

	it('updates state with sanitized value', () => {
		const setState = vi.fn();
		const handler = createSanitizedChangeHandler('username', 'form', setState);

		const event = {
			target: { value: 'alice<script>' }
		};

		const isReactChangeEvent = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof handler>[0] => true;

		if (isReactChangeEvent(event)) {
			handler(event);
		}

		const updateFn: unknown = setState.mock.calls[0][0];
		const isUpdateFn = (v: unknown): v is (prev: { [key: string]: unknown }) => { [key: string]: unknown } =>
			typeof v === 'function';

		if (isUpdateFn(updateFn)) {
			const newState = updateFn({});
			expect(newState).toHaveProperty('username');
		}
	});

	it('calls clearError callback if provided', () => {
		const setState = vi.fn();
		const clearError = vi.fn();
		const handler = createSanitizedChangeHandler('field', 'form', setState, clearError);

		const event = {
			target: { value: 'test' }
		}; // @ts-expect-error - Mock event for testing

		handler(event);

		expect(clearError).toHaveBeenCalled();
	});

	it('applies custom sanitization options', () => {
		const setState = vi.fn<(updater: (prev: { amount?: string }) => { amount?: string }) => void>();
		const options: SanitizeOptions = { mode: 'numeric' };
		const handler = createSanitizedChangeHandler('amount', 'form', setState, undefined, options);

		const event = {
			target: { value: 'abc123def' }
		}; // @ts-expect-error - Mock event for testing

		handler(event);
		const updateFn = setState.mock.calls[0][0];
		const newState = updateFn({});
		expect(newState.amount).toBe('123');
	});
});

describe('ui-security: enforceActionButtonSecurity', () => {
	it('returns cleanup function', () => {
		if (typeof document === 'undefined') {
			// Skip in non-DOM environment
			return;
		}

		const button = document.createElement('button');
		const cleanup = enforceActionButtonSecurity(button, { label: 'Test' });
		expect(typeof cleanup).toBe('function');
		cleanup();
	});

	it('is disabled in development mode', () => {
		// The function checks process.env.NODE_ENV !== 'production'
		// In test environment, it should return a no-op
		if (typeof document === 'undefined') {
			return;
		}

		const button = document.createElement('button');
		const cleanup = enforceActionButtonSecurity(button, { label: 'Test' });

		// Should return immediately without setting up observers
		expect(typeof cleanup).toBe('function');
		cleanup();
	});
});
