import * as KeetaNet from '@keetanetwork/keetanet-client';

import { AccountKeyAlgorithm, assertSignerAccount } from './keeta-account-types';
import { toBaseFlagNames } from './permissions-utils';
import { secureLogger } from './secure-logger';
import { safeParseJsonSimple } from './safe-json';
import { normalizeAccountPublicKey } from './public-key-utils';

export interface CreateStorageAccountParams {
	client: KeetaNet.UserClient;
	name: string;
	description: string;
	metadata: string;
	permissions: string[];
}

const { Account, Permissions } = KeetaNet.lib;

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const normaliseErrorMessage = (error: unknown): string => {
	if (error instanceof Error && error.message) {
		return(error.message);
	}

	if (typeof error === 'string' && error.trim().length > 0) {
		return(error);
	}

	if (isRecord(error)) {
		const maybeMessage = error.message;
		if (typeof maybeMessage === 'string' && maybeMessage.trim().length > 0) {
			return(maybeMessage);
		}

		// Attempt to surface meaningful fields without leaking secrets
		const serialised = safeParseJsonSimple(JSON.stringify(error));
		if (serialised) {
			return(typeof serialised === 'string' ? serialised : JSON.stringify(serialised));
		}
	}

	return('Unknown error');
};

const normaliseStorageName = (value: string): string => {
	const trimmed = (value ?? '').trim();
	if (!trimmed) {
		return('STORAGE_ACCOUNT');
	}

	// SDK constraint: ^[A-Z_]*$ length <= 50. Mirror token override by coercing to uppercase
	// and replacing unsupported characters, while keeping a readable fallback in description.
	const upper = trimmed.toUpperCase();
	const cleaned = upper.replace(/[^A-Z_]/g, '_');
	const squashed = cleaned.replace(/_+/g, '_').replace(/^_+|_+$/g, '');
	const limited = squashed.slice(0, 50);

	return(limited.length > 0 ? limited : 'STORAGE_ACCOUNT');
};

export async function createStorageAccount({
	client,
	name,
	description,
	metadata,
	permissions
}: CreateStorageAccountParams): Promise<string> {
	if (!client) {
		throw(new Error('A connected wallet is required to create storage accounts.'));
	}

	const signerAccount = assertSignerAccount(client.account);

	try {
		const builder = client.initBuilder();

		builder.updateAccounts({
			signer: signerAccount,
			account: signerAccount
		});

		const pendingStorage = builder.generateIdentifier(AccountKeyAlgorithm.STORAGE, {
			signer: signerAccount,
			account: signerAccount
		});

		await builder.computeBlocks();

		const storageAccountCandidate = isRecord(pendingStorage) && 'account' in pendingStorage && pendingStorage.account
			? pendingStorage.account
			: pendingStorage;

		const storageAddress = normalizeAccountPublicKey(storageAccountCandidate);

		if (!storageAddress) {
			throw(new Error('Unable to resolve storage account identifier.'));
		}

		const resolvedStorageAccount = Account.fromPublicKeyString(storageAddress);

		const onChainName = normaliseStorageName(name);
		const infoDescription = description?.trim() || name;
		const infoMetadata = metadata?.trim() || '';

		const normalisedPermissions = toBaseFlagNames(permissions);
		const defaultPermissions = new Permissions(normalisedPermissions);

		builder.setInfo(
			{
				name: onChainName,
				description: infoDescription,
				metadata: infoMetadata,
				defaultPermission: defaultPermissions
			},
			{ account: resolvedStorageAccount }
		);

		await client.publishBuilder(builder);

		return(storageAddress);
	} catch (error) {
		const message = normaliseErrorMessage(error);
		secureLogger.error('Failed to create storage account via user client', { message });

		// Check for voting conflict error
		if (message.includes('we have an existing vote for a successor') ||
			message.includes('cannot vote for this block')) {
			throw(new Error('Voting Conflict Error: The network has conflicting votes. Please try again in a few moments.'));
		}

		throw(new Error(`Failed to create storage account: ${message}`));
	}
}

export async function estimateCreateStorageFee({
	client,
	name,
	description,
	metadata,
	permissions
}: CreateStorageAccountParams): Promise<string> {
	if (!client) {
		return('0');
	}

	const signerAccount = assertSignerAccount(client.account);

	try {
		const builder = client.initBuilder();

		builder.updateAccounts({
			signer: signerAccount,
			account: signerAccount
		});

		const pendingStorage = builder.generateIdentifier(AccountKeyAlgorithm.STORAGE, {
			signer: signerAccount,
			account: signerAccount
		});

		const storageAccountCandidate = isRecord(pendingStorage) && 'account' in pendingStorage && pendingStorage.account
			? pendingStorage.account
			: pendingStorage;

		const storageAddress = normalizeAccountPublicKey(storageAccountCandidate);

		if (!storageAddress) {
			return('0');
		}

		const resolvedStorageAccount = Account.fromPublicKeyString(storageAddress);

		const onChainName = normaliseStorageName(name);
		const infoDescription = description?.trim() || name;
		const infoMetadata = metadata?.trim() || '';

		const normalisedPermissions = toBaseFlagNames(permissions);
		const defaultPermissions = new Permissions(normalisedPermissions);

		builder.setInfo(
			{
				name: onChainName,
				description: infoDescription,
				metadata: infoMetadata,
				defaultPermission: defaultPermissions
			},
			{ account: resolvedStorageAccount }
		);

		await builder.computeBlocks();

		// Access the fee from the transaction builder
		// Note: Using 'any' cast as direct property access might vary by SDK version definitions
		// checking for common patterns: builder.transaction.fee or builder.fee
		const builderc = builder as unknown as { transaction: { fee: bigint | string }};

		if (builderc.transaction?.fee) {
			return(builderc.transaction.fee.toString());
		}

		return('0');
	} catch (error) {
		const message = normaliseErrorMessage(error);
		secureLogger.warn(`Failed to estimate storage creation fee: ${message}`);
		return('0');
	}
}
