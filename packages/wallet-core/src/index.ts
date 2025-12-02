// Placeholder entry point for the wallet core library.
// Logic will be extracted here from the extension as part of the monorepo migration.

export interface StorageAdapter {
  get(key: string): Promise<unknown | undefined>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface SecureStorageAdapter {
  get(key: string): Promise<Uint8Array | null>;
  set(key: string, value: Uint8Array): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface CryptoAdapter {
  randomBytes(length: number): Promise<Uint8Array>;
}

export interface NetworkRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface NetworkResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}

export interface NetworkAdapter {
  fetch(input: string, init?: NetworkRequestInit): Promise<NetworkResponse>;
}

export interface MessagingAdapter {
  send(request: { method: string; params?: unknown }): Promise<unknown>;
}

export interface WalletCoreAdapters {
  storage?: StorageAdapter;
  secureStorage?: SecureStorageAdapter;
  crypto?: CryptoAdapter;
  network?: NetworkAdapter;
  messaging?: MessagingAdapter;
}

export interface WalletCoreConfig {
  adapters?: WalletCoreAdapters;
}

export interface WalletCoreInstance {
  config: WalletCoreConfig;
  adapters: WalletCoreAdapters;
}

export function createWalletCore(config: WalletCoreConfig = {}): WalletCoreInstance {
  const adapters: WalletCoreAdapters = config.adapters ?? {};
  return { config: { adapters }, adapters };
}

export * from './keeta-sdk';
