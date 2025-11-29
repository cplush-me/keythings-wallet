/**
 * Approved Accounts Management
 *
 * Provides functionality to manage approved accounts for tokens
 * using the Keeta SDK directly.
 */

import * as KeetaNet from '@keetanetwork/keetanet-client';
import { z } from 'zod';

import { secureLogger } from './secure-logger';
import { generateSecureIdentifier } from './secure-random';
import { safeParseJson } from './safe-json';

type KeetaAccount = InstanceType<typeof KeetaNet.lib.Account>;
type KeetaPermissions = InstanceType<typeof KeetaNet.lib.Permissions>;
type PublishBuilderResult = Awaited<ReturnType<KeetaNet.UserClient['publishBuilder']>>;

export interface ApprovedAccountRecord {
  id: string;
  name: string;
  address: string;
  createdAt: number;
}

const STORAGE_KEY = 'keeta-approved-accounts';

const ApprovedAccountRecordSchema: z.ZodType<ApprovedAccountRecord> = z.object({
  id: z.string().min(1),
  name: z.string(),
  address: z.string().min(1),
  createdAt: z.number().int()
});

/**
 * Approve an account by granting ACCESS permissions
 *
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to approve access to
 * @param targetAccount - The account to approve
 * @returns Promise<string> - Transaction hash
 */
export async function approveAccount(
  userClient: KeetaNet.UserClient,
  tokenAccount: KeetaAccount,
  targetAccount: KeetaAccount
): Promise<PublishBuilderResult> {
  try {
    secureLogger.info('Granting ACCESS permission to account', {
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

    // Grant ACCESS permission to the target account for this token
    builder.updatePermissions(
      targetAccount,
      new KeetaNet.lib.Permissions(['ACCESS']) satisfies KeetaPermissions, // Permissions to add
      tokenAccount, // Target token
      KeetaNet.lib.Block.AdjustMethod.ADD, // Add permissions
      { account: tokenAccount } // Token account context
    );

    secureLogger.debug('Computing approval transaction blocks');
    await builder.computeBlocks();

    secureLogger.debug('Publishing approval transaction');
    const publishResult = await userClient.publishBuilder(builder);

    secureLogger.info('Account approved successfully', { publishResult });
    return(publishResult);
  } catch (error) {
    secureLogger.error('Failed to approve account via SDK', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw(new Error(`Failed to approve account: ${reason}`));
  }
}

/**
 * Unapprove an account by removing ACCESS permissions
 *
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to unapprove access to
 * @param targetAccount - The account to unapprove
 * @returns Promise<string> - Transaction hash
 */
export async function unapproveAccount(
  userClient: KeetaNet.UserClient,
  tokenAccount: KeetaAccount,
  targetAccount: KeetaAccount
): Promise<PublishBuilderResult> {
  try {
    secureLogger.info('Revoking ACCESS permission from account', {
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
      new KeetaNet.lib.Permissions(['ACCESS']) satisfies KeetaPermissions, // Permissions to remove
      tokenAccount, // Target token
      KeetaNet.lib.Block.AdjustMethod.SUBTRACT, // Remove permissions
      { account: tokenAccount } // Token account context
    );

    secureLogger.debug('Computing revoke transaction blocks');
    await builder.computeBlocks();

    secureLogger.debug('Publishing revoke transaction');
    const publishResult = await userClient.publishBuilder(builder);

    secureLogger.info('Account unapproved successfully', { publishResult });
    return(publishResult);
  } catch (error) {
    secureLogger.error('Failed to unapprove account via SDK', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw(new Error(`Failed to unapprove account: ${reason}`));
  }
}

const ApprovedAccountListSchema = z.array(ApprovedAccountRecordSchema);

const ApprovedAccountInputSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required').transform(value => value.trim()),
  address: z
    .string()
    .trim()
    .min(1, 'Account address is required')
    .transform(value => value.trim())
});

function readApprovedAccountsFromStorage(): ApprovedAccountRecord[] {
  if (typeof window === 'undefined') {
    return([]);
  }

  const stored = window.localStorage.getItem(STORAGE_KEY);
  if (!stored) {
    return([]);
  }

  const result = safeParseJson(stored, ApprovedAccountListSchema, 'ApprovedAccounts.readStorage');
  if (!result.success) {
    return([]);
  }

  return(result.data.map(record => ({
    ...record,
    name: record.name.trim(),
    address: record.address.trim()
  })));
}

function writeApprovedAccountsToStorage(records: ApprovedAccountRecord[]): void {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

/**
 * Get all approved accounts
 */
export async function getApprovedAccounts(): Promise<ApprovedAccountRecord[]> {
  return(readApprovedAccountsFromStorage());
}

/**
 * Add a new approved account
 */
export async function addApprovedAccount(
  account: Omit<ApprovedAccountRecord, 'id' | 'createdAt'>,
  userClient?: KeetaNet.UserClient,
  tokenAccount?: KeetaAccount
): Promise<void> {
  const existing = await getApprovedAccounts();

  const validation = ApprovedAccountInputSchema.safeParse(account);
  if (!validation.success) {
    throw(new Error(validation.error.issues[0]?.message ?? 'Invalid approved account input'));
  }

  const normalizedAccount = validation.data;

  const duplicate = existing.find(a => a.address === normalizedAccount.address);
  if (duplicate) {
    throw(new Error('Account is already approved'));
  }

  let normalizedTargetAccount: KeetaAccount | null = null;
  try {
    normalizedTargetAccount = KeetaNet.lib.Account.fromPublicKeyString(normalizedAccount.address);
  } catch {
    secureLogger.warn('Attempted to add approved account with invalid address', {
      address: normalizedAccount.address
    });
    throw(new Error('Invalid Keeta address format'));
  }

  if (userClient && tokenAccount && normalizedTargetAccount) {
    secureLogger.info('Approving account on-chain via SDK');
    await approveAccount(userClient, tokenAccount, normalizedTargetAccount);
    secureLogger.info('Account approved on-chain via SDK');
  }

  const newAccount: ApprovedAccountRecord = {
    id: generateSecureIdentifier('approved', 12),
    name: normalizedAccount.name,
    address: normalizedAccount.address,
    createdAt: Date.now()
  };

  const updated = [...existing, newAccount];
  writeApprovedAccountsToStorage(updated);
}

/**
 * Remove an approved account
 */
export async function removeApprovedAccount(
  accountId: string,
  userClient?: KeetaNet.UserClient,
  tokenAccount?: KeetaAccount
): Promise<void> {
  const existing = await getApprovedAccounts();
  const accountToRemove = existing.find(account => account.id === accountId);

  if (!accountToRemove) {
    throw(new Error('Approved account not found'));
  }

  if (userClient && tokenAccount) {
    secureLogger.info('Unapproving account on-chain via SDK');
    const targetAccount = KeetaNet.lib.Account.fromPublicKeyString(accountToRemove.address);
    await unapproveAccount(userClient, tokenAccount, targetAccount);
    secureLogger.info('Account unapproved on-chain via SDK');
  }

  const updated = existing.filter(account => account.id !== accountId);
  writeApprovedAccountsToStorage(updated);
}

/**
 * Check if an account is approved
 */
export async function isAccountApproved(address: string): Promise<boolean> {
  const approved = await getApprovedAccounts();
  return(approved.some(account => account.address === address));
}

/**
 * Get approved account by address
 */
export async function getApprovedAccountByAddress(address: string): Promise<ApprovedAccountRecord | null> {
  const approved = await getApprovedAccounts();
  return(approved.find(account => account.address === address) ?? null);
}

/**
 * Update an approved account
 */
export async function updateApprovedAccount(accountId: string, updates: Partial<Pick<ApprovedAccountRecord, 'name'>>): Promise<void> {
  const existing = await getApprovedAccounts();
  const accountIndex = existing.findIndex(account => account.id === accountId);

  if (accountIndex === -1) {
    throw(new Error('Approved account not found'));
  }

  const updated = [...existing];
  updated[accountIndex] = {
    ...updated[accountIndex],
    ...updates,
    name: updates.name?.trim() ?? updated[accountIndex].name
  };

  writeApprovedAccountsToStorage(updated);
}

// ============================================================================
// SDK Functions for On-Chain Approved Accounts Management
// ============================================================================

/**
 * Approve an account to use a token by granting ACCESS permissions
 *
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to approve access to
 * @param targetAccount - The account to approve
 * @returns Promise<string> - Transaction hash
 */
export async function approveAccount(
  userClient: KeetaNet.UserClient,
  tokenAccount: KeetaAccount,
  targetAccount: KeetaAccount
): Promise<PublishBuilderResult> {
  try {
    secureLogger.info('Granting ACCESS permission to account', {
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

    // Grant ACCESS permission to the target account for this token
    builder.updatePermissions(
      targetAccount,
      new KeetaNet.lib.Permissions(['ACCESS']) satisfies KeetaPermissions, // Permissions to add
      tokenAccount, // Target token
      KeetaNet.lib.Block.AdjustMethod.ADD, // Add permissions
      { account: tokenAccount } // Token account context
    );

    secureLogger.debug('Computing approval transaction blocks');
    await builder.computeBlocks();

    secureLogger.debug('Publishing approval transaction');
    const publishResult = await userClient.publishBuilder(builder);

    secureLogger.info('Account approved successfully', { publishResult });
    return(publishResult);
  } catch (error) {
    secureLogger.error('Failed to approve account via SDK', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw(new Error(`Failed to approve account: ${reason}`));
  }
}

/**
 * Unapprove an account by removing ACCESS permissions
 *
 * @param userClient - The Keeta UserClient instance
 * @param tokenAccount - The token account to unapprove access to
 * @param targetAccount - The account to unapprove
 * @returns Promise<string> - Transaction hash
 */
export async function unapproveAccount(
  userClient: KeetaNet.UserClient,
  tokenAccount: KeetaAccount,
  targetAccount: KeetaAccount
): Promise<PublishBuilderResult> {
  try {
    secureLogger.info('Revoking ACCESS permission from account', {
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
      new KeetaNet.lib.Permissions(['ACCESS']) satisfies KeetaPermissions, // Permissions to remove
      tokenAccount, // Target token
      KeetaNet.lib.Block.AdjustMethod.SUBTRACT, // Remove permissions
      { account: tokenAccount } // Token account context
    );

    secureLogger.debug('Computing revoke transaction blocks');
    await builder.computeBlocks();

    secureLogger.debug('Publishing revoke transaction');
    const publishResult = await userClient.publishBuilder(builder);

    secureLogger.info('Account unapproved successfully', { publishResult });
    return(publishResult);
  } catch (error) {
    secureLogger.error('Failed to unapprove account via SDK', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw(new Error(`Failed to unapprove account: ${reason}`));
  }
}
