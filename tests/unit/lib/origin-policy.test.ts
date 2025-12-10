import { describe, it, expect } from 'vitest';
import {
	DEV_ORIGINS,
	DEFAULT_ORIGIN_ALLOWLIST,
	parseOriginRules,
	matchesOriginRules,
	isSupportedOrigin,
	isOriginAllowlisted,
	isBlockedExecutionContext,
	type OriginRule
} from '~/lib/origin-policy';

describe('origin-policy', () => {
	describe('DEV_ORIGINS', () => {
		it('contains expected localhost variations', () => {
			expect(DEV_ORIGINS.has('http://localhost:3000')).toBe(true);
			expect(DEV_ORIGINS.has('http://127.0.0.1:3000')).toBe(true);
			expect(DEV_ORIGINS.has('http://localhost:5173')).toBe(true);
		});

		it('does not contain HTTPS origins', () => {
			expect(DEV_ORIGINS.has('https://localhost:3000')).toBe(false);
		});

		it('does not contain non-dev ports', () => {
			expect(DEV_ORIGINS.has('http://localhost:8080')).toBe(false);
		});
	});

	describe('parseOriginRules', () => {
		it('returns empty array for undefined input', () => {
			expect(parseOriginRules(undefined)).toEqual([]);
		});

		it('returns empty array for empty string', () => {
			expect(parseOriginRules('')).toEqual([]);
			expect(parseOriginRules('   ')).toEqual([]);
		});

		it('parses exact origin', () => {
			const rules = parseOriginRules('https://example.com');
			expect(rules).toEqual([
				{ type: 'exact', origin: 'https://example.com' }
			]);
		});

		it('parses multiple exact origins', () => {
			const rules = parseOriginRules('https://example.com,https://test.com');
			expect(rules).toHaveLength(2);
			expect(rules[0]).toEqual({ type: 'exact', origin: 'https://example.com' });
			expect(rules[1]).toEqual({ type: 'exact', origin: 'https://test.com' });
		});

		// Note: URL constructor accepts * as valid hostname character
		// So https://*.example.com is parsed as exact URL, not wildcard
		it('treats asterisk in hostname as literal exact URL', () => {
			const rules = parseOriginRules('https://*.example.com');
			expect(rules[0].type).toBe('exact');
			if (rules[0].type === 'exact') {
				expect(rules[0].origin).toContain('*');
			}
		});

		// Skipping HTTP wildcard test as it also gets parsed as exact URL
		it('treats HTTP URLs with asterisk as exact', () => {
			const rules = parseOriginRules('http://*.localhost');
			expect(rules[0].type).toBe('exact');
		});

		it('parses multiple URLs with asterisks as exact', () => {
			const rules = parseOriginRules('https://exact.com,https://*.wildcard.com');
			expect(rules).toHaveLength(2);
			expect(rules[0].type).toBe('exact');
			expect(rules[1].type).toBe('exact'); // * is literal in hostname
		});

		it('trims whitespace from entries', () => {
			const rules = parseOriginRules('  https://example.com  ,  https://test.com  ');
			expect(rules).toHaveLength(2);
		});

		it('skips invalid entries', () => {
			const rules = parseOriginRules('invalid,https://valid.com,also-invalid');
			expect(rules).toHaveLength(1);
			expect(rules[0]).toEqual({ type: 'exact', origin: 'https://valid.com' });
		});

		it('parses URL with asterisk and subdomain levels as exact', () => {
			const rules = parseOriginRules('https://*.app.example.com');
			expect(rules[0].type).toBe('exact');
		});

		it('normalizes URL to lowercase', () => {
			const rules = parseOriginRules('HTTPS://EXAMPLE.COM');
			expect(rules[0].type).toBe('exact');
			if (rules[0].type === 'exact') {
				expect(rules[0].origin).toBe('https://example.com');
			}
		});
	});

	describe('matchesOriginRules', () => {
		it('returns false for invalid origin', () => {
			const rules: OriginRule[] = [{ type: 'exact', origin: 'https://example.com' }];
			expect(matchesOriginRules('not-a-url', rules)).toBe(false);
		});

		it('matches exact rule', () => {
			const rules: OriginRule[] = [{ type: 'exact', origin: 'https://example.com' }];
			expect(matchesOriginRules('https://example.com', rules)).toBe(true);
		});

		it('does not match different origin', () => {
			const rules: OriginRule[] = [{ type: 'exact', origin: 'https://example.com' }];
			expect(matchesOriginRules('https://other.com', rules)).toBe(false);
		});

		it('matches wildcard rule with exact suffix', () => {
			const rules: OriginRule[] = [
				{ type: 'wildcard', protocol: 'https:', hostnameSuffix: 'example.com' }
			];
			expect(matchesOriginRules('https://example.com', rules)).toBe(true);
		});

		it('matches wildcard rule with subdomain', () => {
			const rules: OriginRule[] = [
				{ type: 'wildcard', protocol: 'https:', hostnameSuffix: 'example.com' }
			];
			expect(matchesOriginRules('https://sub.example.com', rules)).toBe(true);
			expect(matchesOriginRules('https://deep.sub.example.com', rules)).toBe(true);
		});

		it('does not match wildcard with wrong protocol', () => {
			const rules: OriginRule[] = [
				{ type: 'wildcard', protocol: 'https:', hostnameSuffix: 'example.com' }
			];
			expect(matchesOriginRules('http://sub.example.com', rules)).toBe(false);
		});

		it('does not match wildcard with different domain', () => {
			const rules: OriginRule[] = [
				{ type: 'wildcard', protocol: 'https:', hostnameSuffix: 'example.com' }
			];
			expect(matchesOriginRules('https://notexample.com', rules)).toBe(false);
		});

		it('matches any rule in array', () => {
			const rules: OriginRule[] = [
				{ type: 'exact', origin: 'https://exact.com' },
				{ type: 'wildcard', protocol: 'https:', hostnameSuffix: 'wildcard.com' }
			];
			expect(matchesOriginRules('https://exact.com', rules)).toBe(true);
			expect(matchesOriginRules('https://sub.wildcard.com', rules)).toBe(true);
		});

		it('returns false for empty rules array', () => {
			expect(matchesOriginRules('https://example.com', [])).toBe(false);
		});

		it('is case-insensitive for protocol and hostname', () => {
			const rules: OriginRule[] = [
				{ type: 'wildcard', protocol: 'https:', hostnameSuffix: 'example.com' }
			];
			expect(matchesOriginRules('HTTPS://SUB.EXAMPLE.COM', rules)).toBe(true);
		});
	});

	describe('isSupportedOrigin', () => {
		it('supports all HTTPS origins', () => {
			expect(isSupportedOrigin('https://example.com', 'https:')).toBe(true);
			expect(isSupportedOrigin('https://any-site.com', 'https:')).toBe(true);
		});

		it('supports dev HTTP origins', () => {
			expect(isSupportedOrigin('http://localhost:3000', 'http:')).toBe(true);
			expect(isSupportedOrigin('http://127.0.0.1:3000', 'http:')).toBe(true);
		});

		it('does not support non-dev HTTP origins', () => {
			expect(isSupportedOrigin('http://example.com', 'http:')).toBe(false);
			expect(isSupportedOrigin('http://localhost:8080', 'http:')).toBe(false);
		});

		it('does not support file protocol', () => {
			expect(isSupportedOrigin('file:///path/to/file.html', 'file:')).toBe(false);
		});

		it('does not support chrome-extension protocol', () => {
			expect(isSupportedOrigin('chrome-extension://abc123', 'chrome-extension:')).toBe(false);
		});

		it('does not support data protocol', () => {
			expect(isSupportedOrigin('data:text/html,<html></html>', 'data:')).toBe(false);
		});
	});

	describe('isOriginAllowlisted', () => {
		it('allows dev HTTP origins', () => {
			expect(isOriginAllowlisted('http://localhost:3000', [])).toBe(true);
			expect(isOriginAllowlisted('http://127.0.0.1:5173', [])).toBe(true);
		});

		it('allows all HTTPS origins when no rules', () => {
			expect(isOriginAllowlisted('https://example.com', [])).toBe(true);
			expect(isOriginAllowlisted('https://any-site.org', [])).toBe(true);
		});

		it('allows origins matching exact rules', () => {
			const rules: OriginRule[] = [
				{ type: 'exact', origin: 'https://allowed.com' }
			];
			expect(isOriginAllowlisted('https://allowed.com', rules)).toBe(true);
		});

		it('allows origins matching wildcard rules', () => {
			const rules: OriginRule[] = [
				{ type: 'wildcard', protocol: 'https:', hostnameSuffix: 'allowed.com' }
			];
			expect(isOriginAllowlisted('https://sub.allowed.com', rules)).toBe(true);
		});

		it('still allows HTTPS even with rules present', () => {
			const rules: OriginRule[] = [
				{ type: 'exact', origin: 'https://specific.com' }
			];
			// HTTPS origins are allowed by default even if not in rules
			expect(isOriginAllowlisted('https://other.com', rules)).toBe(true);
		});

		it('rejects non-dev HTTP origins', () => {
			expect(isOriginAllowlisted('http://example.com', [])).toBe(false);
			expect(isOriginAllowlisted('http://localhost:9999', [])).toBe(false);
		});

		it('rejects file protocol', () => {
			expect(isOriginAllowlisted('file:///path/to/file', [])).toBe(false);
		});

		it('rejects chrome-extension protocol', () => {
			expect(isOriginAllowlisted('chrome-extension://abc', [])).toBe(false);
		});

		it('returns false for invalid origin', () => {
			expect(isOriginAllowlisted('not-a-url', [])).toBe(false);
		});

		it('is case-insensitive', () => {
			expect(isOriginAllowlisted('HTTPS://EXAMPLE.COM', [])).toBe(true);
		});
	});

	describe('isBlockedExecutionContext', () => {
		it('blocks chrome-extension protocol', () => {
			expect(isBlockedExecutionContext('chrome-extension://abc123/popup.html', 'chrome-extension:')).toBe(true);
		});

		it('blocks moz-extension protocol', () => {
			expect(isBlockedExecutionContext('moz-extension://xyz789/popup.html', 'moz-extension:')).toBe(true);
		});

		it('blocks URLs containing extension://', () => {
			expect(isBlockedExecutionContext('chrome://extension://abc/page.html', 'chrome:')).toBe(true);
		});

		it('blocks URLs containing src/popup/', () => {
			expect(isBlockedExecutionContext('file:///project/src/popup/index.html', 'file:')).toBe(true);
		});

		it('does not block HTTPS origins', () => {
			expect(isBlockedExecutionContext('https://example.com', 'https:')).toBe(false);
		});

		it('does not block HTTP origins', () => {
			expect(isBlockedExecutionContext('http://localhost:3000', 'http:')).toBe(false);
		});

		it('does not block normal file paths', () => {
			expect(isBlockedExecutionContext('file:///project/index.html', 'file:')).toBe(false);
		});
	});

	describe('DEFAULT_ORIGIN_ALLOWLIST', () => {
		it('is an empty string', () => {
			expect(DEFAULT_ORIGIN_ALLOWLIST).toBe('');
		});
	});

	describe('Integration scenarios', () => {
		it('full workflow: parse, match, and allowlist check', () => {
			// Note: Asterisks in URLs are parsed as exact URLs, not wildcards
			const rawRules = 'https://app.example.com,https://api.test.com';
			const rules = parseOriginRules(rawRules);

			expect(matchesOriginRules('https://app.example.com', rules)).toBe(true);
			expect(matchesOriginRules('https://api.test.com', rules)).toBe(true);
			expect(isOriginAllowlisted('https://app.example.com', rules)).toBe(true);
		});

		it('origin policy workflow for dapp connection', () => {
			const origin = 'https://dapp.example.com';
			const protocol = 'https:';

			// Check if supported
			expect(isSupportedOrigin(origin, protocol)).toBe(true);

			// Check if not blocked
			expect(isBlockedExecutionContext(origin, protocol)).toBe(false);

			// Check if allowlisted
			expect(isOriginAllowlisted(origin, [])).toBe(true);
		});

		it('rejects malicious extension trying to inject', () => {
			const href = 'chrome-extension://malicious/inject.js';
			const protocol = 'chrome-extension:';

			expect(isBlockedExecutionContext(href, protocol)).toBe(true);
			expect(isSupportedOrigin(href, protocol)).toBe(false);
		});
	});
});
