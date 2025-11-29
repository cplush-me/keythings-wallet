/**
 * Shared types for the Keeta in-page provider bridge.
 * The provider implementation lives in the injected page script so it can
 * execute in the website's JavaScript context without direct access to
 * extension APIs.
 */

/**
 * Wallet-supported network names.
 * The wallet extension currently supports only 'test' and 'main' networks.
 * This is a subset of the full KeetaSdkNetwork type from wallet-core.
 */
export type KeetaSdkNetwork = 'test' | 'main';

/**
 * @deprecated Use KeetaSdkNetwork directly for new code.
 */
export type KeetaNetworkName = KeetaSdkNetwork;

export const defaultState: KeetaProviderState = {
  isConnected: false,
  isUnlocked: false,
  isLocked: true,
  chainId: '',
  selectedAddress: null,
  network: 'test'
};

export interface KeetaProviderState {
  isConnected: boolean;
  isUnlocked: boolean;
  isLocked: boolean;
  chainId: string;
  selectedAddress: string | null;
  network: KeetaNetworkName;
}

export type KeetaCapability = 'read' | 'sign' | 'transact' | 'network';

export type TransactionRiskAssessment = {
  level: 'low' | 'medium' | 'high';
  message: string;
};

export type KeetaTransactionOperation = {
  type: string;
  tokenAddress?: string;
  amount?: string;
  info?: { [key: string]: unknown };
};

export interface CapabilityToken {
  capability: KeetaCapability;
  token: string;
  grantedAt: number;
  expiresAt: number | null;
}

export const CAPABILITY_TOKEN_REFRESH_WINDOW_MS = 3_600_000; // 1 hour

/**
 * Request arguments for the provider.
 */
export interface RequestArguments {
  method: string;
  params?: unknown[];
}

export interface KeetaTransaction {
  to: string;
  from?: string;
  amount: string;
  token?: string;
  data?: string;
  gasLimit?: string;
  nonce?: string;
  operations?: KeetaTransactionOperation[];
}

export interface KeetaNetwork {
  chainId: string;
  name: string;
  rpcUrl: string;
  blockExplorerUrl: string;
}

export interface KeetaUserClient {
  initBuilder(): unknown;
  publishBuilder(builder: unknown): Promise<unknown>;
  [key: string]: unknown;
}

export interface KeetaProvider {
  readonly isKeeta: true;
  readonly isAvailable: true;
  readonly isConnected: boolean;
  readonly selectedAddress: string | null;
  readonly network: KeetaNetworkName;
  readonly chainId: string;

  request(args: RequestArguments): Promise<unknown>;
  send(method: string, params?: unknown[]): Promise<unknown>;

  on(event: string, listener: (...args: unknown[]) => void): void;
  removeListener(event: string, listener: (...args: unknown[]) => void): void;
  removeAllListeners(event?: string): void;

  getAccounts(): Promise<string[]>;
  getBalance(address?: string): Promise<string>;
  getNormalizedBalances(): Promise<unknown[]>;
  signMessage(message: string): Promise<string>;
  requestCapabilities(capabilities: KeetaCapability[]): Promise<CapabilityToken[]>;
  refreshCapabilities(capabilities?: KeetaCapability[]): Promise<CapabilityToken[]>;
  getNetwork(): Promise<KeetaNetwork>;
  switchNetwork(network: KeetaNetworkName): Promise<void>;
  getUserClient(): Promise<KeetaUserClient>;
  createUserClient(): Promise<KeetaUserClient>;
  getBaseToken(): Promise<unknown>;
  listStorageAccountsByOwner(owner: string): Promise<unknown[]>;
  getAccountInfo(address: string): Promise<unknown>;
}

export interface KeetaError extends Error {
  code: number;
  data?: unknown;
}

export interface SerializedKeetaError {
  code: number;
  message: string;
  data?: unknown;
}

export const KETA_ERROR_CODES = {
  USER_REJECTED_REQUEST: 4001,
  UNAUTHORIZED: 4100,
  UNSUPPORTED_METHOD: 4200,
  RATE_LIMITED: 4290,
  DISCONNECTED: 4900,
  CHAIN_DISCONNECTED: 4901,
  UNKNOWN_ERROR: 5000,
  BALANCE_UNAVAILABLE: 5100
} as const;

export const NETWORK_CHAIN_IDS: Record<KeetaNetworkName, string> = {
  test: '0x1',
  main: '0x3'
};

export type InpageToContentMessage =
  | {
      target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
      type: 'init';
      id?: number;
    }
  | {
      target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
      type: 'request';
      id: number;
      method: string;
      params?: unknown[];
    };

export type ContentToInpageMessage =
  | {
      target: typeof KEYTHINGS_INPAGE_BRIDGE_TARGET;
      type: 'state';
      state: KeetaProviderState;
    }
  | {
      target: typeof KEYTHINGS_INPAGE_BRIDGE_TARGET;
      type: 'response';
      id: number;
      result?: unknown;
      error?: SerializedKeetaError;
    }
  | {
      target: typeof KEYTHINGS_INPAGE_BRIDGE_TARGET;
      type: 'event';
      event: 'accountsChanged' | 'chainChanged' | 'disconnect' | 'lockChanged';
      payload?: unknown;
    };

export type BridgeMessage = InpageToContentMessage | ContentToInpageMessage;

export const KEYTHINGS_INPAGE_BRIDGE_TARGET = 'keythings:inpage-provider';
export const KEYTHINGS_CONTENT_BRIDGE_TARGET = 'keythings:content-script';
export const KEYTHINGS_INPAGE_PROVIDER_ID = '__KEYTHINGS_INPAGE_PROVIDER__';

export const BRIDGE_MESSAGE_ORIGIN = 'same-origin';

export const BRIDGE_REQUEST_TIMEOUT_MS = 120_000;

export function isSerializedError(value: unknown): value is SerializedKeetaError {
  if (typeof value !== 'object' || value === null) {return(false);}
  const candidate = value as { [key: string]: unknown };
  return(typeof candidate.code === 'number' &&
    typeof candidate.message === 'string' &&
    (candidate.data === undefined || typeof candidate.data !== 'function'));
}

export function makeSerializedError(code: number, message: string, data?: unknown): SerializedKeetaError {
  return({ code, message, data });
}

export function assertNever(value: never): never {
  throw(new Error(`Unexpected value: ${String(value)}`));
}

declare global {
  interface Window {
    keeta?: KeetaProvider;
  }
}
