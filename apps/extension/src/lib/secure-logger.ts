/**
 * Secure Logger for Keythings Wallet Extension
 *
 * Enterprise-grade logging system that automatically redacts sensitive data including:
 * - Private keys, seeds, and mnemonics
 * - Passwords and authentication tokens
 * - Base64/Base58/Hex encoded secrets
 *
 * Security Features:
 * - Production mode disables debug/info logs
 * - Automatic sanitization of all logged values
 * - Circular reference detection
 * - Typed array redaction
 *
 * @module SecureLogger
 */

type LogLevel = 'debug' | 'info' | 'warn' | 'error';
type LogSink = (level: LogLevel, message: string, metadata: unknown[]) => void;

/** Pattern matching for common cryptographic encoding formats */
const HEX_REGEX = /^[0-9a-fA-F]+$/;
const BASE58_REGEX = /^[123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz]+$/;
const BASE64_REGEX = /^[A-Za-z0-9+/=]+$/;

/**
 * Detect the encoding type of a string value
 *
 * @param value - String to analyze
 * @returns Encoding type string
 */
const getEncodingType = (value: string): string => {
	if (HEX_REGEX.test(value)) {return('hex');}
	if (BASE58_REGEX.test(value)) {return('base58');}
	if (BASE64_REGEX.test(value)) {return('base64');}
	return('encoded');
};

/**
 * Detect production environment to suppress debug logs
 * In production builds, only warn and error levels are emitted
 * Allow debug logs in development mode for debugging
 */
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const IS_DEVELOPMENT = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'dev';

// Environment detection handled internally

const resolveLogSink = (): LogSink | null => {
	// This module is imported by the in-page provider, which runs in the
	// website's own JavaScript context, so __KEETA_LOG_SINK__ is page-writable
	// there. Honouring it in production would hand a dApp every log call this
	// wallet makes, so the override is a development affordance only.
	if (IS_PRODUCTION) {
		return (null);
	}

	const candidate: unknown = Reflect.get(globalThis, '__KEETA_LOG_SINK__');
	const isLogSink = (v: unknown): v is LogSink => typeof v === 'function';
	if (isLogSink(candidate)) {
		return (candidate);
	}

	const consoleSink: LogSink = (level, message, metadata) => {
		if (level === 'warn') {
			console.warn(message, ...metadata);
			return;
		}
		if (level === 'error') {
			console.error(message, ...metadata);
			return;
		}
		if (level === 'debug') {
			console.debug(message, ...metadata);
			return;
		}
		console.log(message, ...metadata);
	};

	// Outside production, default to console so logs are observable (e.g., in
	// unit tests). The secureLogger still sanitizes/redacts before emitting.
	return (consoleSink);
};

const emitRawLog = (level: LogLevel, message: string, metadata: unknown[]): void => {
	const sink = resolveLogSink();
	if (!sink) {
		return;
	}
	const timestamp = new Date().toISOString();
	const prefix = `[${timestamp}] [Keeta:${level.toUpperCase()}] ${message}`;
	sink(level, prefix, metadata);
};

/** Sensitive field names that should always be redacted */
const SENSITIVE_KEYS = new Set([
	'password', 'seed', 'mnemonic', 'privatekey', 'secret', 'token',
	'seedhex', 'privateKey', 'secretKey', 'accessToken', 'refreshToken',
	'authorization', 'apikey', 'apiKey', 'passphrase'
]);

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Aggressively sanitize error messages to prevent leaking sensitive data
 * This is more aggressive than redactString because error messages from external
 * libraries (like the KeetaNet SDK) may contain mnemonics or private keys
 *
 * @param message - Error message to sanitize
 * @returns Sanitized error message
 */
const sanitizeErrorMessage = (message: string): string => {
	let sanitized = message;

	// Remove BIP39 mnemonic phrases (sequences of 12-24 lowercase words)
	// More aggressive pattern to catch mnemonics in various formats
	const mnemonicPattern = /^\s*(?:[a-z]{3,})(?:\s+[a-z]{3,}){11,23}\s*$/i;
	sanitized = sanitized.replace(mnemonicPattern, (match) => {
		const words = match.split(/[\s,]+/).filter(w => w.length > 2);
		if (words.length >= 12 && words.length <= 24) {
			return('[REDACTED: mnemonic phrase]');
		}
		return(match);
	});

	// Remove private keys (64+ character hex strings)
	const privateKeyPattern = /\b[a-fA-F0-9]{64,}\b/g;
	sanitized = sanitized.replace(privateKeyPattern, '[REDACTED: private key]');

	// Remove seeds (32+ character hex strings)
	const seedPattern = /\b[a-fA-F0-9]{32,63}\b/g;
	sanitized = sanitized.replace(seedPattern, '[REDACTED: seed]');

	// Remove base64 encoded secrets (likely keys, minimum 32 chars)
	const base64SecretPattern = /\b[A-Za-z0-9+/]{32,}={0,2}\b/g;
	sanitized = sanitized.replace(base64SecretPattern, '[REDACTED: base64 secret]');

	return(sanitized);
};

/**
 * Redact potentially sensitive string values
 *
 * Detects and redacts:
 * - BIP39 mnemonics (12-24 words)
 * - Long hex strings (private keys, seeds)
 * - Base58/Base64 encoded secrets
 *
 * @param value - String to potentially redact
 * @param key - Optional field name to check against sensitive keys
 * @returns Redacted or truncated string
 */
const redactString = (value: string, key?: string): string => {
	const trimmed = value.trim();

	// Always redact known sensitive field names
	if (key && SENSITIVE_KEYS.has(key.toLowerCase().replace(/[_-]/g, ''))) {
		return('[REDACTED]');
	}

	// Short strings are usually safe (e.g., addresses, IDs)
	if (trimmed.length <= 10) {
		return(trimmed);
	}

	// Use aggressive sanitization for error-like messages
	const sanitized = sanitizeErrorMessage(trimmed);
	if (sanitized !== trimmed) {
		return(sanitized);
	}

	// Detect BIP39 mnemonic phrases (12-24 words)
	const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
	if (wordCount >= 12 && wordCount <= 24) {
		return('[REDACTED: mnemonic phrase]');
	}

	// Detect hex/base58/base64 encoded secrets (likely keys or seeds)
	const looksSensitive =
		trimmed.length >= 16 &&
    (HEX_REGEX.test(trimmed) || BASE58_REGEX.test(trimmed) || BASE64_REGEX.test(trimmed));

	if (looksSensitive) {
		// For very long strings (likely keys), fully redact
		if (trimmed.length >= 32) {
			return(`[REDACTED: ${trimmed.length}-char ${getEncodingType(trimmed)}]`);
		}
		// For shorter encoded strings, show prefix/suffix
		return(`${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`);
	}

	// For non-sensitive long strings, truncate for readability
	if (trimmed.length > 100) {
		return(`${trimmed.slice(0, 50)}…${trimmed.slice(-10)} (${trimmed.length} chars)`);
	}

	return(trimmed);
};

/**
 * Determine encoding type for better redaction messages
 */

/**
 * Recursively sanitize values to remove sensitive data
 *
 * @param value - Value to sanitize
 * @param seen - WeakSet for circular reference detection
 * @param key - Optional parent key name for context-aware redaction
 * @returns Sanitized value safe for logging
 */
const sanitiseValue = (value: unknown, seen: WeakSet<object>, key?: string): unknown => {
	if (value === null || value === undefined) {
		return(value);
	}

	if (typeof value === 'string') {
		return(redactString(value, key));
	}

	if (typeof value === 'number' || typeof value === 'boolean') {
		return(value);
	}

	if (typeof value === 'bigint') {
		return(value.toString());
	}

	if (value instanceof Error) {
		// CRITICAL SECURITY: Aggressively redact error messages that might contain sensitive data
		// Error messages from SDK may contain mnemonics, seeds, or private keys
		const sanitizedMessage = sanitizeErrorMessage(value.message);

		// Extract additional error properties that might be useful for debugging
		const errorInfo: { [key: string]: unknown } = {
			name: value.name,
			message: sanitizedMessage
		};

		// Add stack trace in development mode only
		if (!IS_PRODUCTION && value.stack) {
			errorInfo.stack = value.stack.split('\n').slice(0, 3).join('\n');
		}

		// Add any additional error properties (common in SDK errors)
		try {
			for (const key of Object.getOwnPropertyNames(value)) {
				if (key !== 'name' && key !== 'message' && key !== 'stack') {
					const descriptor = Object.getOwnPropertyDescriptor(value, key);
					if (!descriptor) {
						continue;
					}
					const propValue: unknown = descriptor.value;
					if (propValue !== undefined && typeof propValue !== 'function') {
						errorInfo[key] = sanitiseValue(propValue, new WeakSet<object>());
					}
				}
			}
		} catch {
			// Ignore errors during error property enumeration
		}

		return(errorInfo);
	}

	if (value instanceof Uint8Array) {
		// Never log raw cryptographic material
		return(`[${value.constructor.name} length=${value.length}]`);
	}

	if (value instanceof ArrayBuffer) {
		// Never log raw cryptographic material
		return(`[${value.constructor.name} length=${value.byteLength}]`);
	}

	if (Array.isArray(value)) {
		return(value.map((item) => sanitiseValue(item, seen)));
	}

	if (isRecord(value)) {
		if (seen.has(value)) {
			return('[Circular]');
		}

		seen.add(value);
		const entries = Object.entries(value).map(([objKey, val]) => [
			objKey,
			sanitiseValue(val, seen, objKey)
		]);
		seen.delete(value);
		return(Object.fromEntries(entries));
	}

	// Fallback: use an opaque marker for any remaining unsupported value types
	return('[Unknown value]');
};

const sanitiseMetadata = (metadata: unknown[]): unknown[] => {
	const seen = new WeakSet<object>();
	return(metadata.map((item) => sanitiseValue(item, seen)));
};

/**
 * Core logging function with automatic sanitization
 *
 * Production mode suppresses debug/info logs for performance and security.
 * All values are automatically sanitized before logging.
 *
 * @param level - Log severity level
 * @param message - Primary log message
 * @param metadata - Additional context (will be sanitized)
 */
const log = (level: LogLevel, message: string, ...metadata: unknown[]) => {
	// Suppress debug and info logs in production builds
	// Allow all logs in development mode for debugging
	if (IS_PRODUCTION && (level === 'debug' || level === 'info')) {
		return;
	}
	const sink = resolveLogSink();
	if (!sink) {
		return;
	}

	const timestamp = new Date().toISOString();
	const prefix = `[${timestamp}] [Keeta:${level.toUpperCase()}] ${redactString(message)}`;

	if (metadata.length === 0) {
		sink(level, prefix, []);
		return;
	}

	// Sanitize all metadata before logging
	const sanitized = sanitiseMetadata(metadata);

	// CRITICAL: Never log user activity patterns or sensitive data
	// This ensures complete privacy - no user behavior tracking
	// Only log critical system errors for debugging purposes
	// Filter out any messages that could reveal user behavior

	// Filter out user activity patterns that could track behavior
	// In development mode, allow transaction-related debug logs
	if (IS_PRODUCTION) {
		const userActivityPatterns = [
			/adding/i, /removing/i, /sending/i, /export/i, /import/i, /delete/i,
			/creating/i, /updating/i, /saving/i, /loading/i, /processing/i,
			/transaction/i, /balance/i, /transfer/i, /unlock/i, /lock/i
		];

		const isUserActivity = userActivityPatterns.some(pattern => pattern.test(message));
		if (isUserActivity) {
			// Never log user activity patterns in production
			return;
		}
	}

	// In development, pretty-print objects for better debugging
	if (!IS_PRODUCTION && metadata.length === 1 && typeof metadata[0] === 'object' && metadata[0] !== null) {
		try {
			sink(level, prefix, [JSON.stringify(sanitized[0], null, 2)]);
		} catch {
			// Fallback if JSON.stringify fails
			sink(level, prefix, sanitized);
		}
	} else {
		sink(level, prefix, sanitized);
	}
};

/**
 * Secure Logger API
 *
 * Use instead of console.log/warn/error throughout the application.
 * Automatically redacts sensitive data and respects production mode.
 *
 * @example
 * ```typescript
 * import { secureLogger } from '~/lib/secure-logger';
 *
 * secureLogger.debug('Processing transaction', { amount, to });
 * secureLogger.warn('Failed unlock attempt', { attempts: 3 });
 * secureLogger.error('Decryption failed', error);
 * ```
 */
export const secureLogger = Object.freeze({
	/**
   * Debug-level logging for development diagnostics
   * Suppressed in production builds
   */
	debug: (message: string, ...metadata: unknown[]) => log('debug', message, ...metadata),

	/**
   * Informational logging for normal operations
   * Suppressed in production builds
   */
	info: (message: string, ...metadata: unknown[]) => log('info', message, ...metadata),

	/**
   * Warning-level logging for non-critical issues
   * Always logged, even in production
   */
	warn: (message: string, ...metadata: unknown[]) => log('warn', message, ...metadata),

	/**
   * Error-level logging for failures and exceptions
   * Always logged, even in production
   */
	error: (message: string, ...metadata: unknown[]) => log('error', message, ...metadata)
});

/**
 * Development-only logger that bypasses all security filters
 * Use only for debugging in development mode
 */
// Development logger only logs in development mode
export const devLogger = IS_DEVELOPMENT ? {
	debug: (message: string, ...metadata: unknown[]) => {
		if (IS_DEVELOPMENT) {
			emitRawLog('debug', message, metadata);
		}
	},
	info: (message: string, ...metadata: unknown[]) => {
		if (IS_DEVELOPMENT) {
			emitRawLog('info', message, metadata);
		}
	},
	warn: (message: string, ...metadata: unknown[]) => {
		emitRawLog('warn', message, metadata);
	},
	error: (message: string, ...metadata: unknown[]) => {
		emitRawLog('error', message, metadata);
	}
} : {
	// Production logger is no-op for debug/info
	debug: () => {},
	info: () => {},
	warn: () => {},
	error: () => {}
};
