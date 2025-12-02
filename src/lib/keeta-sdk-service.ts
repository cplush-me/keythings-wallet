import type { UserClient } from '@keetanetwork/keetanet-client';
import * as WalletCore from '@keetanetwork/wallet-core';

import type { KeetaNetworkName } from './wallet-provider';
import { mapNetworkToSDK } from './network-utils';
import { secureLogger } from './secure-logger';

// Re-export types from wallet-core so extension code keeps a stable surface
export type {
  AccountClass,
  PermissionsClass,
  GenericAccount,
  NonIdentifierAccount,
  TokenAddress,
  StorageAddress,
  NetworkAddress,
  MultisigAddress,
  PermissionsInstance,
  PermissionsAcceptedInput,
  PermissionFlagNames,
  PermissionsInput,
  HistoryRecord,
  HistoryPageOptions,
  HistoryPageResult,
  UserClientBootstrapResult,
  CreateUserClientOptions,
  NormalizedBalance
} from '@keetanetwork/wallet-core';

export { Account, Permissions } from '@keetanetwork/wallet-core';

// Re-export constants/simple functions
export const {
  numericToCanonicalOperationType,
  permissionsFromAcceptedTypes,
  ensurePermissions,

  seedBytesToString,
  hexStringToBytes,
  accountFromSeed,
  seedToBytes,
  deriveAccountPublicKeys,
  normaliseBalances,
  destroyUserClient,
  recoverFromVotingConflict,
  quoteBuilderFee,
  getNormalizedBalances
} = WalletCore;

// Wrappers

export async function fetchAccountDefaultPermissions(
  client: UserClient,
  account: WalletCore.GenericAccount | string
): Promise<WalletCore.PermissionsInstance> {
  try {
    return(await WalletCore.fetchAccountDefaultPermissions(client, account));
  } catch (error) {
    secureLogger.warn('[KeetaSDKService] Failed to fetch account default permissions', error);
    return(WalletCore.ensurePermissions(undefined));
  }
}

export async function fetchHistoryPage(
  client: UserClient,
  options: WalletCore.HistoryPageOptions = {}
): Promise<WalletCore.HistoryPageResult> {
  secureLogger.debug('[PAGINATION] fetchHistoryPage request (via Core)', {
    depth: options.depth,
    cursor: options.cursor
  });
  return(await WalletCore.fetchHistoryPage(client, options));
}

export async function createUserClientForSeed(
  network: KeetaNetworkName,
  seed: string | Uint8Array | ArrayBuffer,
  options: WalletCore.CreateUserClientOptions = {}
): Promise<WalletCore.UserClientBootstrapResult> {
  const sdkNetwork = mapNetworkToSDK(network);
  return(await WalletCore.createUserClientForSeed(sdkNetwork, seed, options));
}
