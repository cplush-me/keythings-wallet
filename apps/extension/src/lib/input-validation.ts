/**
 * Input Validation Utilities for Keeta Wallet API
 *
 * Provides comprehensive validation for all user inputs to prevent:
 * - Invalid addresses
 * - Out-of-bounds amounts
 * - Oversized messages and data
 * - Injection attacks
 * - DoS via resource exhaustion
 */

import { makeSerializedError, KETA_ERROR_CODES, isSerializedError } from './wallet-provider';
import { Schema, Either } from 'effect';

// ============================================================================
// Constants
// ============================================================================

/**
 * Maximum safe amount for transactions (10^18 base units)
 * This prevents overflow attacks and unrealistic transaction values
 */
export const MAX_SAFE_AMOUNT = BigInt('1000000000000000000');

/**
 * Minimum amount is zero (negative amounts not allowed)
 */
export const MIN_SAFE_AMOUNT = BigInt('0');

/**
 * Maximum message length for signing (4KB)
 * Prevents memory exhaustion and UI freezing
 */
export const MAX_MESSAGE_LENGTH = 4096;

/**
 * Maximum transaction data length (64KB)
 * Reasonable limit for smart contract interactions
 */
export const MAX_TX_DATA_LENGTH = 65536;

/**
 * Maximum supported decimal precision for amount parsing.
 *
 * Values beyond this limit overflow floating point exponentiation and lead to
 * pathological BigInt allocations. Setting a conservative ceiling protects the
 * wallet from DoS vectors while still supporting assets with high precision.
 */
export const MAX_DECIMAL_PRECISION = 30;

/**
 * Valid Keeta address prefixes
 */
export const VALID_ADDRESS_PREFIXES: readonly ['keeta_', 'kta_'] = ['keeta_', 'kta_'];

/**
 * Minimum and maximum address length (excluding prefix)
 * Based on base32-encoded public keys
 */
export const MIN_ADDRESS_LENGTH = 50;
export const MAX_ADDRESS_LENGTH = 100;


// ============================================================================
// Amount Validation
// ============================================================================

// ============================================================================
// Address Validation
// ============================================================================

export const KeetaAddressSchema = Schema.String.pipe(
	Schema.filter((value) => value.trim() !== '', { message: () => 'Address must be a non-empty string' }),
	Schema.filter(
		(value) => VALID_ADDRESS_PREFIXES.some((prefix) => value.startsWith(prefix)),
		{ message: () => `Invalid address format. Expected prefix: ${VALID_ADDRESS_PREFIXES.join(' or ')}` }
	),
	Schema.filter(
		(value: string) => {
			const prefixIndex = value.indexOf('_');
			return (prefixIndex !== -1 && prefixIndex !== value.length - 1);
		},
		{ message: () => 'Invalid address encoding. Must include prefix separator' }
	),
	Schema.filter(
		(value: string) => {
			const ADDRESS_BODY_PATTERN = /^[a-z2-7]+$/;
			const prefixIndex = value.indexOf('_');
			const addressBody = value.slice(prefixIndex + 1);
			return (ADDRESS_BODY_PATTERN.test(addressBody));
		},
		{ message: () => 'Invalid address encoding. Must be base32 (lowercase a-z, 2-7)' }
	),
	Schema.filter(
		(value: string) => {
			const prefixIndex = value.indexOf('_');
			const addressBody = value.slice(prefixIndex + 1);
			return (addressBody.length >= MIN_ADDRESS_LENGTH);
		},
		{ message: () => `Address too short. Minimum length: ${MIN_ADDRESS_LENGTH} characters` }
	),
	Schema.filter(
		(value: string) => {
			const prefixIndex = value.indexOf('_');
			const addressBody = value.slice(prefixIndex + 1);
			return (addressBody.length <= MAX_ADDRESS_LENGTH);
		},
		{ message: () => `Address too long. Maximum length: ${MAX_ADDRESS_LENGTH} characters` }
	)
);

/**
 * Validates a Keeta address format
 *
 * Expected format: keeta_<base32> or kta_<base32>
 * where <base32> is a base32-encoded public key (lowercase a-z, 2-7)
 *
 * @param address - The address to validate
 * @throws {SerializedKeetaError} If address is invalid
 *
 * @example
 * validateKeetaAddress('keeta_aabszsbrqppriqddrkptq5awubshpq3cgsoi4rc624xm6phdt74vo5w7wipwtmi')
 * // Returns without error
 *
 * validateKeetaAddress('invalid_address')
 * // Throws: Invalid address format
 */
export function validateKeetaAddress(address: string): void {
	const result = Schema.validateEither(KeetaAddressSchema)(address);
	if (Either.isLeft(result)) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			String(result.left)
		));
	}
}

/**
 * Detects potential phishing patterns in messages
 *
 * @param message - The message to analyze
 * @returns Warning message if phishing patterns detected, null otherwise
 */
export function detectPhishingPatterns(message: string): string | null {
	const phishingPatterns: { pattern: RegExp; warning: string }[] = [
		{
			pattern: /sign\s+in|login|authenticate/i,
			warning: 'Message appears to request login or authentication'
		},
		{
			pattern: /transfer\s+all|send\s+all/i,
			warning: 'Message requests transfer of all funds'
		},
		{
			pattern: /claim\s+reward|claim\s+prize|claim\s+airdrop/i,
			warning: 'Message mentions claiming rewards (common phishing)'
		},
		{
			pattern: /verify\s+account|verify\s+wallet/i,
			warning: 'Message requests account verification'
		},
		{
			pattern: /urgent|expire|expiring|limited\s+time/i,
			warning: 'Message uses urgency language'
		},
		{
			pattern: /approve\s+unlimited|approve\s+max/i,
			warning: 'Message requests unlimited approval'
		}
	];

	for (const { pattern, warning } of phishingPatterns) {
		if (pattern.test(message)) {
			return (`WARNING: ${warning}`);
		}
	}

	// Detect any non-ASCII characters without regex to satisfy no-control-regex
	for (let i = 0; i < message.length; i += 1) {
		const code = message.charCodeAt(i);
		if (code > 0x7f) {
			return ('WARNING: Message contains non-ASCII characters (possible homograph attack)');
		}
	}

	// Check for excessive length (might be trying to hide content)
	if (message.length > 1000) {
		return ('WARNING: Message is unusually long');
	}

	return (null);
}

// ============================================================================
// Amount Validation
// ============================================================================

/**
 * Validates a transaction amount is within safe bounds
 *
 * Checks:
 * - Amount is not negative
 * - Amount does not exceed maximum safe value
 * - Amount is a valid BigInt
 *
 * @param amount - The amount to validate (as BigInt)
 * @throws {SerializedKeetaError} If amount is invalid or out of bounds
 *
 * @example
 * SafeAmountSchema.parse(BigInt('1000000000'))
 * // Returns without error
 *
 * SafeAmountSchema.parse(BigInt('-100'))
 * // Throws: Amount cannot be negative
 *
 * SafeAmountSchema.parse(BigInt('9999999999999999999'))
 * // Throws: Amount exceeds maximum safe value
 *
 * NOTE: Use SafeAmountSchema.parse() instead
 */
export function validateAmount(amount: bigint): void {
	let message = '';
	if (amount < MIN_SAFE_AMOUNT) {
		message = 'Amount cannot be negative';
	} else if (amount > MAX_SAFE_AMOUNT) {
		message = `Amount exceeds maximum safe value (${MAX_SAFE_AMOUNT.toString()})`;
	}

	if (message) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			message
		));
	}
}

/**
 * Safely parses and validates an amount string to BigInt
 *
 * Supports:
 * - Hexadecimal strings (0x prefix)
 * - Decimal strings with optional fractional part
 * - Plain numeric strings
 *
 * @param amount - The amount string to parse
 * @param decimals - Number of decimal places (default: 9 for KTA)
 * @returns Parsed and validated BigInt amount
 * @throws {SerializedKeetaError} If parsing fails or amount is invalid
 */
export function parseAndValidateAmount(amount: string, decimals = 9): bigint {
	if (typeof amount !== 'string') {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Amount must be a string'
		));
	}

	const trimmed = amount.trim();
	if (!trimmed) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Amount cannot be empty'
		));
	}

	if (!Number.isFinite(decimals) || !Number.isInteger(decimals) || decimals < 0) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Decimal precision must be a non-negative integer'
		));
	}

	if (decimals > MAX_DECIMAL_PRECISION) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			`Decimal precision exceeds supported maximum (${MAX_DECIMAL_PRECISION})`
		));
	}

	let value: bigint;

	try {
		// Hexadecimal format (0x...)
		if (trimmed.startsWith('0x') || trimmed.startsWith('0X')) {
			value = BigInt(trimmed);
		}
		// Decimal format with optional fractional part
		else if (/^\d+(\.\d+)?$/.test(trimmed)) {
			const [whole, fractional = ''] = trimmed.split('.');
			const decimalsBigInt = BigInt(decimals);
			const scale = 10n ** decimalsBigInt;
			const base = BigInt(whole) * scale;

			if (!fractional) {
				value = base;
			} else {
				// Pad or truncate fractional part to match decimal places
				if (fractional.length > decimals) {
					throw (makeSerializedError(
						KETA_ERROR_CODES.UNKNOWN_ERROR,
						`Amount has more decimal places (${fractional.length}) than supported (${decimals})`
					));
				}

				const normalizedFractional = fractional.padEnd(decimals, '0');
				const fraction = normalizedFractional ? BigInt(normalizedFractional) : 0n;
				value = base + fraction;
			}
		}
		// Plain numeric string
		else if (/^\d+$/.test(trimmed)) {
			value = BigInt(trimmed);
		}
		// Invalid format
		else {
			throw (new Error('Invalid amount format'));
		}
	} catch (error) {
		if (isSerializedError(error)) {
			throw (error);
		}

		const isErrorWithMessage = (v: unknown): v is { message: string } => {
			if (typeof v !== 'object' || v === null) { return (false); }
			const m: unknown = Reflect.get(v, 'message');
			return (typeof m === 'string');
		};

		const parseMessage =
			error instanceof Error
				? error.message
				: isErrorWithMessage(error)
					? error.message
					: 'Unknown error';

		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			`Failed to parse amount: ${parseMessage}`
		));
	}

	// Validate bounds
	if (value < MIN_SAFE_AMOUNT) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Amount cannot be negative'
		));
	} else if (value > MAX_SAFE_AMOUNT) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			`Amount exceeds maximum safe value (${MAX_SAFE_AMOUNT.toString()})`
		));
	}

	return (value);
}

/**
 * Validates a message for signing
 *
 * Checks:
 * - Message is not empty
 * - Message does not exceed maximum length
 * - Message is valid UTF-8
 * - Optional: Check for phishing patterns
 *
 * @param message - The message to validate
 * @param checkPhishing - Whether to check for phishing patterns (default: true)
 * @returns Warning message if phishing detected, null otherwise
 * @throws {SerializedKeetaError} If message is invalid
 */
export function validateSignMessage(message: string, checkPhishing = true): string | null {
	if (typeof message !== 'string') {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Message must be a string'
		));
	}

	if (message.length === 0) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Message cannot be empty'
		));
	}

	if (message.length > MAX_MESSAGE_LENGTH) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			`Message too long (max ${MAX_MESSAGE_LENGTH} characters, got ${message.length})`
		));
	}

	// Validate UTF-8 encoding
	try {
		new TextEncoder().encode(message);
	} catch {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Message contains invalid UTF-8 characters'
		));
	}

	// Check for phishing patterns
	if (checkPhishing) {
		return (detectPhishingPatterns(message));
	}

	return (null);
}

/**
 * Detects common phishing patterns in messages
 *
 * Patterns detected:
 * - Login/authentication requests
 * - Transfer/claim language
 * - Urgency/expiration language
 * - Non-ASCII characters (homograph attacks)
 *
 * @param message - The message to check
 * @returns Warning message if suspicious pattern found, null otherwise
 */

// ============================================================================
// Transaction Data Validation
// ============================================================================

/**
 * Validates transaction data field
 *
 * Checks:
 * - Data does not exceed maximum length
 * - Data is properly hex-encoded (if non-empty)
 *
 * @param data - The transaction data to validate
 * @throws {SerializedKeetaError} If data is invalid
 */
export function validateTransactionData(data: string): void {
	if (typeof data !== 'string') {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Transaction data must be a string'
		));
	}

	if (data.length > MAX_TX_DATA_LENGTH) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			`Transaction data too large (max ${MAX_TX_DATA_LENGTH} bytes, got ${data.length})`
		));
	}

	// If data is provided, validate hex encoding
	if (data.length > 0) {
		const hexPattern = /^(0x)?[0-9a-fA-F]*$/;
		if (!hexPattern.test(data)) {
			throw (makeSerializedError(
				KETA_ERROR_CODES.UNKNOWN_ERROR,
				'Transaction data must be hex-encoded'
			));
		}

		const payload = data.startsWith('0x') || data.startsWith('0X') ? data.slice(2) : data;
		if (payload.length % 2 !== 0) {
			throw (makeSerializedError(
				KETA_ERROR_CODES.UNKNOWN_ERROR,
				'Transaction data hex payload must have an even length'
			));
		}

		if (payload.length > 0 && /^0+$/i.test(payload)) {
			throw (makeSerializedError(
				KETA_ERROR_CODES.UNKNOWN_ERROR,
				'Transaction data cannot be entirely zeroed'
			));
		}
	}
}

// ============================================================================
// Nonce Validation
// ============================================================================

/**
 * Validates a transaction nonce
 *
 * Checks:
 * - Nonce is numeric
 * - Nonce is non-negative
 * - Nonce is within reasonable bounds
 *
 * @param nonce - The nonce string to validate
 * @throws {SerializedKeetaError} If nonce is invalid
 */
export function validateNonce(nonce: string): void {
	if (typeof nonce !== 'string') {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Nonce must be a string'
		));
	}

	// Parse as number (support hex and decimal)
	let nonceValue: number;
	try {
		if (nonce.startsWith('0x') || nonce.startsWith('0X')) {
			nonceValue = parseInt(nonce, 16);
		} else {
			nonceValue = parseInt(nonce, 10);
		}
	} catch {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Invalid nonce format'
		));
	}

	if (!Number.isFinite(nonceValue) || nonceValue < 0) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Nonce must be a non-negative number'
		));
	}

	// Reasonable upper bound (prevent overflow)
	const MAX_NONCE = Number.MAX_SAFE_INTEGER;
	if (nonceValue > MAX_NONCE) {
		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			'Nonce exceeds maximum safe value'
		));
	}
}
