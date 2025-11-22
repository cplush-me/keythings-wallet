import type { UserClient } from '@keetanetwork/keetanet-client';
import * as CoreSDK from '../../packages/wallet-core/src/keeta-sdk';

import type { KeetaNetworkName } from './wallet-provider';
import { mapNetworkToSDK } from './network-utils';
import { secureLogger } from './secure-logger';

// Re-export types
export type {
  AccountClass,
  PermissionsClass,
  GenericAccount,
  NonIdentifierAccount,
  TokenAccount,
  PermissionsInstance,
  PermissionsAcceptedInput,
  PermissionFlagNames,
  PermissionsInput,
  HistoryRecord,
  HistoryPageOptions,
  HistoryPageResult,
  UserClientBootstrapResult,
  CreateUserClientOptions,
} from '../../packages/wallet-core/src/keeta-sdk';

export { Account, Permissions } from '../../packages/wallet-core/src/keeta-sdk';

// Re-export constants/simple functions
export const {
  numericToCanonicalOperationType,
  permissionsFromAcceptedTypes,
  ensurePermissions,
  permissionFlags,
  seedBytesToString,
  hexStringToBytes,
  accountFromSeed,
  seedToBytes,
  deriveAccountPublicKeys,
  normaliseBalances,
  destroyUserClient,
  recoverFromVotingConflict,
  quoteBuilderFee,
} = CoreSDK;

// Helper types that were locally defined
export type TokenAddress = CoreSDK.TokenAccount;

// Wrappers

export async function fetchAccountDefaultPermissions(
  client: UserClient,
  account: CoreSDK.GenericAccount | string,
): Promise<CoreSDK.PermissionsInstance> {
  try {
    return await CoreSDK.fetchAccountDefaultPermissions(client, account);
  } catch (error) {
    secureLogger.warn('[KeetaSDKService] Failed to fetch account default permissions', error);
    return CoreSDK.ensurePermissions(undefined);
  }
}

export async function fetchHistoryPage(
  client: UserClient,
  options: CoreSDK.HistoryPageOptions = {},
): Promise<CoreSDK.HistoryPageResult> {
  secureLogger.debug('[PAGINATION] fetchHistoryPage request (via Core)', {
    depth: options.depth,
    cursor: options.cursor,
  });
  return CoreSDK.fetchHistoryPage(client, options);
}

export async function createUserClientForSeed(
  network: KeetaNetworkName,
  seed: string | Uint8Array | ArrayBuffer,
  options: CoreSDK.CreateUserClientOptions = {},
): Promise<CoreSDK.UserClientBootstrapResult> {
  const sdkNetwork = mapNetworkToSDK(network);
  return CoreSDK.createUserClientForSeed(sdkNetwork, seed, options);
}
