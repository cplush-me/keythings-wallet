/**
 * Token decimal field type - aligned with Keeta SDK's BaseTokenInfo.decimalPlaces
 * The SDK uses 'decimalPlaces' exclusively for token decimal metadata.
 */
export type TokenFieldType = 'decimalPlaces';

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
 * Token information structure - aligned with Keeta SDK naming conventions.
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
  /** Number of decimal places - matches Keeta SDK's decimalPlaces */
  decimalPlaces?: number;
  fieldType?: TokenFieldType;
  accessMode?: "private" | "public";
  /** Base64 encoded metadata for icon support */
  metadata?: string;
};
