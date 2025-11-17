import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { TokenAccount } from './keeta-account-types';
import type { PermissionFlagNames } from '@keetanetwork/wallet-core';

export type TokenPermissionSummary = {
  hasPermissions: boolean;
  permissions: string[];
  isOwner: boolean;
  isAdmin: boolean;
  canUpdateInfo: boolean;
  error?: string;
};

export async function getTokenPermissionSummary(params: {
  client: KeetaNet.UserClient;
  tokenAccount: TokenAccount;
  accountAddress: string;
}): Promise<TokenPermissionSummary> {
  const { client, tokenAccount, accountAddress } = params;

  try {
    const acls = await client.listACLsByEntity({ account: tokenAccount });
    const accountACL = acls.find((acl) => {
      try {
        return acl.principal.publicKeyString.get() === accountAddress;
      } catch {
        return false;
      }
    });

    if (!accountACL) {
      return {
        hasPermissions: false,
        permissions: [],
        isOwner: false,
        isAdmin: false,
        canUpdateInfo: false,
        error: `Account ${accountAddress} does not have any permissions on token ${tokenAccount.publicKeyString.get()}`,
      };
    }

    const rawFlags = accountACL.permissions?.base?.flags;
    const permissions = Array.isArray(rawFlags)
      ? rawFlags.filter((flag): flag is PermissionFlagNames[number] => typeof flag === 'string')
      : [];

    if (permissions.length === 0) {
      return {
        hasPermissions: false,
        permissions: [],
        isOwner: false,
        isAdmin: false,
        canUpdateInfo: false,
        error: `Account ${accountAddress} does not have any permissions on token ${tokenAccount.publicKeyString.get()}`,
      };
    }

    const isOwner = permissions.includes('OWNER');
    const isAdmin = permissions.includes('ADMIN');
    const canUpdateInfo = permissions.includes('UPDATE_INFO');

    return {
      hasPermissions: true,
      permissions,
      isOwner,
      isAdmin,
      canUpdateInfo,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      hasPermissions: false,
      permissions: [],
      isOwner: false,
      isAdmin: false,
      canUpdateInfo: false,
      error: `Failed to check permissions: ${message}`,
    };
  }
}

export async function assertCanUpdateTokenInfo(params: {
  client: KeetaNet.UserClient;
  tokenAccount: TokenAccount;
  adminAddress: string;
}): Promise<void> {
  const summary = await getTokenPermissionSummary({
    client: params.client,
    tokenAccount: params.tokenAccount,
    accountAddress: params.adminAddress,
  });

  if (!summary.hasPermissions || (!summary.isAdmin && !summary.isOwner && !summary.canUpdateInfo)) {
    const baseMessage = summary.error ??
      `Account ${params.adminAddress} does not have ADMIN, OWNER, or UPDATE_INFO permissions on token ${params.tokenAccount.publicKeyString.get()}. Required permissions: [ADMIN, OWNER, or UPDATE_INFO]`;
    throw new Error(`Permission denied: ${baseMessage}`);
  }

}

// TODO(keeta-sdk-service-cleanup): Replace manual ACL parsing once the SDK
// exposes typed helpers for `listACLsByPrincipalWithInfo`. Track this with the
// SDK team to guarantee downstream utilities stay type-safe.
