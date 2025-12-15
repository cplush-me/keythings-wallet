/**
 * Unified origin policy for dapp connections.
 *
 * This module is the single source of truth for origin validation across:
 * - Content scripts (inject-provider.ts)
 * - Inpage provider (inpage-provider.ts)
 * - Background handler (wallet-provider-handler.ts)
 *
 * Policy summary:
 * - HTTP origins: Only explicit development origins are allowed
 * - HTTPS origins: All allowed by default (per-site security via user approvals)
 * - Other schemes: Rejected (file://, chrome-extension://, etc.)
 */

// ============================================================================
// Development Origins
// ============================================================================

/**
 * Explicit HTTP origins allowed for local development.
 * These are the only http:// origins that can connect to the wallet.
 */
export const DEV_ORIGINS: ReadonlySet<string> = new Set([
	'http://localhost:3000',
	'http://127.0.0.1:3000',
	'http://localhost:3001',
	'http://127.0.0.1:3001',
	'http://localhost:3002',
	'http://127.0.0.1:3002',
	'http://localhost:5173',
	'http://127.0.0.1:5173'
]);

// ============================================================================
// Origin Rules (Advanced Builds)
// ============================================================================

/**
 * Parsed origin rule for allowlist matching.
 */
export type OriginRule =
	| { type: 'exact'; origin: string }
	| { type: 'wildcard'; protocol: string; hostnameSuffix: string };

/**
 * Default allowlist combining dev origins and production wildcards.
 * Used when no custom VITE_APP_ORIGIN_ALLOWLIST is provided.
 *
 * NOTE: Intentionally empty so that HTTPS origins are allowed by default and
 * HTTP origins are limited to the explicit DEV_ORIGINS set. This mirrors common
 * wallet behavior: wide HTTPS compatibility for dapps, opt-in HTTP only for
 * local development.
 */
export const DEFAULT_ORIGIN_ALLOWLIST = '';

/**
 * Parse a comma-separated allowlist string into structured rules.
 * Supports exact origins (https://example.com) and wildcards (https://*.example.com).
 */
export function parseOriginRules(raw: string | undefined): OriginRule[] {
	if (!raw || raw.trim().length === 0) {
		return ([]);
	}

	const rules: OriginRule[] = [];

	for (const entry of raw.split(',').map((v) => v.trim()).filter((v) => v.length > 0)) {
		// Try parsing as exact URL
		try {
			const url = new URL(entry);
			rules.push({ type: 'exact', origin: url.origin });
			continue;
		} catch {
			// Not a valid URL, try wildcard pattern
		}

		// Try parsing as wildcard (e.g., https://*.example.com)
		const wildcardMatch = entry.match(/^(https?:)\/\/\*\.([\w.-]+)$/i);
		if (wildcardMatch) {
			const protocol = wildcardMatch[1].toLowerCase();
			const hostnameSuffix = wildcardMatch[2].toLowerCase();
			if (hostnameSuffix.length > 0) {
				rules.push({ type: 'wildcard', protocol, hostnameSuffix });
				continue;
			}
		}

		// Invalid entry - skip silently (logging handled by caller if needed)
	}

	return (rules);
}

// ============================================================================
// Origin Validation
// ============================================================================

/**
 * Check if an origin matches any of the provided rules.
 */
export function matchesOriginRules(origin: string, rules: OriginRule[]): boolean {
	let parsed: URL;
	try {
		parsed = new URL(origin);
	} catch {
		return (false);
	}

	const protocol = parsed.protocol.toLowerCase();
	const hostname = parsed.hostname.toLowerCase();

	return (rules.some((rule) => {
		if (rule.type === 'exact') {
			return (parsed.origin === rule.origin);
		}

		if (rule.protocol !== protocol) {
			return (false);
		}

		return (hostname === rule.hostnameSuffix || hostname.endsWith(`.${rule.hostnameSuffix}`));
	}));
}

/**
 * Check if an origin is a supported execution context for the provider.
 * Used by content scripts and inpage provider to gate injection.
 *
 * @param origin - The origin to check (e.g., window.location.origin)
 * @returns true if the provider should be active in this context
 */
export function isSupportedOrigin(origin: string, protocol: string): boolean {
	// HTTPS origins are always supported
	if (protocol === 'https:') {
		return (true);
	}

	// HTTP origins must be in the dev allowlist
	if (protocol === 'http:') {
		return (DEV_ORIGINS.has(origin));
	}

	// Other protocols (file://, chrome-extension://, etc.) are not supported
	return (false);
}

/**
 * Check if an origin is allowlisted for wallet connections.
 * Used by the background handler for final authorization.
 *
 * @param origin - The origin to check
 * @param rules - Parsed origin rules (from env or default)
 * @returns true if the origin is allowed to connect
 */
export function isOriginAllowlisted(origin: string, rules: OriginRule[]): boolean {
	let parsed: URL;
	try {
		parsed = new URL(origin);
	} catch {
		return (false);
	}

	const protocol = parsed.protocol.toLowerCase();

	// Development HTTP origins: explicitly allow from DEV_ORIGINS
	if (protocol === 'http:' && DEV_ORIGINS.has(origin)) {
		return (true);
	}

	// Check against explicit rules (env-provided or default). This remains an
	// optional tightening mechanism for enterprise builds.
	if (rules.length > 0 && matchesOriginRules(origin, rules)) {
		return (true);
	}

	// Fallback: allow any HTTPS origin (standard consumer wallet behavior to
	// preserve broad dapp compatibility while keeping HTTP locked to dev).
	if (protocol === 'https:') {
		return (true);
	}

	// Reject non-allowlisted HTTP origins and other protocols
	return (false);
}

/**
 * Check if an origin should be blocked from provider injection.
 * Used to prevent injection into extension pages.
 */
export function isBlockedExecutionContext(href: string, protocol: string): boolean {
	// Don't inject into extension pages
	if (protocol === 'chrome-extension:' || protocol === 'moz-extension:') {
		return (true);
	}

	// Don't inject into extension popup pages
	if (href.includes('extension://') || href.includes('src/popup/')) {
		return (true);
	}

	return (false);
}
