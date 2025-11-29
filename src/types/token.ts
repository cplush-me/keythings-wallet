export type TokenFieldType = 'decimalPlaces' | 'decimals';

export type TokenRow = {
  token: string;
  name?: string;
  ticker?: string;
  amount: bigint;
  decimals?: number;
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
  decimals?: number; // Number of decimal places
  fieldType?: 'decimalPlaces' | 'decimals'; // Field type for decimal formatting
  accessMode?: "private" | "public"; // Access control mode
  metadata?: string; // Base64 encoded metadata for icon support
};
