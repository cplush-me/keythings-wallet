import type * as KeetaNet from '@keetanetwork/keetanet-client';
import type { TokenAddress } from './keeta-account-types';
import type { PermissionFlagNames } from '@keetanetwork/wallet-core';
import { z } from 'zod';

export type TokenPermissionSummary = {
  hasPermissions: boolean;
  permissions: string[];
  isOwner: boolean;
  isAdmin: boolean;
  canUpdateInfo: boolean;
  error?: string;
};

const TokenAclSchema = z.object({
  principal: z.object({
    // We only care that publicKeyString is present and callable; the concrete
    // function shape is validated at runtime via try/catch below.
    publicKeyString: z.any()
  }),
  permissions: z
    .object({
      base: z
        .object({
          flags: z.array(z.string()).optional()
        })
        .optional()
    })
    .optional()
});

type TokenAcl = z.infer<typeof TokenAclSchema>;

const PermissionFlagsArraySchema = z.array(z.string());

export async function getTokenPermissionSummary(params: {
  client: KeetaNet.UserClient;
  tokenAccount: TokenAddress;
  accountAddress: string;
}): Promise<TokenPermissionSummary> {
  const { client, tokenAccount, accountAddress } = params;

  try {
    const acls = await client.listACLsByEntity({ account: tokenAccount });
    const parsedAcls: TokenAcl[] = [];
    for (const acl of acls) {
      const result = TokenAclSchema.safeParse(acl);
      if (result.success) {
        parsedAcls.push(result.data);
      }
    }

    const accountACL = parsedAcls.find((acl: TokenAcl) => {
      try {
        return(acl.principal.publicKeyString.get() === accountAddress);
      } catch {
        return(false);
      }
    });

    if (!accountACL) {
      return({
        hasPermissions: false,
        permissions: [],
        isOwner: false,
        isAdmin: false,
        canUpdateInfo: false,
        error: `Account ${accountAddress} does not have any permissions on token ${tokenAccount.publicKeyString.get()}`
      });
    }

    const flagsResult = PermissionFlagsArraySchema.safeParse(accountACL.permissions?.base?.flags ?? []);
    const permissions: PermissionFlagNames[number][] = flagsResult.success ? (flagsResult.data as PermissionFlagNames[number][]) : [];

    if (permissions.length === 0) {
      return({
        hasPermissions: false,
        permissions: [],
        isOwner: false,
        isAdmin: false,
        canUpdateInfo: false,
        error: `Account ${accountAddress} does not have any permissions on token ${tokenAccount.publicKeyString.get()}`
      });
    }

    const isOwner = permissions.includes('OWNER');
    const isAdmin = permissions.includes('ADMIN');
    const canUpdateInfo = permissions.includes('UPDATE_INFO');

    return({
      hasPermissions: true,
      permissions,
      isOwner,
      isAdmin,
      canUpdateInfo
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return({
      hasPermissions: false,
      permissions: [],
      isOwner: false,
      isAdmin: false,
      canUpdateInfo: false,
      error: `Failed to check permissions: ${message}`
    });
  }
}

export async function assertCanUpdateTokenInfo(params: {
  client: KeetaNet.UserClient;
  tokenAccount: TokenAddress;
  adminAddress: string;
}): Promise<void> {
  const summary = await getTokenPermissionSummary({
    client: params.client,
    tokenAccount: params.tokenAccount,
    accountAddress: params.adminAddress
  });

  if (!summary.hasPermissions || (!summary.isAdmin && !summary.isOwner && !summary.canUpdateInfo)) {
    const baseMessage = summary.error ??
      `Account ${params.adminAddress} does not have ADMIN, OWNER, or UPDATE_INFO permissions on token ${params.tokenAccount.publicKeyString.get()}. Required permissions: [ADMIN, OWNER, or UPDATE_INFO]`;
    throw(new Error(`Permission denied: ${baseMessage}`));
  }

}

// TODO(keeta-sdk-service-cleanup): Replace manual ACL parsing once the SDK
// exposes typed helpers for `listACLsByPrincipalWithInfo`. Track this with the
// SDK team to guarantee downstream utilities stay type-safe.
