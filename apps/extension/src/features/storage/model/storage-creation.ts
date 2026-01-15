import * as KeetaNet from '~/lib/platform/keetanet-client';
import { applyBuilderPlanAsync, buildStorageCreateBundle } from '@keetanetwork/wallet-core';
import { assertSignerAccount } from '~/lib/keeta-account-types';
import { secureLogger } from '~/lib/secure-logger';
import { safeParseJsonSimple } from '~/lib/safe-json';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';
import type { StorageCreateParams } from './storage-types';

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const normaliseErrorMessage = (error: unknown): string => {
	if (error instanceof Error && error.message) {
		return (error.message);
	}

	if (typeof error === 'string' && error.trim().length > 0) {
		return (error);
	}

	if (isRecord(error)) {
		const maybeMessage = error.message;
		if (typeof maybeMessage === 'string' && maybeMessage.trim().length > 0) {
			return (maybeMessage);
		}

		const serialised = safeParseJsonSimple(JSON.stringify(error));
		if (serialised) {
			return (typeof serialised === 'string' ? serialised : JSON.stringify(serialised));
		}
	}

	return ('Unknown error');
};

export async function createStorageAccount(
	client: KeetaNet.UserClient,
	params: StorageCreateParams
): Promise<string> {
	if (!client) {
		throw (new Error('A connected wallet is required to create storage accounts.'));
	}

	const signerAccount = assertSignerAccount(client.account);

	try {
		const builder = client.initBuilder();

		const bundle = buildStorageCreateBundle({
			name: params.name,
			description: params.description,
			metadata: params.metadata,
			permissions: params.permissions
		});

		const planState = await applyBuilderPlanAsync(builder, bundle.plan, {
			account: signerAccount,
			signer: signerAccount
		});

		const storageAddress = normalizeAccountPublicKey(planState.target);
		if (!storageAddress) {
			throw (new Error('Unable to resolve storage account identifier.'));
		}

		secureLogger.info('Storage create intent prepared', {
			onChainName: bundle.intent.onChainName,
			permissions: Array.from(bundle.intent.permissions)
		});

		await client.publishBuilder(builder);

		return (storageAddress);
	} catch (error) {
		const message = normaliseErrorMessage(error);
		secureLogger.error('Failed to create storage account via user client', { message });

		if (message.includes('we have an existing vote for a successor') ||
			message.includes('cannot vote for this block')) {
			throw (new Error('Voting Conflict Error: The network has conflicting votes. Please try again in a few moments.'));
		}

		throw (new Error(`Failed to create storage account: ${message}`));
	}
}

export async function estimateStorageCreationFee(
	client: KeetaNet.UserClient,
	params: StorageCreateParams
): Promise<string> {
	if (!client) {
		return ('0');
	}

	const signerAccount = assertSignerAccount(client.account);

	try {
		const builder = client.initBuilder();

		const bundle = buildStorageCreateBundle({
			name: params.name,
			description: params.description,
			metadata: params.metadata,
			permissions: params.permissions
		});

		const planState = await applyBuilderPlanAsync(builder, bundle.plan, {
			account: signerAccount,
			signer: signerAccount
		});

		const storageAddress = normalizeAccountPublicKey(planState.target);
		if (!storageAddress) {
			return ('0');
		}

		KeetaNet.lib.Account.fromPublicKeyString(storageAddress);

		const isWithFee = (v: unknown): v is { transaction: { fee: bigint | string }} =>
			typeof v === 'object' && v !== null && 'transaction' in v;

		if (isWithFee(builder) && builder.transaction?.fee) {
			return (builder.transaction.fee.toString());
		}

		return ('0');
	} catch (error) {
		const message = normaliseErrorMessage(error);
		secureLogger.warn(`Failed to estimate storage creation fee: ${message}`);
		return ('0');
	}
}
