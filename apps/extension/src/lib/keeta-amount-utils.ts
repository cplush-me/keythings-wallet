/**
 * Keeta Amount Utilities
 * Handles decimal metadata parsing and token amount formatting
 *
 * NOTE: Core formatting functions are now exported from @keetanetwork/wallet-core.
 * This file re-exports them for backward compatibility and adds extension-specific
 * utilities like token icon handling.
 */

// Re-export core amount utilities from wallet-core for backward compatibility
// New code should import directly from @keetanetwork/wallet-core
export {
	formatTokenAmount,
	formatTokenAmountWithCommas,
	formatNumberWithCommas,
	formatLargeNumber as formatNumberWithNotation,
	trimTrailingZeros as trimImmaterialDecimalZeros,
	parseDecimalStringToBigInt,
	tokenAmountToNumber,
	calculateUsdValue,
	shortenAddress
} from '@keetanetwork/wallet-core';

// Also import for internal use within this file
import {
	formatTokenAmount,
	formatTokenAmountWithCommas
} from '@keetanetwork/wallet-core';

import baseTokenIconDataUrl from '../../../../icons/keeta-logo.jpg?inline';
import { secureLogger } from './secure-logger';
import { safeParseJson } from './safe-json';
import { decodeBase64 } from './base64';
import { z } from 'zod';
import { CoinGeckoSimplePriceResponseSchema } from './coingecko-schemas';
import type { TokenFieldType } from '~/types/token';

export type MetadataRecord = { [key: string]: unknown };

export type KeetaTokenIcon = MetadataRecord & {
	type: 'badge' | 'badge-square' | 'image' | 'url';
	letter?: string;
	bgColor?: string;
	textColor?: string;
	shape?: 'circle' | 'square';
	svg?: string;
	imageData?: string;
	format?: string;
	mimeType?: string;
	url?: string; // Remote URL for icon (e.g., from Alpaca DEX logoURI)
};

const MAX_DECIMAL_PLACES = 100; // Cap decimal places to prevent excessive string operations

const isRecord = (value: unknown): value is MetadataRecord =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

// Track bad metadata payloads so we only warn once per unique base64 string
const invalidMetadataCache = new Set<string>();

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
 * Parse base64 encoded metadata
 * Uses browser-compatible base64 decoding
 */
const MetadataRecordSchema = z.record(z.string(), z.unknown());

export function parseMetadata(metadata?: string | null): MetadataRecord | null {
	if (!metadata) { return (null); }

	if (invalidMetadataCache.has(metadata)) {
		return (null);
	}

	let metadataJson: string;
	try {
		metadataJson = decodeBase64(metadata);
	} catch (error) {
		secureLogger.warn('KeetaAmountUtils: failed to decode metadata', error);
		invalidMetadataCache.add(metadata);
		return (null);
	}

	const trimmed = metadataJson.trim();
	const looksJson = trimmed.startsWith('{') || trimmed.startsWith('[');
	const hasControlChars = (() => {
		for (let index = 0; index < metadataJson.length; index += 1) {
			const code = metadataJson.charCodeAt(index);
			if ((code >= 0x00 && code <= 0x1f) || code === 0x7f) {
				return (true);
			}
		}
		return (false);
	})();

	if (!trimmed || !looksJson || hasControlChars) {
		secureLogger.warn('KeetaAmountUtils.parseMetadata: dropped non-JSON metadata');
		invalidMetadataCache.add(metadata);
		return (null);
	}

	const parsed = safeParseJson(metadataJson, MetadataRecordSchema, 'KeetaAmountUtils.parseMetadata');
	if (!parsed.success || !isRecord(parsed.data)) {
		invalidMetadataCache.add(metadata);
		return (null);
	}

	return (parsed.data);
}

/**
 * Extract decimal places from token metadata
 * Uses 'decimalPlaces' field to match the KeetaNet SDK's BaseTokenInfo interface
 */
export function extractDecimalsAndFieldTypeFromMetadata(metadata?: string): {
	decimalPlaces: number;
	fieldType: 'decimalPlaces';
} {
	const metadataObj = parseMetadata(metadata);
	if (!metadataObj) { return ({ decimalPlaces: 0, fieldType: 'decimalPlaces' }); }

	const decimalPlaces = 'decimalPlaces' in metadataObj
		? coerceNumber(metadataObj.decimalPlaces)
		: null;

	const safeDecimalPlaces = (decimalPlaces !== null && decimalPlaces >= 0 && decimalPlaces <= MAX_DECIMAL_PLACES)
		? decimalPlaces
		: 0;

	return ({ decimalPlaces: safeDecimalPlaces, fieldType: 'decimalPlaces' });
}

/**
 * Simplified version for most UI display cases
 * Uses decimalPlaces field type (matches the KeetaNet SDK)
 */
export function formatTokenAmountForDisplay(
	rawAmount: bigint,
	decimalPlaces: number = 0,
	_ignoreFieldType: 'decimalPlaces' = 'decimalPlaces'
): string {
	return (formatTokenAmount(rawAmount, decimalPlaces));
}


/**
 * Get token display name from metadata
 * V2 metadata: Uses 'name' field for display name, falls back to 'ticker'
 */
export function getTokenDisplayName(metadata?: string): string {
	const metadataObj = parseMetadata(metadata);
	if (!metadataObj) { return (''); }

	// V2: Check for 'name' field (display name)
	const name = 'name' in metadataObj ? coerceString(metadataObj.name) : null;
	if (name) { return (name); }

	// V2: Fallback to ticker
	const ticker = 'ticker' in metadataObj ? coerceString(metadataObj.ticker) : null;
	return (ticker ?? '');
}

/**
 * Get token ticker from metadata
 * V2 metadata: Uses 'ticker' field only (SDK naming convention)
 */
export function getTokenTicker(metadata?: string): string {
	const metadataObj = parseMetadata(metadata);
	if (!metadataObj) { return (''); }

	// V2: Only check 'ticker' field (SDK naming)
	const ticker = 'ticker' in metadataObj ? coerceString(metadataObj.ticker) : null;
	return (ticker ?? '');
}

/**
 * Get token access mode from metadata
 */
export function getTokenAccessModeFromMetadata(metadata?: string | null): 'private' | 'public' | null {
	const metadataObj = parseMetadata(metadata);
	if (!metadataObj) { return (null); }

	const accessMode = 'accessMode' in metadataObj ? coerceString(metadataObj.accessMode) : null;
	if (accessMode === 'private' || accessMode === 'public') {
		return (accessMode);
	}

	return (null);
}

/**
 * Keeta Token Icon Standard (KIS) utilities
 */
/**
 * Retrieves token icon data from metadata
 * V2 format: SVG preferred (iconSvg), raster fallback (icon/iconType)
 */
export function getTokenIconFromMetadata(metadata?: string): KeetaTokenIcon | null {
	const metadataObj = parseMetadata(metadata);
	if (!metadataObj) { return (null); }

	// V2: Check for SVG icon first (preferred - most efficient)
	const iconSvg = coerceString(metadataObj.iconSvg);
	if (iconSvg) {
		// Use the 'svg' field for raw SVG strings (getTokenIconDataUrl handles this)
		return ({
			type: 'image',
			svg: iconSvg,
			mimeType: 'image/svg+xml'
		});
	}

	// V2: Fallback to raster icon (icon/iconType)
	const iconData = coerceString(metadataObj.icon);
	const iconType = coerceString(metadataObj.iconType);

	if (iconData) {
		// V2 structure has icon as base64 string and iconType as mime type
		return ({
			type: 'image',
			imageData: iconData,
			mimeType: iconType ?? 'image/webp'
		});
	}

	// Alpaca DEX format: Check for logoURI (remote URL)
	const logoURI = coerceString(metadataObj.logoURI);
	if (logoURI && (logoURI.startsWith('https://') || logoURI.startsWith('http://'))) {
		return ({
			type: 'url',
			url: logoURI
		});
	}

	return (null);
}

const ALLOWED_ICON_MIME_TYPES = new Set([
	'image/svg+xml',
	'image/png',
	'image/jpeg',
	'image/gif',
	'image/webp',
	'image/avif'
]);

const SCRIPT_TAG_PATTERN = /<\s*script/iu;
const EVENT_HANDLER_PATTERN = /\son[a-z0-9-]+\s*=/giu;
const DANGEROUS_HREF_PATTERN = /\s(?:href|xlink:href)\s*=\s*['"]\s*javascript:/giu;

function sanitizeSvgMarkup(svg: string): string | null {
	if (!svg) {
		return (null);
	}
	if (SCRIPT_TAG_PATTERN.test(svg)) {
		return (null);
	}
	if (EVENT_HANDLER_PATTERN.test(svg)) {
		return (null);
	}
	if (DANGEROUS_HREF_PATTERN.test(svg)) {
		return (null);
	}
	return (svg);
}

function ensureSafeDataUrl(url: string): string | null {
	if (!url.startsWith('data:')) {
		return (null);
	}

	const match = /^data:([^;,]+)(;base64)?,(.*)$/is.exec(url);
	if (!match) {
		return (null);
	}

	const mimeType = match[1].toLowerCase();
	if (!ALLOWED_ICON_MIME_TYPES.has(mimeType)) {
		return (null);
	}

	const isBase64 = Boolean(match[2]);
	const payload = match[3];

	if (mimeType === 'image/svg+xml') {
		let svgContent = '';
		try {
			svgContent = isBase64 ? atob(payload) : decodeURIComponent(payload);
		} catch {
			return (null);
		}
		if (!sanitizeSvgMarkup(svgContent)) {
			return (null);
		}
	}

	return (`data:${mimeType}${isBase64 ? ';base64' : ''},${payload}`);
}

function createSafeDataUrlFromBase64(mimeType: string, base64Data: string): string | null {
	const normalizedMime = mimeType.toLowerCase();
	if (!ALLOWED_ICON_MIME_TYPES.has(normalizedMime)) {
		return (null);
	}

	if (normalizedMime === 'image/svg+xml') {
		try {
			const svgContent = atob(base64Data);
			if (!sanitizeSvgMarkup(svgContent)) {
				return (null);
			}
		} catch {
			return (null);
		}
	}

	return (`data:${normalizedMime};base64,${base64Data}`);
}

/**
 * Generates a data URL for the token icon
 */
export function getTokenIconDataUrl(icon: KeetaTokenIcon): string {
	// Handle URL-based icons (e.g., Alpaca DEX logoURI)
	if (icon.type === 'url' && icon.url) {
		// Return the URL directly - browser will fetch it
		return (icon.url);
	}

	if (icon.type === 'image' && icon.imageData) {
		if (icon.imageData.startsWith('data:')) {
			return (ensureSafeDataUrl(icon.imageData) ?? '');
		}

		if (icon.mimeType && !icon.imageData.includes(',')) {
			return (createSafeDataUrlFromBase64(icon.mimeType, icon.imageData) ?? '');
		}

		// Reject non data-URL sources to prevent unexpected remote loads
		return ('');
	}

	if (icon.svg) {
		const sanitized = sanitizeSvgMarkup(icon.svg);
		if (!sanitized) {
			return ('');
		}
		try {
			const base64 = btoa(sanitized);
			return (createSafeDataUrlFromBase64('image/svg+xml', base64) ?? '');
		} catch {
			return ('');
		}
	}

	return ('');
}

/**
 * Creates a fallback badge icon when no custom icon is available
 */
export function createFallbackTokenIcon(symbol: string): KeetaTokenIcon {
	const letter = symbol.charAt(0).toUpperCase();
	const colors = [
		{ bg: '#ff6b35', text: '#ffffff' }, // Orange
		{ bg: '#007acc', text: '#ffffff' }, // Blue
		{ bg: '#28a745', text: '#ffffff' }, // Green
		{ bg: '#dc3545', text: '#ffffff' }, // Red
		{ bg: '#6f42c1', text: '#ffffff' } // Purple
	];

	// Use symbol length to determine color (simple hash)
	const colorIndex = symbol.length % colors.length;
	const color = colors[colorIndex];

	return ({
		type: 'badge',
		letter,
		bgColor: color.bg,
		textColor: color.text,
		shape: 'circle',
		svg: `<svg width="64" height="64" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><circle cx="32" cy="32" r="30" fill="${color.bg}"/><text x="32" y="40" font-family="Arial, sans-serif" font-size="24" font-weight="bold" text-anchor="middle" fill="${color.text}">${letter}</text></svg>`
	});
}

/**
 * Creates KIS metadata for the Keeta base token (KTA)
 * This provides a consistent icon for the base token across the application
 */
export function createBaseTokenKIS(): KeetaTokenIcon {
	return ({
		type: 'image',
		imageData: baseTokenIconDataUrl,
		mimeType: 'image/jpeg',
		format: 'data-url'
	});
}

/**
 * Gets KIS icon for base token (KTA) - provides consistent base token icon
 */
export function getBaseTokenIcon(): KeetaTokenIcon | null {
	return (createBaseTokenKIS());
}

/**
 * KTA Price Data from CoinGecko API
 */
export interface KtaPriceData {
	price: number;
	change24h: number;
	lastUpdated: number;
}

/**
 * Fetches KTA price data from CoinGecko API
 */
export async function fetchKtaPriceData(): Promise<KtaPriceData | null> {
	try {
		const response = await fetch(
			'https://api.coingecko.com/api/v3/simple/price?ids=keeta&vs_currencies=usd&include_24hr_change=true'
		);

		if (!response.ok) {
			throw (new Error(`CoinGecko API error: ${response.status}`));
		}

		const payload: unknown = await response.json();
		const parsed = CoinGeckoSimplePriceResponseSchema.safeParse(payload);

		if (!parsed.success) {
			secureLogger.warn('Invalid CoinGecko price payload for KTA data', JSON.stringify(parsed.error));
			return (null);
		}

		const priceData = parsed.data.keeta;

		return ({
			price: priceData.usd,
			change24h: priceData.usd_24h_change ?? 0,
			lastUpdated: Date.now()
		});
	} catch (error) {
		secureLogger.warn('Failed to fetch KTA price data:', error);
		return (null);
	}
}

/**
 * Calculates USD value for KTA amount
 */
export function calculateKtaUsdValue(
	ktaAmount: bigint,
	ktaPrice: number,
	decimalPlaces: number = 9,
	_ignoreFieldType: TokenFieldType = 'decimalPlaces'
): number {
	// Convert KTA amount to decimal representation
	const divisor = 10n ** BigInt(decimalPlaces);
	const quotient = Number(ktaAmount / divisor);
	const remainder = Number(ktaAmount % divisor);
	const decimalAmount = quotient + (remainder / Math.pow(10, decimalPlaces));

	return (decimalAmount * ktaPrice);
}

/**
 * Formats KTA amount with USD value and 24h change
 */
export function formatKtaWithUsdValue(
	ktaAmount: bigint,
	ktaPriceData: KtaPriceData | null,
	decimalPlaces: number = 9,
	_ignoreFieldType: TokenFieldType = 'decimalPlaces'
): { amount: string; usdValue: string; change24h: string; changeColor: string } {
	const formattedAmount = formatTokenAmountWithCommas(ktaAmount, decimalPlaces);

	if (!ktaPriceData) {
		return ({
			amount: formattedAmount,
			usdValue: '—',
			change24h: '—',
			changeColor: 'price-change-neutral'
		});
	}

	const usdValue = calculateKtaUsdValue(ktaAmount, ktaPriceData.price, decimalPlaces);
	const formattedUsdValue = usdValue.toFixed(2);

	const change24h = ktaPriceData.change24h;
	const changeSign = change24h > 0 ? '+' : '';
	const formattedChange = `${changeSign}${change24h.toFixed(2)}%`;

	// Green for positive, red for negative, muted for zero/no change
	const changeColor = change24h > 0
		? 'price-change-positive'
		: change24h < 0
			? 'price-change-negative'
			: 'price-change-neutral';

	return ({
		amount: formattedAmount,
		usdValue: `$${formattedUsdValue}`,
		change24h: ` (${formattedChange} 24h)`,
		changeColor
	});
}
