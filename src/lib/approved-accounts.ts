/**
 * Approved Accounts Management
 *
 * Provides functionality to manage approved accounts for tokens
 * using the KeetaNet SDK directly.
 */

import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { PermissionsInstance } from '@keetanetwork/wallet-core';
import { z } from 'zod';

import { secureLogger } from './secure-logger';
import { generateSecureIdentifier } from './secure-random';
import { db, type ApprovedAccountDB } from './db';

type KeetaAccount = InstanceType<typeof KeetaNet.lib.Account>;
type PublishBuilderResult = Awaited<ReturnType<KeetaNet.UserClient['publishBuilder']>>;

export interface ApprovedAccountRecord {
  id: string;
  name: string;
  address: string;
  createdAt: number;
}

const ApprovedAccountRecordSchema: z.ZodType<ApprovedAccountRecord> = z.object({
  id: z.string().min(1),
  name: z.string(),
  address: z.string().min(1),
  createdAt: z.number().int()
});

const ApprovedAccountInputSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required').transform(value => value.trim()),
  address: z
    .string()
    .trim()
    .min(1, 'Account address is required')
    .transform(value => value.trim())
});

const mapDbRecord = (record: ApprovedAccountDB): ApprovedAccountRecord => ({
  id: record.id,
  name: record.name,
  address: record.address,
  createdAt: record.createdAt
});

async function readApprovedAccounts(): Promise<ApprovedAccountRecord[]> {
  try {
    const records = await db.approvedAccounts.toArray();
    return(records.map(mapDbRecord));
  } catch (error) {
    secureLogger.error('ApprovedAccounts.readFailed', error);
    return([]);
  }
}

async function writeApprovedAccount(record: ApprovedAccountRecord): Promise<void> {
  const validation = ApprovedAccountRecordSchema.safeParse(record);
  if (!validation.success) {
    secureLogger.error('ApprovedAccounts.writeValidationFailed', { issues: validation.error.issues });
    throw(new Error('Invalid approved account record'));
  }

  try {
    await db.approvedAccounts.put(record);
  } catch (error) {
    secureLogger.error('ApprovedAccounts.writeFailed', error);
    throw(error);
  }
}

async function deleteApprovedAccount(id: string): Promise<void> {
  try {
    await db.approvedAccounts.delete(id);
  } catch (error) {
    secureLogger.error('ApprovedAccounts.deleteFailed', error);
    throw(error);
  }
}

async function getApprovedAccountByAddressInternal(address: string): Promise<ApprovedAccountRecord | null> {
  try {
    const record = await db.approvedAccounts.where('address').equals(address).first();
    return(record ? mapDbRecord(record) : null);
  } catch (error) {
    secureLogger.error('ApprovedAccounts.lookupFailed', error);
    return(null);
  }
}

/**
 * Approve an account by granting ACCESS permissions
 *
 * @param userClient - The Keeta UserClient instance
 * @param tokenAddress - The token account to approve access to
 * @param targetAccount - The account to approve
 * @returns Promise<string> - Transaction hash
 */
export async function approveAccount(
  userClient: KeetaNet.UserClient,
  tokenAddress: KeetaAccount,
  targetAccount: KeetaAccount
): Promise<PublishBuilderResult> {
  try {
    secureLogger.info('Granting ACCESS permission to account', {
      tokenAddress: tokenAddress.publicKeyString.get(),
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
      new KeetaNet.lib.Permissions(['ACCESS']) satisfies PermissionsInstance, // Permissions to add
      tokenAddress, // Target token
      KeetaNet.lib.Block.AdjustMethod.ADD, // Add permissions
      { account: tokenAddress } // Token account context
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
 * @param tokenAddress - The token account to unapprove access to
 * @param targetAccount - The account to unapprove
 * @returns Promise<string> - Transaction hash
 */
export async function unapproveAccount(
  userClient: KeetaNet.UserClient,
  tokenAddress: KeetaAccount,
  targetAccount: KeetaAccount
): Promise<PublishBuilderResult> {
  try {
    secureLogger.info('Removing ACCESS permission from account', {
      tokenAddress: tokenAddress.publicKeyString.get(),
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
      tokenAddress, // Target token
      KeetaNet.lib.Block.AdjustMethod.SUBTRACT, // Remove permissions
      { account: tokenAddress } // Token account context
    );

    secureLogger.debug('Computing unapproval transaction blocks');
    await builder.computeBlocks();

    secureLogger.debug('Publishing unapproval transaction');
    const publishResult = await userClient.publishBuilder(builder);

    secureLogger.info('Account unapproved successfully', { publishResult });
    return(publishResult);
  } catch (error) {
    secureLogger.error('Failed to unapprove account via SDK', error);
    const reason = error instanceof Error ? error.message : String(error);
    throw(new Error(`Failed to unapprove account: ${reason}`));
  }
}

/**
 * Get all approved accounts
 */
export async function getApprovedAccounts(): Promise<ApprovedAccountRecord[]> {
  return(await readApprovedAccounts());
}

/**
 * Add a new approved account
 */
export async function addApprovedAccount(
  account: Omit<ApprovedAccountRecord, 'id' | 'createdAt'>,
  userClient?: KeetaNet.UserClient,
  tokenAddress?: KeetaAccount
): Promise<void> {
  const validation = ApprovedAccountInputSchema.safeParse(account);
  if (!validation.success) {
    throw(new Error(validation.error.issues[0]?.message ?? 'Invalid approved account input'));
  }

  const normalizedAccount = validation.data;

  const duplicate = await getApprovedAccountByAddressInternal(normalizedAccount.address);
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

  if (userClient && tokenAddress && normalizedTargetAccount) {
    secureLogger.info('Approving account on-chain via SDK');
    await approveAccount(userClient, tokenAddress, normalizedTargetAccount);
    secureLogger.info('Account approved on-chain via SDK');
  }

  const newAccount: ApprovedAccountRecord = {
    id: generateSecureIdentifier('approved', 12),
    name: normalizedAccount.name,
    address: normalizedAccount.address,
    createdAt: Date.now()
  };

  await writeApprovedAccount(newAccount);
}

/**
 * Remove an approved account
 */
export async function removeApprovedAccount(
  accountId: string,
  userClient?: KeetaNet.UserClient,
  tokenAddress?: KeetaAccount
): Promise<void> {
  const accountToRemove = await db.approvedAccounts.get(accountId);

  if (!accountToRemove) {
    throw(new Error('Approved account not found'));
  }

  if (userClient && tokenAddress) {
    secureLogger.info('Unapproving account on-chain via SDK');
    const targetAccount = KeetaNet.lib.Account.fromPublicKeyString(accountToRemove.address);
    await unapproveAccount(userClient, tokenAddress, targetAccount);
    secureLogger.info('Account unapproved on-chain via SDK');
  }

  await deleteApprovedAccount(accountId);
}

/**
 * Check if an account is approved
 */
export async function isAccountApproved(address: string): Promise<boolean> {
  const record = await getApprovedAccountByAddressInternal(address);
  return(Boolean(record));
}

/**
 * Get approved account by address
 */
export async function getApprovedAccountByAddress(address: string): Promise<ApprovedAccountRecord | null> {
  return(await getApprovedAccountByAddressInternal(address));
}

/**
 * Update an approved account
 */
export async function updateApprovedAccount(accountId: string, updates: Partial<Pick<ApprovedAccountRecord, 'name'>>): Promise<void> {
  const existing = await db.approvedAccounts.get(accountId);

  if (!existing) {
    throw(new Error('Approved account not found'));
  }

  const updated: ApprovedAccountRecord = {
    ...existing,
    name: updates.name?.trim() ?? existing.name
  };

  await writeApprovedAccount(updated);
}
