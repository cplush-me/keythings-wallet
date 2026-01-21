/**
 * Token Metadata Utilities
 * Functions for parsing and extracting token metadata from on-chain data
 */

import { Schema, Either } from 'effect';
import { decodeBase64 } from '../utils/base64.js';

export type MetadataRecord = { [key: string]: unknown };

export type TokenFieldType = 'decimalPlaces';

const MAX_DECIMAL_PLACES = 100;

const MetadataRecordSchema = Schema.Record({ key: Schema.String, value: Schema.Unknown });

const isRecord = (value: unknown): value is MetadataRecord =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const coerceNumber = (value: unknown): number | null => {
	if (typeof value === 'number' && Number.isFinite(value)) {
		return (value);
	}
	if (typeof value === 'string' && value.trim().length > 0) {
		const parsed = Number(value);
		return (Number.isFinite(parsed) ? parsed : null);
	}
	return (null);
};

const coerceString = (value: unknown): string | null => {
	if (typeof value === 'string') {
		return (value);
	}
	if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
		return (String(value));
	}
	return (null);
};

/**
 * Parse base64 encoded token metadata
 *
 * @param metadata - Base64 encoded metadata string from chain
 * @returns Parsed metadata object or null if invalid
 */
export function parseTokenMetadata(metadata?: string | null): MetadataRecord | null {
	if (!metadata) {
		return (null);
	}

	let metadataJson: string;
	try {
		metadataJson = decodeBase64(metadata);
	} catch {
		return (null);
	}

	let parsed: unknown;
	try {
		// eslint-disable-next-line no-restricted-syntax
		parsed = JSON.parse(metadataJson);
	} catch {
		return (null);
	}

	const validation = Schema.validateEither(MetadataRecordSchema)(parsed);
	if (Either.isLeft(validation) || !isRecord(validation.right)) {
		return (null);
	}

	return (validation.right);
}

/**
 * Extract decimal places and field type from token metadata
 *
 * @param metadata - Base64 encoded metadata string
 * @returns Object with decimalPlaces and fieldType
 */
export function extractDecimalsFromMetadata(metadata?: string | null): {
	decimalPlaces: number;
	fieldType: TokenFieldType;
} {
	const metadataObj = parseTokenMetadata(metadata);
	if (!metadataObj) {
		return ({ decimalPlaces: 0, fieldType: 'decimalPlaces' });
	}

	const decimalPlaces = 'decimalPlaces' in metadataObj
		? coerceNumber(metadataObj.decimalPlaces)
		: null;

	const safeDecimalPlaces = (decimalPlaces !== null && decimalPlaces >= 0 && decimalPlaces <= MAX_DECIMAL_PLACES)
		? decimalPlaces
		: 0;

	return ({ decimalPlaces: safeDecimalPlaces, fieldType: 'decimalPlaces' });
}

/**
 * Get token display name from metadata
 * Uses 'name' field, falls back to 'ticker'
 *
 * @param metadata - Base64 encoded metadata string
 * @returns Display name or empty string
 */
export function getTokenDisplayName(metadata?: string | null): string {
	const metadataObj = parseTokenMetadata(metadata);
	if (!metadataObj) {
		return ('');
	}

	const name = 'name' in metadataObj ? coerceString(metadataObj.name) : null;
	if (name) {
		return (name);
	}

	const ticker = 'ticker' in metadataObj ? coerceString(metadataObj.ticker) : null;
	return (ticker ?? '');
}

/**
 * Get token ticker symbol from metadata
 *
 * @param metadata - Base64 encoded metadata string
 * @returns Ticker symbol or empty string
 */
export function getTokenTicker(metadata?: string | null): string {
	const metadataObj = parseTokenMetadata(metadata);
	if (!metadataObj) {
		return ('');
	}

	const ticker = 'ticker' in metadataObj ? coerceString(metadataObj.ticker) : null;
	return (ticker ?? '');
}

/**
 * Get token currency code from metadata (e.g., "USD", "EUR")
 *
 * @param metadata - Base64 encoded metadata string
 * @returns Currency code or undefined
 */
export function getTokenCurrencyCode(metadata?: string | null): string | undefined {
	const metadataObj = parseTokenMetadata(metadata);
	if (!metadataObj) {
		return (undefined);
	}

	const currencyCode = 'currencyCode' in metadataObj ? coerceString(metadataObj.currencyCode) : null;
	return (currencyCode ?? undefined);
}

/**
 * Get token access mode from metadata
 *
 * @param metadata - Base64 encoded metadata string
 * @returns 'private', 'public', or null if not specified
 */
export function getTokenAccessMode(metadata?: string | null): 'private' | 'public' | null {
	const metadataObj = parseTokenMetadata(metadata);
	if (!metadataObj) {
		return (null);
	}

	const accessMode = 'accessMode' in metadataObj ? coerceString(metadataObj.accessMode) : null;
	if (accessMode === 'private' || accessMode === 'public') {
		return (accessMode);
	}

	return (null);
}

/**
 * Token info structure for UI display
 */
export interface TokenInfo {
	address: string;
	ticker: string;
	name: string;
	decimalPlaces: number;
	fieldType: TokenFieldType;
	currencyCode?: string;
	metadata?: string;
	isBaseToken?: boolean;
}

// Note: mergeTokenMetadata is exported from keeta-sdk.ts - use that for merging metadata
