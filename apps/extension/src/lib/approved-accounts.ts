/**
 * Approved Accounts Management
 *
 * Provides functionality to manage approved accounts for tokens
 * using the KeetaNet SDK directly.
 */

import * as KeetaNet from '~/lib/platform/keetanet-client';
import { applyBuilderPlan, buildUpdatePermissionsBundle } from '@keetanetwork/wallet-core';
import { Schema, Either } from 'effect';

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

const ApprovedAccountRecordSchema = Schema.Struct({
	id: Schema.String.pipe(Schema.minLength(1)),
	name: Schema.String,
	address: Schema.String.pipe(Schema.minLength(1)),
	createdAt: Schema.Number.pipe(Schema.int())
});

const ApprovedAccountInputSchema = Schema.Struct({
	name: Schema.String.pipe(Schema.trimmed(), Schema.minLength(1)),
	address: Schema.String.pipe(Schema.trimmed(), Schema.minLength(1))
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
		return (records.map(mapDbRecord));
	} catch (error) {
		secureLogger.error('ApprovedAccounts.readFailed', error);
		return ([]);
	}
}

async function writeApprovedAccount(record: ApprovedAccountRecord): Promise<void> {
	const validation = Schema.validateEither(ApprovedAccountRecordSchema)(record);
	if (Either.isLeft(validation)) {
		secureLogger.error('ApprovedAccounts.writeValidationFailed', { issues: String(validation.left) });
		throw (new Error('Invalid approved account record'));
	}

	try {
		await db.approvedAccounts.put(record);
	} catch (error) {
		secureLogger.error('ApprovedAccounts.writeFailed', error);
		throw (error);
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

		const signerAccount = userClient.signer ?? undefined;
		const bundle = buildUpdatePermissionsBundle({
			principalAddress: targetAccount.publicKeyString.get(),
			permissions: ['ACCESS'],
			method: 'ADD',
			accountRef: 'target',
			targetAddress: tokenAddress.publicKeyString.get()
		});

		applyBuilderPlan(builder, bundle.plan, {
			account: userClient.account,
			signer: signerAccount,
			target: tokenAddress
		});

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

		const signerAccount = userClient.signer ?? undefined;
		const bundle = buildUpdatePermissionsBundle({
			principalAddress: targetAccount.publicKeyString.get(),
			permissions: ['ACCESS'],
			method: 'SUBTRACT',
			accountRef: 'target',
			targetAddress: tokenAddress.publicKeyString.get()
		});

		applyBuilderPlan(builder, bundle.plan, {
			account: userClient.account,
			signer: signerAccount,
			target: tokenAddress
		});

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
	const validation = Schema.validateEither(ApprovedAccountInputSchema)(account);
	if (Either.isLeft(validation)) {
		const issue = validation.left;
		const message = typeof issue === 'string' ? issue : 'Invalid approved account input';
		throw (new Error(message));
	}

	const normalizedAccount = validation.right;

	const duplicate = await getApprovedAccountByAddressInternal(normalizedAccount.address);
	if (duplicate) {
		throw (new Error('Account is already approved'));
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
