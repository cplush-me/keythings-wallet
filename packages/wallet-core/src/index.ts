// Placeholder entry point for the wallet core library.
// Logic will be extracted here from the extension as part of the monorepo migration.

export interface WalletCoreConfig {
  // Intentionally minimal for now; we will expand this as we extract logic.
}

export function createWalletCore(_config: WalletCoreConfig = {}): WalletCoreConfig {
  return _config;
}

export * from './keeta-sdk';
