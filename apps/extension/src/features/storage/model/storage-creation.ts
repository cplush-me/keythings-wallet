import { Effect, Data } from 'effect';
import type * as KeetaNet from '~/lib/platform/keetanet-client';
import { applyBuilderPlanAsync, buildStorageCreateBundle, quoteBuilderFee } from '@keetanetwork/wallet-core';
import { assertSignerAccount } from '~/lib/keeta-account-types';
import { secureLogger } from '~/lib/secure-logger';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';
import { isVotingConflictError } from '~/lib/voting-conflict';
import { describeChainError } from '~/lib/chain-error-messages';
import type { StorageCreateParams } from './storage-types';

/**
 * Storage creation errors with semantic tags
 */
export class StorageError extends Data.TaggedError('StorageError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

const getErrorMessage = (error: unknown): string => {
	if (error instanceof Error && error.message) {
		return (error.message);
	}
	if (typeof error === 'string' && error.trim().length > 0) {
		return (error);
	}
	return ('Unknown error');
};

/**
 * Effect to create a storage account
 */
export const createStorageAccountEffect = (
	client: KeetaNet.UserClient,
	params: StorageCreateParams
): Effect.Effect<string, StorageError> =>
	Effect.gen(function* () {
		if (!client) {
			return (yield* Effect.fail(new StorageError({
				operation: 'createStorage',
				message: 'A connected wallet is required to create storage accounts.'
			})));
		}

		const signerAccount = yield* Effect.try({
			try: () => assertSignerAccount(client.account),
			catch: (e) => new StorageError({
				operation: 'createStorage',
				message: getErrorMessage(e),
				cause: e
			})
		});

		const builder = client.initBuilder();

		const bundle = buildStorageCreateBundle({
			name: params.name,
			description: params.description,
			metadata: params.metadata,
			permissions: params.permissions
		});

		const planState = yield* Effect.tryPromise({
			try: () => applyBuilderPlanAsync(builder, bundle.plan, {
				account: signerAccount,
				signer: signerAccount
			}),
			catch: (e) => new StorageError({
				operation: 'createStorage',
				message: getErrorMessage(e),
				cause: e
			})
		});

		const storageAddress = normalizeAccountPublicKey(planState.target);
		if (!storageAddress) {
			return (yield* Effect.fail(new StorageError({
				operation: 'createStorage',
				message: 'Unable to resolve storage account identifier.'
			})));
		}

		secureLogger.info('Storage create intent prepared', {
			onChainName: bundle.intent.onChainName,
			permissions: Array.from(bundle.intent.permissions)
		});

		yield* Effect.tryPromise({
			try: () => client.publishBuilder(builder),
			catch: (e) => {
				const message = getErrorMessage(e);
				secureLogger.error('Failed to create storage account via user client', { message });

				if (isVotingConflictError(message)) {
					return (new StorageError({
						operation: 'createStorage',
						message: 'Voting Conflict Error: The network has conflicting votes. Please try again in a few moments.',
						cause: e
					}));
				}

				const described = describeChainError(message);
				if (described !== null) {
					return (new StorageError({
						operation: 'createStorage',
						message: described,
						cause: e
					}));
				}

				return (new StorageError({
					operation: 'createStorage',
					message: `Failed to create storage account: ${message}`,
					cause: e
				}));
			}
		});

		return (storageAddress);
	});

/**
 * Effect to estimate storage creation fee
 */
export const estimateStorageCreationFeeEffect = (
	client: KeetaNet.UserClient,
	params: StorageCreateParams
): Effect.Effect<string, StorageError> =>
	Effect.gen(function* () {
		// '' means "could not determine", which callers must render differently
		// from a real zero. Reporting '0' here told users the operation was free
		// and left the balance failure at publish looking unprovoked.
		if (!client) {
			return ('');
		}

		const signerAccount = yield* Effect.try({
			try: () => assertSignerAccount(client.account),
			catch: (e) => new StorageError({
				operation: 'estimateFee',
				message: getErrorMessage(e),
				cause: e
			})
		});

		const builder = client.initBuilder();

		const bundle = buildStorageCreateBundle({
			name: params.name,
			description: params.description,
			metadata: params.metadata,
			permissions: params.permissions
		});

		const planState = yield* Effect.tryPromise({
			try: () => applyBuilderPlanAsync(builder, bundle.plan, {
				account: signerAccount,
				signer: signerAccount
			}),
			catch: (e) => new StorageError({
				operation: 'estimateFee',
				message: getErrorMessage(e),
				cause: e
			})
		});

		const storageAddress = normalizeAccountPublicKey(planState.target);
		if (!storageAddress) {
			return ('');
		}

		// Ask the representatives what they would charge, the same way the token
		// operation fee quote does. The previous approach read an undocumented
		// `builder.transaction.fee`, which is not populated for this builder, so
		// it always fell through to the '0' below.
		const feeAmount = yield* Effect.tryPromise({
			try: () => quoteBuilderFee(client, builder),
			catch: (e) => new StorageError({
				operation: 'estimateFee',
				message: getErrorMessage(e),
				cause: e
			})
		});

		return (feeAmount.toString());
	}).pipe(
		Effect.catchAll((error) => {
			secureLogger.warn('Failed to quote storage creation fee', { message: error.message });
			return (Effect.succeed(''));
		})
	);

/**
 * Legacy Promise-based wrappers for backward compatibility
 */
import { runUiEffect } from '~/lib/query-effect';

export async function createStorageAccount(
	client: KeetaNet.UserClient,
	params: StorageCreateParams
): Promise<string> {
	return (await runUiEffect(createStorageAccountEffect(client, params)));
}

export async function estimateStorageCreationFee(
	client: KeetaNet.UserClient,
	params: StorageCreateParams
): Promise<string> {
	return (await runUiEffect(estimateStorageCreationFeeEffect(client, params)));
}
