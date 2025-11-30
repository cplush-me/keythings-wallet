/**
 * Token decimal field type - aligned with the KeetaNet SDK's BaseTokenInfo.decimalPlaces
 * The SDK uses 'decimalPlaces' exclusively for token decimal metadata.
 */
export type TokenFieldType = 'decimalPlaces';

/**
 * V2 Token Metadata Schema - aligned 1:1 with KeetaNet SDK.
 * This is the on-chain metadata JSON structure (base64 encoded in AccountInfo.metadata).
 *
 * Field naming follows SDK conventions:
 * - `ticker` (not `symbol`) - short token symbol
 * - `decimalPlaces` (number) - decimal precision
 * - `name` - display name (long form)
 * - `accessMode` - visibility setting
 * - `iconSvg` - SVG vector icon (preferred, most efficient)
 * - `icon`/`iconType` - raster icon fallback (WebP/PNG)
 */
export interface TokenMetadataV2 {
  /** Schema version - always '2' for V2 metadata */
  v: '2';
 /** Token ticker/symbol - aligned with SDK naming (e.g., "BTC", "ETH") */
  ticker: string;
  /** ISO-style currency code aligned with BaseTokenInfo.currencyCode */
  currencyCode?: string;
  /** Number of decimal places - aligned with SDK's decimalPlaces */
  decimalPlaces: number;
  /** Access mode for the token */
  accessMode: 'public' | 'private';
  /** Display name (long form) - optional */
  name?: string;
  /** SVG icon string (preferred - vector, scalable, most efficient) */
  iconSvg?: string;
  /** Base64-encoded raster icon (fallback for complex images) */
  icon?: string;
  /** Icon MIME type for raster icon (e.g., 'image/webp') */
  iconType?: string;
}

export type TokenRow = {
  token: string;
  name?: string;
  ticker?: string;
  amount: bigint;
  decimalPlaces?: number;
  fieldType?: TokenFieldType;
  metadata?: string;
  isMalformed?: boolean;
};

/**
 * Token information structure - aligned with KeetaNet SDK naming conventions.
 * Uses 'ticker' for token symbol (not 'symbol') to match SDK.
 */
export type TokenInfo = {
  name: string;
  address: string;
  supply: bigint;
  distributed: bigint;
  /** Token ticker - aligned with SDK naming (use this instead of 'symbol') */
  ticker?: string;
  admins?: number;
  /** Number of decimal places - matches the KeetaNet SDK's decimalPlaces */
  decimalPlaces?: number;
  fieldType?: TokenFieldType;
  accessMode?: "private" | "public";
  /** Base64 encoded metadata for icon support */
  metadata?: string;
};
