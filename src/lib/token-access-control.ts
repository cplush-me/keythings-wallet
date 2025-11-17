/**
 * Token Access Control Utilities
 * 
 * Provides functionality to manage token access permissions (Private/Public mode)
 * using the Keeta SDK directly without wrappers.
 */

import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { BaseFlagNames } from '@keetanetwork/keetanet-client/lib/permissions';

import { secureLogger } from './secure-logger';
import type { GenericAccount, TokenAccount } from './keeta-account-types';
import { assertSignerAccount } from './keeta-account-types';
import { toBaseFlagNames } from './permissions-utils';

type PublishResult = Awaited<ReturnType<KeetaNet.UserClient['publishBuilder']>>;

export const extractPublishIdentifier = (result: PublishResult): string => {
  if ('voteStaple' in result) {
    const hash = result.voteStaple.blocksHash;
    if (hash && typeof hash.toString === 'function') {
      return hash.toString();
    }
  }

  if ('blocks' in result) {
    const firstBlockHash = result.blocks[0]?.hash;
    if (firstBlockHash && typeof firstBlockHash.toString === 'function') {
      return firstBlockHash.toString();
    }
  }

  return 'pending';
};

export type TokenAccessMode = 'public' | 'private';

export interface TokenAccessInfo {
  mode: TokenAccessMode;
  description: string;
}

/**
 * Set token access permissions using the SDK directly
 * 
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to modify
 * @param accessMode - 'public' or 'private'
 * @returns Promise<string> - Transaction hash
 */
export async function setTokenAccess(
  userClient: KeetaNet.UserClient,
  tokenAccount: TokenAccount,
  accessMode: TokenAccessMode
): Promise<string> {
  try {
    secureLogger.info('Setting token access mode', {
      accessMode,
      tokenAccount: tokenAccount.publicKeyString.get(),
    });
    
    const builder = userClient.initBuilder();

    // CRITICAL: Update accounts context to establish proper permission checks
    const signerAccount = assertSignerAccount(userClient.account);
    builder.updateAccounts({
      account: userClient.account,
      signer: signerAccount,
    });

    // Get current token info to preserve existing metadata
    const currentState = await userClient.state({ account: tokenAccount });
    const currentInfo = currentState.info;
    
    secureLogger.debug('Current token info snapshot', {
      name: currentInfo.name,
      description: currentInfo.description,
      currentPermissions: currentInfo.defaultPermission?.base.flags || [],
    });
    
    // Determine permissions based on access mode
    const permissions: BaseFlagNames = accessMode === 'public'
      ? toBaseFlagNames(['ACCESS'])
      : toBaseFlagNames([]);
    
    secureLogger.debug('Setting default permissions for token', { permissions });
    
    // Update token info with new permissions
    builder.setInfo({
      name: currentInfo.name || '',
      description: currentInfo.description || '',
      metadata: currentInfo.metadata || '',
      defaultPermission: new KeetaNet.lib.Permissions(permissions)
    }, { account: tokenAccount });
    
    secureLogger.debug('Computing token access update transaction');
    // Compute and publish the transaction
    await builder.computeBlocks();
    
    secureLogger.debug('Publishing token access update transaction');
    const publishResult = await userClient.publishBuilder(builder);
    const transactionHash = extractPublishIdentifier(publishResult);

    secureLogger.info('Token access transaction published', { transactionHash, publishResult });
    return transactionHash;
  } catch (error) {
    secureLogger.error('Failed to set token access', error, { accessMode });
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to set token access to ${accessMode}: ${reason}`);
  }
}

/**
 * Get current token access mode
 * 
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to check
 * @returns Promise<TokenAccessInfo> - Current access mode and description
 */
export async function getTokenAccess(
  userClient: KeetaNet.UserClient,
  tokenAccount: TokenAccount
): Promise<TokenAccessInfo> {
  try {
    const state = await userClient.state({ account: tokenAccount });
    const defaultPermissions = state.info.defaultPermission;
    
    // Check if ACCESS permission is granted
    const hasAccess = defaultPermissions?.base.flags?.includes('ACCESS') || false;
    
    return {
      mode: hasAccess ? 'public' : 'private',
      description: hasAccess 
        ? 'Public token - anyone can hold and use this token'
        : 'Private token - restricted access, only authorized accounts can hold this token'
    };
  } catch (error) {
    secureLogger.error('Failed to get token access', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to get token access: ${reason}`);
  }
}

/**
 * Grant specific access to an account for a private token
 * 
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account
 * @param targetAccount - The account to grant access to
 * @param permissions - Specific permissions to grant (default: ['ACCESS'])
 * @returns Promise<string> - Transaction hash
 */
export async function grantTokenAccess(
  userClient: KeetaNet.UserClient,
  tokenAccount: TokenAccount,
  targetAccount: GenericAccount,
  permissions: BaseFlagNames = toBaseFlagNames(['ACCESS'])
): Promise<string> {
  try {
    const builder = userClient.initBuilder();

    // CRITICAL: Update accounts context to establish proper permission checks
    const signerAccount = assertSignerAccount(userClient.account);
    builder.updateAccounts({
      account: userClient.account,
      signer: signerAccount,
    });

    // Grant specific permissions to the target account
    builder.updatePermissions(
      targetAccount,
      new KeetaNet.lib.Permissions(permissions),
      undefined, // No specific target token
      undefined, // No specific target account
      { account: tokenAccount }
    );
    
    // Compute and publish the transaction
    await builder.computeBlocks();
    const publishResult = await userClient.publishBuilder(builder);

    return extractPublishIdentifier(publishResult);
  } catch (error) {
    secureLogger.error('Failed to grant token access', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to grant token access: ${reason}`);
  }
}

/**
 * Revoke specific access from an account for a private token
 * 
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account
 * @param targetAccount - The account to revoke access from
 * @param permissions - Specific permissions to revoke (default: ['ACCESS'])
 * @returns Promise<string> - Transaction hash
 */
export async function revokeTokenAccess(
  userClient: KeetaNet.UserClient,
  tokenAccount: TokenAccount,
  targetAccount: GenericAccount,
  permissions: BaseFlagNames = toBaseFlagNames(['ACCESS'])
): Promise<string> {
  try {
    const builder = userClient.initBuilder();

    // CRITICAL: Update accounts context to establish proper permission checks
    const signerAccount = assertSignerAccount(userClient.account);
    builder.updateAccounts({
      account: userClient.account,
      signer: signerAccount,
    });

    // Revoke specific permissions from the target account
    builder.updatePermissions(
      targetAccount,
      new KeetaNet.lib.Permissions(permissions),
      undefined, // No specific target token
      KeetaNet.lib.Block.AdjustMethod.SUBTRACT,
      { account: tokenAccount }
    );
    
    // Compute and publish the transaction
    await builder.computeBlocks();
    const publishResult = await userClient.publishBuilder(builder);

    return extractPublishIdentifier(publishResult);
  } catch (error) {
    secureLogger.error('Failed to revoke token access', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to revoke token access: ${reason}`);
  }
}

/**
 * List all accounts with access to a token
 * 
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to check
 * @returns Promise<Array<{account: string, permissions: string[]}>> - List of accounts with their permissions
 */
export async function listTokenAccess(
  userClient: KeetaNet.UserClient,
  tokenAccount: TokenAccount
): Promise<Array<{ account: string; permissions: string[] }>> {
  try {
    const acls = await userClient.listACLsByEntity({ account: tokenAccount });

    return acls.map((acl) => ({
      account: acl.principal.publicKeyString.get(),
      permissions: acl.permissions.base.flags || [],
    }));
  } catch (error) {
    secureLogger.error('Failed to list token access', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to list token access: ${reason}`);
  }
}

/**
 * Check if an account has access to a token
 * 
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to check
 * @param targetAccount - The account to check access for
 * @returns Promise<boolean> - Whether the account has access
 */
export async function hasTokenAccess(
  userClient: KeetaNet.UserClient,
  tokenAccount: TokenAccount,
  targetAccount: GenericAccount
): Promise<boolean> {
  try {
    const acls = await userClient.listACLsByEntity({ account: tokenAccount });

    // Check if the target account has any permissions
    const hasAccess = acls.some(
      (acl) =>
        acl.principal.publicKeyString.get() === targetAccount.publicKeyString.get() &&
        acl.permissions.base.flags?.includes('ACCESS'),
    );

    return hasAccess;
  } catch (error) {
    secureLogger.error('Failed to check token access', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to check token access: ${reason}`);
  }
}
