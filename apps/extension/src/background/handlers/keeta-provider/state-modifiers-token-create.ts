import { Effect, Data } from 'effect';
import type { UserClient } from '@keetanetwork/keetanet-client';
import { buildTokenCreateBundle, applyBuilderPlanAsync } from '@keetanetwork/wallet-core';
import type { SessionControllerService } from '../../session-controller-effect';
import { getSessionStateEffect, sessionControllerLayer } from '../../session-controller-effect';
import { runBackgroundEffect } from '../../effect-runtime';
import { userClientRegistry } from '../../user-client-registry';

export class TokenCreationHandlerError extends Data.TaggedError('TokenCreationHandlerError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

interface PreviewResult {
	blocks: {
		bytes: number[];
		bytesHex: string;
		hash: string | null;
	}[];
	success: boolean;
	estimatedFees?: string;
}

interface CreateTokenParams {
	name: string;
	ticker: string;
	decimals: number;
	supply: string;
	accessMode?: 'public' | 'private';
}

const getErrorMessage = (error: unknown): string => {
	if (error instanceof Error) {
		return (error.message);
	}
	if (typeof error === 'string') {
		return (error);
	}
	return ('Unknown error');
};

const getUserClientEffect = (): Effect.Effect<{
	client: UserClient;
	account: UserClient['account'];
	signer?: UserClient['signer'];
	accountAddress: string;
}, TokenCreationHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new TokenCreationHandlerError({
				operation: 'getUserClient',
				message: 'Wallet is locked'
			})));
		}

		const context = yield* Effect.tryPromise({
			try: () => userClientRegistry.getActiveClient(),
			catch: (error) => new TokenCreationHandlerError({
				operation: 'getUserClient',
				message: getErrorMessage(error),
				cause: error
			})
		});

		return ({
			client: context.client,
			account: context.account,
			signer: context.client.signer,
			accountAddress: context.accountAddress
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TokenCreationHandlerError
				? error
				: new TokenCreationHandlerError({
					operation: 'getUserClient',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

const validateTokenParams = (params: CreateTokenParams): Effect.Effect<void, TokenCreationHandlerError> =>
	Effect.gen(function* () {
		if (!params.name || typeof params.name !== 'string' || params.name.trim().length === 0) {
			return (yield* Effect.fail(new TokenCreationHandlerError({
				operation: 'validateTokenParams',
				message: 'Token name is required'
			})));
		}

		if (!params.ticker || typeof params.ticker !== 'string' || params.ticker.trim().length === 0) {
			return (yield* Effect.fail(new TokenCreationHandlerError({
				operation: 'validateTokenParams',
				message: 'Token ticker is required'
			})));
		}

		if (typeof params.decimals !== 'number' || params.decimals < 0 || params.decimals > 18) {
			return (yield* Effect.fail(new TokenCreationHandlerError({
				operation: 'validateTokenParams',
				message: 'Decimals must be between 0 and 18'
			})));
		}

		if (!params.supply || typeof params.supply !== 'string' || params.supply.trim().length === 0) {
			return (yield* Effect.fail(new TokenCreationHandlerError({
				operation: 'validateTokenParams',
				message: 'Initial supply is required'
			})));
		}

		const supplyBigInt = BigInt(params.supply);
		if (supplyBigInt < 0n) {
			return (yield* Effect.fail(new TokenCreationHandlerError({
				operation: 'validateTokenParams',
				message: 'Initial supply cannot be negative'
			})));
		}

		if (params.accessMode) {
			const validModes = ['public', 'private'];
			if (!validModes.includes(params.accessMode)) {
				return (yield* Effect.fail(new TokenCreationHandlerError({
					operation: 'validateTokenParams',
					message: 'Access mode must be "public" or "private"'
				})));
			}
		}
	});

interface BlockObject {
	toBytes?: () => Uint8Array;
	hash?: { toString?: () => string } | string;
}

const isBlockObject = (value: unknown): value is BlockObject =>
	typeof value === 'object' && value !== null;

const serializeBlock = (block: unknown): {
	bytes: number[];
	bytesHex: string;
	hash: string | null;
} => {
	if (!isBlockObject(block)) {
		return ({ bytes: [], bytesHex: '', hash: null });
	}

	try {
		const bytes = block.toBytes?.() ?? new Uint8Array([]);
		const byteArray = Array.from(new Uint8Array(bytes));

		let hashValue: string | null = null;
		if (block.hash) {
			if (typeof block.hash === 'string') {
				hashValue = block.hash;
			} else if (typeof block.hash?.toString === 'function') {
				hashValue = block.hash.toString();
			}
		}

		return ({
			bytes: byteArray,
			bytesHex: byteArray.map((byte) => byte.toString(16).padStart(2, '0')).join(''),
			hash: hashValue
		});
	} catch {
		return ({ bytes: [], bytesHex: '', hash: null });
	}
};

const previewCreateTokenEffect = (
	params: CreateTokenParams
): Effect.Effect<PreviewResult, TokenCreationHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		yield* validateTokenParams(params);

		const { client, account, signer } = yield* getUserClientEffect();

		const builder = client.initBuilder();

		builder.updateAccounts({
			account: client.account,
			...(client.signer ? { signer: client.signer } : {})
		});

		const bundle = buildTokenCreateBundle({
			name: params.name.trim(),
			ticker: params.ticker.trim(),
			decimalPlaces: params.decimals,
			initialSupply: BigInt(params.supply),
			accessMode: params.accessMode ?? 'private'
		});

		yield* Effect.tryPromise(() =>
			applyBuilderPlanAsync(builder, bundle.plan, {
				account: account,
				signer: signer ?? undefined
			})
		).pipe(
			Effect.mapError((error) =>
				new TokenCreationHandlerError({
					operation: 'previewCreateToken',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		const result = yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new TokenCreationHandlerError({
					operation: 'previewCreateToken',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		const blocks = result?.blocks;
		if (!Array.isArray(blocks)) {
			return (yield* Effect.fail(new TokenCreationHandlerError({
				operation: 'previewCreateToken',
				message: 'computeBuilderBlocks returned invalid result: missing blocks array'
			})));
		}

		const serializedBlocks = blocks.map((block) => serializeBlock(block));

		return ({
			blocks: serializedBlocks,
			success: true
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TokenCreationHandlerError
				? error
				: new TokenCreationHandlerError({
					operation: 'previewCreateToken',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

export const previewCreateTokenAsync = async (params: CreateTokenParams): Promise<PreviewResult> => {
	return (await runBackgroundEffect(
		previewCreateTokenEffect(params).pipe(Effect.provide(sessionControllerLayer))
	));
};

export type { CreateTokenParams, PreviewResult };

interface CreateTokenResult {
	success: boolean;
	transactionHash?: string;
	tokenId?: string;
	error?: string;
}

const isRecordWithBlocks = (value: unknown): value is { blocks: unknown[] } => {
	return (typeof value === 'object' && value !== null && 'blocks' in value && Array.isArray(Reflect.get(value, 'blocks')));
};

const extractBlocksFromPublishResult = (result: unknown): { hash?: string }[] => {
	if (!isRecordWithBlocks(result)) {
		return ([]);
	}
	const blocks = result.blocks;
	const safeBlocks: { hash?: string }[] = [];
	blocks.forEach(() => {
		safeBlocks.push({ hash: undefined });
	});
	return (safeBlocks);
};

const isRecordWithAccount = (value: unknown): value is { account: unknown } => {
	return (typeof value === 'object' && value !== null && 'account' in value);
};

const extractAccountFromPublishResult = (result: unknown): unknown => {
	if (!isRecordWithAccount(result)) {
		return (undefined);
	}
	return (result.account);
};

const toAccountString = (value: unknown): string | null => {
	if (typeof value === 'string' && value.trim().length > 0 && /^[a-z2-7]+$/.test(value.trim())) {
		return (value.trim());
	}
	return (null);
};

interface PendingAccountObject {
	account?: unknown;
	publicKeyString?: string;
}

const isPendingAccountObject = (value: unknown): value is PendingAccountObject =>
	typeof value === 'object' && value !== null;

const extractTokenId = (pending: unknown): string | undefined => {
	if (!isPendingAccountObject(pending)) {
		return (undefined);
	}

	if (pending.account) {
		const accountStr = toAccountString(pending.account);
		if (accountStr) {
			return (accountStr);
		}
	}

	if (typeof pending.publicKeyString === 'string') {
		return (pending.publicKeyString);
	}

	return (undefined);
};

export const createTokenEffect = (
	params: CreateTokenParams,
	previewResult: PreviewResult,
	userConfirmed: boolean
): Effect.Effect<CreateTokenResult, TokenCreationHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		yield* validateTokenParams(params);

		if (!previewResult.success) {
			return (yield* Effect.fail(new TokenCreationHandlerError({
				operation: 'createToken',
				message: 'Token creation preview must succeed before execution'
			})));
		}

		if (!userConfirmed) {
			return (yield* Effect.fail(new TokenCreationHandlerError({
				operation: 'createToken',
				message: 'User confirmation required before execution'
			})));
		}

		const { client, account, signer } = yield* getUserClientEffect();

		const builder = client.initBuilder();

		builder.updateAccounts({
			account: client.account,
			...(client.signer ? { signer: client.signer } : {})
		});

		const bundle = buildTokenCreateBundle({
			name: params.name.trim(),
			ticker: params.ticker.trim(),
			decimalPlaces: params.decimals,
			initialSupply: BigInt(params.supply),
			accessMode: params.accessMode ?? 'private'
		});

		yield* Effect.tryPromise(() =>
			applyBuilderPlanAsync(builder, bundle.plan, {
				account: account,
				signer: signer ?? undefined
			})
		).pipe(
			Effect.mapError((error) =>
				new TokenCreationHandlerError({
					operation: 'createToken',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new TokenCreationHandlerError({
					operation: 'createToken',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		const publishResultRaw = yield* Effect.tryPromise({
			try: () => client.publishBuilder(builder),
			catch: (error) => new TokenCreationHandlerError({
				operation: 'createToken',
				message: getErrorMessage(error),
				cause: error
			})
		});

		const blocksRaw = extractBlocksFromPublishResult(publishResultRaw);

		if (blocksRaw.length === 0) {
			return ({
				success: false,
				error: 'Publish returned no blocks'
			});
		}

		const lastBlockRaw = blocksRaw[blocksRaw.length - 1];
		const getHashFromBlock = (block: { hash?: string }): string | undefined => {
			if (typeof block?.hash === 'string') {
				return (block.hash);
			}
			return (undefined);
		};

		const transactionHash = getHashFromBlock(lastBlockRaw);

		const tokenAccountRaw = extractAccountFromPublishResult(publishResultRaw);
		const tokenId = tokenAccountRaw
			? extractTokenId(tokenAccountRaw)
			: undefined;

		return ({
			success: true,
			transactionHash: transactionHash,
			tokenId: tokenId
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TokenCreationHandlerError
				? error
				: new TokenCreationHandlerError({
					operation: 'createToken',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

export type { CreateTokenResult };
