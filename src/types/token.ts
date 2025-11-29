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

export type TokenInfo = {
  name: string;
  address: string;
  supply: bigint;
  distributed: bigint;
  ticker?: string; // Optional short symbol; defaults to name
  symbol?: string; // Alias for UI components expecting 'symbol'
  admins?: number; // Optional count of admins if available
  decimalPlaces?: number; // Number of decimal places (matches Keeta SDK)
  fieldType?: TokenFieldType; // Field type for decimal formatting
  accessMode?: "private" | "public"; // Access control mode
  metadata?: string; // Base64 encoded metadata for icon support
};
