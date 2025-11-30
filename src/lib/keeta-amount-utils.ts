/**
 * Keeta Amount Utilities
 * Handles decimal metadata parsing and token amount formatting
 */

import baseTokenIconDataUrl from '../../icons/TLEOfKos_400x400.jpg?inline';
import { secureLogger } from './secure-logger';
import { safeParseJson } from './safe-json';
import { decodeBase64 } from './base64';
import { z } from 'zod';
import { CoinGeckoSimplePriceResponseSchema } from './coingecko-schemas';
import type { TokenFieldType } from '~/types/token';

export type MetadataRecord = { [key: string]: unknown };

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
  if (value && typeof (value as { toString?: () => string }).toString === 'function') {
    const str = (value as { toString: () => string }).toString();
    return (typeof str === 'string' ? str : null);
  }
  return (null);
};

export type CanonicalTokenFields = {
  ticker: string;
  decimalPlaces: number | null;
  fieldType: TokenFieldType;
};

/**
 * Normalize token-like inputs to canonical SDK naming.
 * Accepts legacy fields (symbol/decimals) but returns ticker/decimalPlaces only.
 */
export function normalizeTokenFields(value: unknown): CanonicalTokenFields {
  if (value === null || value === undefined || typeof value !== 'object') {
    return ({ ticker: '', decimalPlaces: null, fieldType: 'decimalPlaces' });
  }

  const record = value as Record<string, unknown>;
  const tickerCandidate = coerceString(
    'ticker' in record ? record.ticker : ('symbol' in record ? record.symbol : ('name' in record ? record.name : null))
  );

  const decimalSource = 'decimalPlaces' in record
    ? record.decimalPlaces
    : ('decimals' in record ? record.decimals : undefined);

  const decimalPlaces = coerceNumber(decimalSource);
  const normalisedDecimals = decimalPlaces !== null && Number.isInteger(decimalPlaces) && decimalPlaces >= 0
    ? Math.trunc(decimalPlaces)
    : null;

  return ({
    ticker: tickerCandidate ?? '',
    decimalPlaces: normalisedDecimals,
    fieldType: 'decimalPlaces'
  });
}

/**
 * Parse base64 encoded metadata
 * Uses browser-compatible base64 decoding
 */
const MetadataRecordSchema = z.record(z.string(), z.unknown());

export function parseMetadata(metadata?: string | null): MetadataRecord | null {
  if (!metadata) { return (null); }

  try {
    const metadataJson = decodeBase64(metadata);
    const parsed = safeParseJson(metadataJson, MetadataRecordSchema, 'KeetaAmountUtils.parseMetadata');
    return (parsed.success && isRecord(parsed.data) ? parsed.data : null);
  } catch (error) {
    secureLogger.warn('KeetaAmountUtils: failed to decode metadata', error);
    return (null);
  }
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
  if (decimalPlaces !== null && decimalPlaces >= 0) {
    return ({ decimalPlaces, fieldType: 'decimalPlaces' });
  }

  return ({ decimalPlaces: 0, fieldType: 'decimalPlaces' });
}

/**
 * Format token amount for display with proper decimal handling
 * Divides by 10^decimalPlaces to convert from raw blockchain amount to display value
 * @param rawAmount - Raw BigInt amount from blockchain
 * @param decimalPlaces - Decimal places from token metadata (0 if not available)
 * @param _fieldType - Deprecated parameter, kept for API compatibility
 */
export function formatTokenAmount(
  rawAmount: bigint,
  decimalPlaces: number = 0,
  _fieldType: 'decimalPlaces' = 'decimalPlaces'
): string {
  const amount = BigInt(rawAmount);

  if (decimalPlaces === 0) {
    return (amount.toString());
  }

  // Divide by 10^decimalPlaces
  // Example: 14896999999 with decimalPlaces=9 → 14.896999999
  const divisor = 10n ** BigInt(decimalPlaces);
  const quotient = amount / divisor;
  const remainder = amount % divisor;

  if (remainder === 0n) {
    return (quotient.toString());
  }

  // Format with proper decimal places
  const remainderStr = remainder.toString().padStart(decimalPlaces, '0');
  const displayFractional = remainderStr.replace(/0+$/, '');

  if (displayFractional === '') {
    return (quotient.toString());
  }

  return (`${quotient}.${displayFractional}`);
}

/**
 * Formats numbers with comma separators for better readability
 * Used for displaying large numbers with comma separators (e.g., 1,000,000)
 */
export function formatNumberWithCommas(value: bigint | number | string): string {
  let numStr: string;

  if (typeof value === 'bigint') {
    numStr = value.toString();
  } else if (typeof value === 'number') {
    numStr = value.toString();
  } else {
    numStr = value;
  }

  // Split into integer and decimal parts
  const [integerPart, decimalPart] = numStr.split('.');

  // Add commas to integer part
  const formattedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  // Return formatted number with decimal part if it exists
  return (decimalPart !== undefined ? `${formattedInteger}.${decimalPart}` : formattedInteger);
}

/**
 * Removes trailing zeros from the decimal portion of a formatted number string.
 * If the fractional part becomes empty after trimming, the decimal point is removed entirely.
 */
function trimImmaterialDecimalZeros(value: string): string {
  if (!value.includes('.')) {
    return (value);
  }

  const [integerPart, decimalPart] = value.split('.', 2);
  const trimmedDecimals = decimalPart.replace(/0+$/, '');

  if (trimmedDecimals.length === 0) {
    return (integerPart);
  }

  return (`${integerPart}.${trimmedDecimals}`);
}

/**
 * Simplified version for most UI display cases
 * Uses decimalPlaces field type (matches the KeetaNet SDK)
 */
export function formatTokenAmountForDisplay(
  rawAmount: bigint,
  decimalPlaces: number = 0,
  _fieldType: 'decimalPlaces' = 'decimalPlaces'
): string {
  return (formatTokenAmount(rawAmount, decimalPlaces));
}

/**
 * Format token amount with commas for better readability
 */
export function formatTokenAmountWithCommas(
  rawAmount: bigint,
  decimalPlaces: number = 0,
  _fieldType: 'decimalPlaces' = 'decimalPlaces'
): string {
  const formatted = formatTokenAmount(rawAmount, decimalPlaces);
  const withCommas = formatNumberWithCommas(formatted);
  return (trimImmaterialDecimalZeros(withCommas));
}

/**
 * Parse decimal string to BigInt using proper token decimals
 */
const DECIMAL_SEGMENT_PATTERN = /^\d*$/;

const normaliseDecimalInput = (
  decimalString: string
): { sign: 1n | -1n; integerPart: string; fractionalPart: string } | null => {
  if (!decimalString) {
    return (null);
  }

  const trimmed = decimalString.trim();
  if (!trimmed) {
    return (null);
  }

  const cleanString = trimmed.replace(/,/g, '');
  const firstChar = cleanString[0];
  const hasExplicitSign = firstChar === '-' || firstChar === '+';
  const sign: 1n | -1n = firstChar === '-' ? -1n : 1n;
  const unsigned = hasExplicitSign ? cleanString.slice(1) : cleanString;

  if (!unsigned) {
    return (null);
  }

  const dotCount = (unsigned.match(/\./g) ?? []).length;
  if (dotCount > 1) {
    throw (new Error('Invalid decimal amount'));
  }

  const [rawIntegerPart = '', rawFractionalPart = ''] = unsigned.split('.', 2);

  if (
    !DECIMAL_SEGMENT_PATTERN.test(rawIntegerPart) ||
    !DECIMAL_SEGMENT_PATTERN.test(rawFractionalPart) ||
    (rawIntegerPart === '' && rawFractionalPart === '')
  ) {
    throw (new Error('Invalid decimal amount'));
  }

  const integerPart = rawIntegerPart === '' ? '0' : rawIntegerPart;
  const fractionalPart = rawFractionalPart;

  return ({
    sign,
    integerPart,
    fractionalPart
  });
};

/**
 * Parse decimal string to BigInt using proper token decimal places
 * Multiplies by 10^decimalPlaces to convert from display value to raw blockchain amount
 */
export function parseDecimalStringToBigInt(
  decimalString: string,
  decimalPlaces: number = 0,
  _fieldType: 'decimalPlaces' = 'decimalPlaces'
): bigint {
  const normalised = normaliseDecimalInput(decimalString);

  if (!normalised) {
    return (0n);
  }

  const { sign, integerPart, fractionalPart } = normalised;

  if (decimalPlaces >= 0) {
    const overflow = fractionalPart.slice(decimalPlaces);
    const hasPrecisionOverflow = overflow.replace(/0+$/u, '').length > 0;
    if (hasPrecisionOverflow) {
      throw (new Error('Input exceeds token precision'));
    }
  }

  const multiplier = 10n ** BigInt(decimalPlaces);
  const truncatedFraction = fractionalPart.slice(0, decimalPlaces);
  const paddedFraction = truncatedFraction.padEnd(decimalPlaces, '0');
  const fractionalValue = decimalPlaces === 0 || paddedFraction === '' ? 0n : BigInt(paddedFraction);
  return (sign * (BigInt(integerPart) * multiplier + fractionalValue));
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
export type KeetaTokenIcon = MetadataRecord & {
  type: 'badge' | 'badge-square' | 'image';
  letter?: string;
  bgColor?: string;
  textColor?: string;
  shape?: 'circle' | 'square';
  svg?: string;
  imageData?: string;
  format?: string;
  mimeType?: string;
};

const isOptionalString = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string';

const isValidShape = (value: unknown): value is KeetaTokenIcon['shape'] =>
  value === undefined || value === 'circle' || value === 'square';

const _isKeetaTokenIcon = (icon: MetadataRecord): icon is KeetaTokenIcon => {
  const type = icon.type;
  if (type !== 'badge' && type !== 'badge-square' && type !== 'image') {
    return (false);
  }

  if (!isValidShape(icon.shape)) {
    return (false);
  }

  const optionalStringKeys = [
    'letter',
    'bgColor',
    'textColor',
    'svg',
    'imageData',
    'format',
    'mimeType'
  ] as const;

  return (optionalStringKeys.every(key => isOptionalString(icon[key])));
};

/**
 * Retrieves token icon data from metadata
 * V2 format: SVG preferred (iconSvg), raster fallback (icon/iconType)
 */
export function getTokenIconFromMetadata(metadata?: string): KeetaTokenIcon | null {
  const metadataObj = parseMetadata(metadata);
  if (!metadataObj) { return (null); }

  // V2: Check for SVG icon first (preferred - most efficient)
  const hasIconSvg = 'iconSvg' in metadataObj && typeof metadataObj.iconSvg === 'string';
  if (hasIconSvg) {
    // Use the 'svg' field for raw SVG strings (getTokenIconDataUrl handles this)
    return ({
      type: 'image',
      svg: metadataObj.iconSvg as string,
      mimeType: 'image/svg+xml'
    });
  }

  // V2: Fallback to raster icon (icon/iconType)
  const hasIconData = 'icon' in metadataObj && typeof metadataObj.icon === 'string';
  const hasIconType = 'iconType' in metadataObj && typeof metadataObj.iconType === 'string';

  if (hasIconData) {
    // V2 structure has icon as base64 string and iconType as mime type
    return ({
      type: 'image',
      imageData: metadataObj.icon as string,
      mimeType: hasIconType ? (metadataObj.iconType as string) : 'image/webp'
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
 * Formats large numbers with scientific notation for compact display
 * Used for displaying very large numbers (>1T) in scientific notation (e.g., 1.3 x 10^10)
 */
export function formatNumberWithNotation(value: bigint | number | string): string {
  let num: number;

  if (typeof value === 'bigint') {
    // Convert bigint to number, but handle very large numbers
    if (value > Number.MAX_SAFE_INTEGER) {
      // For very large bigints, use string manipulation
      const numStr = value.toString();
      const length = numStr.length;

      // If number is larger than 1 trillion (13 digits), use scientific notation
      if (length > 12) {
        const coefficient = parseFloat(numStr.substring(0, 3) + '.' + numStr.substring(3, 5));
        const exponent = length - 1;
        return (`${coefficient} x 10^${exponent}`);
      }
      num = Number(value);
    } else {
      num = Number(value);
    }
  } else if (typeof value === 'number') {
    num = value;
  } else {
    num = parseFloat(value);
  }

  // If number is larger than 1 trillion (1,000,000,000,000), use scientific notation
  if (num >= 1e12) {
    const exponent = Math.floor(Math.log10(num));
    const coefficient = num / Math.pow(10, exponent);
    // Round to 1 decimal place
    const roundedCoefficient = Math.round(coefficient * 10) / 10;
    return (`${roundedCoefficient} x 10^${exponent}`);
  }

  // For smaller numbers, use comma formatting
  return (formatNumberWithCommas(value));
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
      secureLogger.warn('Invalid CoinGecko price payload for KTA data', z.treeifyError(parsed.error));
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
  _fieldType: TokenFieldType = 'decimalPlaces'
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
  _fieldType: TokenFieldType = 'decimalPlaces'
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
