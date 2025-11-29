import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { PermissionsInstance } from '@keetanetwork/wallet-core';
import { z } from 'zod';

import { NetworkErrorHandler, retryNetworkOperation } from './network-error-handler';
import { secureLogger } from './secure-logger';

type KeetaAccount = InstanceType<typeof KeetaNet.lib.Account>;
type PublishBuilderResult = Awaited<ReturnType<KeetaNet.UserClient['publishBuilder']>>;

export interface BlockedAccountRecord {
  id: string;
  name: string;
  address: string;
  createdAt: number;
}

const STORAGE_KEY = 'blocked-accounts';

const BlockedAccountRecordSchema = z.object({
  id: z.string(),
  name: z.string(),
  address: z.string(),
  createdAt: z.number()
});

const BlockedAccountListSchema = z.array(BlockedAccountRecordSchema);

/**
 * Block an account by revoking ACCESS permissions
 *
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to block access to
 * @param targetAccount - The account to block
 * @returns Promise<string> - Transaction hash
 */
export async function blockAccount(
  userClient: KeetaNet.UserClient,
  tokenAccount: KeetaAccount,
  targetAccount: KeetaAccount
): Promise<PublishBuilderResult> {
  try {
    secureLogger.info('Revoking ACCESS permission to block account', {
      tokenAccount: tokenAccount.publicKeyString.get(),
      targetAccount: targetAccount.publicKeyString.get()
    });

    const builder = userClient.initBuilder();

    // CRITICAL: Update accounts context to establish proper permission checks
    const signerAccount = userClient.signer ?? undefined;
    builder.updateAccounts({
      account: userClient.account,
      ...(signerAccount ? { signer: signerAccount } : {})
    });

    // Remove ACCESS permission from the target account for this token
    builder.updatePermissions(
      targetAccount,
      new KeetaNet.lib.Permissions(['ACCESS']) satisfies PermissionsInstance, // Permissions to remove
      tokenAccount, // Target token
      KeetaNet.lib.Block.AdjustMethod.SUBTRACT, // Remove permissions
      { account: tokenAccount } // Token account context
    );

    secureLogger.debug('Computing block-account transaction');
    await builder.computeBlocks();

    secureLogger.debug('Publishing block-account transaction');
    const publishResult = await userClient.publishBuilder(builder);

    secureLogger.info('Account blocked successfully', { publishResult });
    return (publishResult);
  } catch (error) {
    secureLogger.error('Failed to block account via SDK', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw (new Error(`Failed to block account: ${reason}`));
  }
}

/**
 * Unblock an account by granting ACCESS permissions back
 *
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to unblock access to
 * @param targetAccount - The account to unblock
 * @returns Promise<string> - Transaction hash
 */
export async function unblockAccount(
  userClient: KeetaNet.UserClient,
  tokenAccount: KeetaAccount,
  targetAccount: KeetaAccount
): Promise<PublishBuilderResult> {
  try {
    secureLogger.info('Restoring ACCESS permission to previously blocked account', {
      tokenAccount: tokenAccount.publicKeyString.get(),
      targetAccount: targetAccount.publicKeyString.get()
    });

    const builder = userClient.initBuilder();

    // CRITICAL: Update accounts context to establish proper permission checks
    const signerAccount = userClient.signer ?? undefined;
    builder.updateAccounts({
      account: userClient.account,
      ...(signerAccount ? { signer: signerAccount } : {})
    });

    // Grant ACCESS permission back to the target account for this token
    builder.updatePermissions(
      targetAccount,
      new KeetaNet.lib.Permissions(['ACCESS']) satisfies PermissionsInstance, // Permissions to add
      tokenAccount, // Target token
      KeetaNet.lib.Block.AdjustMethod.ADD, // Add permissions
      { account: tokenAccount } // Token account context
    );

    secureLogger.debug('Computing unblock-account transaction');
    await builder.computeBlocks();

    secureLogger.debug('Publishing unblock-account transaction');
    const publishResult = await userClient.publishBuilder(builder);

    secureLogger.info('Account unblocked successfully', { publishResult });
    return (publishResult);
  } catch (error) {
    secureLogger.error('Failed to unblock account via SDK', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw (new Error(`Failed to unblock account: ${reason}`));
  }
}

export async function getBlockedAccounts(): Promise<BlockedAccountRecord[]> {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    const rawValue = (result as { [key: string]: unknown })[STORAGE_KEY];

    if (rawValue === undefined) {
      return ([]);
    }

    const parsed = BlockedAccountListSchema.safeParse(rawValue);
    if (!parsed.success) {
      secureLogger.error('Failed to parse blocked accounts from storage', parsed.error);
      return ([]);
    }

    return (parsed.data);
  } catch (error) {
    secureLogger.error('Failed to load blocked accounts', error);
    return ([]);
  }
}

export async function addBlockedAccount(
  account: Omit<BlockedAccountRecord, 'id' | 'createdAt'>,
  userClient?: KeetaNet.UserClient,
  tokenAccount?: KeetaAccount
): Promise<BlockedAccountRecord> {
  const newAccount: BlockedAccountRecord = {
    ...account,
    id: crypto.randomUUID(),
    createdAt: Date.now()
  };

  try {
    // If SDK parameters are provided, block the account on-chain
    if (userClient && tokenAccount) {
      secureLogger.info('Blocking account on-chain via SDK');
      const targetAccount = KeetaNet.lib.Account.fromPublicKeyString(account.address);
      await blockAccount(userClient, tokenAccount, targetAccount);
      secureLogger.info('Account blocked on-chain via SDK');
    }

    // Store in local storage for UI management
    const existingAccounts = await getBlockedAccounts();
    const updatedAccounts = [...existingAccounts, newAccount];

    await chrome.storage.local.set({ [STORAGE_KEY]: updatedAccounts });
    return (newAccount);
  } catch (error) {
    secureLogger.error('Failed to add blocked account', error);
    throw (error);
  }
}

export async function removeBlockedAccount(
  id: string,
  userClient?: KeetaNet.UserClient,
  tokenAccount?: KeetaAccount
): Promise<void> {
  try {
    const existingAccounts = await getBlockedAccounts();
    const accountToRemove = existingAccounts.find(account => account.id === id);

    if (!accountToRemove) {
      throw (new Error('Blocked account not found'));
    }

    // If SDK parameters are provided, unblock the account on-chain
    if (userClient && tokenAccount) {
      secureLogger.info('Unblocking account on-chain via SDK');
      const targetAccount = KeetaNet.lib.Account.fromPublicKeyString(accountToRemove.address);
      await unblockAccount(userClient, tokenAccount, targetAccount);
      secureLogger.info('Account unblocked on-chain via SDK');
    }

    // Remove from local storage
    const updatedAccounts = existingAccounts.filter(account => account.id !== id);
    await chrome.storage.local.set({ [STORAGE_KEY]: updatedAccounts });
  } catch (error) {
    secureLogger.error('Failed to remove blocked account', error);
    throw (error);
  }
}

export async function updateBlockedAccount(id: string, updates: Partial<Omit<BlockedAccountRecord, 'id' | 'createdAt'>>): Promise<BlockedAccountRecord> {
  try {
    const existingAccounts = await getBlockedAccounts();
    const accountIndex = existingAccounts.findIndex(account => account.id === id);

    if (accountIndex === -1) {
      throw (new Error('Blocked account not found'));
    }

    const updatedAccount = { ...existingAccounts[accountIndex], ...updates };
    const updatedAccounts = [...existingAccounts];
    updatedAccounts[accountIndex] = updatedAccount;

    await chrome.storage.local.set({ [STORAGE_KEY]: updatedAccounts });
    return (updatedAccount);
  } catch (error) {
    secureLogger.error('Failed to update blocked account', error);
    throw (error);
  }
}

// ============================================================================
// SDK Functions for On-Chain Blocked Accounts Management
// ============================================================================

/**
 * Block an account from using a token by removing ACCESS permissions
 *
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to block access to
 * @param targetAccount - The account to block
 * @returns Promise<string> - Transaction hash
 */
/**
 * Check if an account is blocked from using a token
 *
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to check
 * @param targetAccount - The account to check
 * @returns Promise<boolean> - Whether the account is blocked
 */
export async function isAccountBlocked(
  userClient: KeetaNet.UserClient,
  tokenAccount: KeetaAccount,
  targetAccount: KeetaAccount
): Promise<boolean> {
  try {
    secureLogger.debug('Checking if account is blocked from token', {
      tokenAccount: tokenAccount.publicKeyString.get(),
      targetAccount: targetAccount.publicKeyString.get()
    });

    // Get ACLs for the token account
    const acls = await retryNetworkOperation(() =>
      userClient.listACLsByEntity({ account: tokenAccount })
    );

    // Check if the target account has ACCESS permission
    const hasAccess = acls.some(acl =>
      acl.principal.publicKeyString.get() === targetAccount.publicKeyString.get() &&
      acl.permissions.base.flags?.includes('ACCESS')
    );

    // If no ACCESS permission found, the account is blocked
    const isBlocked = !hasAccess;

    secureLogger.debug('Checked block status for account', { isBlocked });
    return (isBlocked);
  } catch (error) {
    secureLogger.error('Failed to check if account is blocked', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw (new Error(`Failed to check if account is blocked: ${reason}`));
  }
}

/**
 * Get all accounts that are blocked from using a token
 *
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to check
 * @returns Promise<Array<{account: string, permissions: string[]}>> - List of blocked accounts
 */
export async function getBlockedAccountsFromSDK(
  userClient: KeetaNet.UserClient,
  tokenAccount: KeetaAccount
): Promise<{ account: string, permissions: string[] }[]> {
  try {
    secureLogger.debug('Listing blocked accounts for token', {
      tokenAccount: tokenAccount.publicKeyString.get()
    });

    // Get ACLs for the token account
    const acls = await retryNetworkOperation(() =>
      userClient.listACLsByEntity({ account: tokenAccount })
    );

    // Filter accounts that don't have ACCESS permission
    const blockedAccounts = acls
      .filter(acl => !acl.permissions.base.flags?.includes('ACCESS'))
      .map(acl => ({
        account: acl.principal.publicKeyString.get(),
        permissions: acl.permissions.base.flags || []
      }));

    secureLogger.debug('Listed blocked accounts', { count: blockedAccounts.length });
    return (blockedAccounts);
  } catch (error) {
    NetworkErrorHandler.logNetworkError(error, 'blocked-accounts:getBlockedAccountsFromSDK');
    const reason = NetworkErrorHandler.getUserFriendlyMessage(error);
    secureLogger.error('Failed to list blocked accounts from SDK', { reason });
    throw (new Error(reason));
  }
}

/**
 * Get all accounts that have access to a token
 *
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to check
 * @returns Promise<Array<{account: string, permissions: string[]}>> - List of accounts with access
 */
export async function getAccountsWithAccess(
  userClient: KeetaNet.UserClient,
  tokenAccount: KeetaAccount
): Promise<{ account: string, permissions: string[] }[]> {
  try {
    secureLogger.debug('Listing accounts with access for token', {
      tokenAccount: tokenAccount.publicKeyString.get()
    });

    // Get ACLs for the token account
    const acls = await retryNetworkOperation(() =>
      userClient.listACLsByEntity({ account: tokenAccount })
    );

    // Filter accounts that have ACCESS permission
    const accountsWithAccess = acls
      .filter(acl => acl.permissions.base.flags?.includes('ACCESS'))
      .map(acl => ({
        account: acl.principal.publicKeyString.get(),
        permissions: acl.permissions.base.flags || []
      }));

    secureLogger.debug('Listed accounts with access for token', {
      count: accountsWithAccess.length
    });
    return (accountsWithAccess);
  } catch (error) {
    NetworkErrorHandler.logNetworkError(error, 'blocked-accounts:getAccountsWithAccess');
    const reason = NetworkErrorHandler.getUserFriendlyMessage(error);
    secureLogger.error('Failed to get accounts with token access', { reason });
    throw (new Error(reason));
  }
}
