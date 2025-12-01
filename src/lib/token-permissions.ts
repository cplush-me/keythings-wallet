import type * as KeetaNet from '@keetanetwork/keetanet-client';
import type { TokenAddress } from './keeta-account-types';
import { z } from 'zod';
import { normalizeAccountPublicKey } from './public-key-utils';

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
    // We only care that publicKeyString is present; the concrete
    // function shape is validated at runtime via type guards below.
    publicKeyString: z.unknown()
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
  token: TokenAddress;
  accountAddress: string;
}): Promise<TokenPermissionSummary> {
  const { client, token, accountAddress } = params;

  try {
    const acls = await client.listACLsByEntity({ account: token });
    const parsedAcls: TokenAcl[] = [];
    for (const acl of acls) {
      const result = TokenAclSchema.safeParse(acl);
      if (result.success) {
        parsedAcls.push(result.data);
      }
    }

    const accountACL = parsedAcls.find((acl: TokenAcl) => {
      try {
        const pkString = normalizeAccountPublicKey(acl.principal.publicKeyString);
        return(pkString === accountAddress);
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
        error: `Account ${accountAddress} does not have any permissions on token ${token.publicKeyString.get()}`
      });
    }

    const flagsResult = PermissionFlagsArraySchema.safeParse(accountACL.permissions?.base?.flags ?? []);
    const permissions = flagsResult.success ? flagsResult.data : [];

    if (permissions.length === 0) {
      return({
        hasPermissions: false,
        permissions: [],
        isOwner: false,
        isAdmin: false,
        canUpdateInfo: false,
        error: `Account ${accountAddress} does not have any permissions on token ${token.publicKeyString.get()}`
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
  token: TokenAddress;
  adminAddress: string;
}): Promise<void> {
  const summary = await getTokenPermissionSummary({
    client: params.client,
    token: params.token,
    accountAddress: params.adminAddress
  });

  if (!summary.hasPermissions || (!summary.isAdmin && !summary.isOwner && !summary.canUpdateInfo)) {
    const baseMessage = summary.error ??
      `Account ${params.adminAddress} does not have ADMIN, OWNER, or UPDATE_INFO permissions on token ${params.token.publicKeyString.get()}. Required permissions: [ADMIN, OWNER, or UPDATE_INFO]`;
    throw(new Error(`Permission denied: ${baseMessage}`));
  }

}

// TODO(keeta-sdk-service-cleanup): Replace manual ACL parsing once the SDK
// exposes typed helpers for `listACLsByPrincipalWithInfo`. Track this with the
// SDK team to guarantee downstream utilities stay type-safe.
