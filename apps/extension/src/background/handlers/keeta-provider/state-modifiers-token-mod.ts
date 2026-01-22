import { Effect, Data } from 'effect';
import type { UserClient } from '@keetanetwork/keetanet-client';
import { buildTokenSupplyBundle, buildTokenSupplyDeltaBundle, applyBuilderPlanAsync } from '@keetanetwork/wallet-core';
import type { SessionControllerService } from '../../session-controller-effect';
import { getSessionStateEffect, sessionControllerLayer } from '../../session-controller-effect';
import { runBackgroundEffect } from '../../effect-runtime';
import { userClientRegistry } from '../../user-client-registry';

export class TokenModificationHandlerError extends Data.TaggedError('TokenModificationHandlerError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

interface ModifyTokenSupplyParams {
	tokenAddress: string;
	action: 'mint' | 'burn';
	amount: string;
}

interface ModifyTokenSupplyDeltaParams {
	tokenAddress: string;
	delta: string;
}

interface TokenSupplyPreviewResult {
	blocks: {
		bytes: number[];
		bytesHex: string;
		hash: string | null;
	}[];
	success: boolean;
	estimatedFees?: string;
}

interface TokenSupplyResult {
	success: boolean;
	transactionHash?: string;
	tokenId?: string;
	error?: string;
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

const isValidTokenAddress = (value: string): boolean => {
	return (typeof value === 'string' && value.trim().length > 0 && /^[a-z2-7]+$/.test(value.trim()));
};

const isValidAmount = (value: string): boolean => {
	if (typeof value !== 'string' || value.trim().length === 0) {
		return (false);
	}
	try {
		const bigIntValue = BigInt(value);
		return (bigIntValue > 0n);
	} catch {
		return (false);
	}
};

const isValidDelta = (value: string): boolean => {
	if (typeof value !== 'string' || value.trim().length === 0) {
		return (false);
	}
	try {
		const bigIntValue = BigInt(value);
		return (bigIntValue !== 0n);
	} catch {
		return (false);
	}
};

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

const getUserClientEffect = (): Effect.Effect<{
	client: UserClient;
	account: UserClient['account'];
	signer?: UserClient['signer'];
	accountAddress: string;
}, TokenModificationHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'getUserClient',
				message: 'Wallet is locked'
			})));
		}

		const context = yield* Effect.tryPromise({
			try: () => userClientRegistry.getActiveClient(),
			catch: (error) => new TokenModificationHandlerError({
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
			error instanceof TokenModificationHandlerError
				? error
				: new TokenModificationHandlerError({
					operation: 'getUserClient',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

const modifyTokenSupplyPreviewEffect = (
	params: ModifyTokenSupplyParams
): Effect.Effect<TokenSupplyPreviewResult, TokenModificationHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		if (!isValidTokenAddress(params.tokenAddress)) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyPreview',
				message: 'Invalid token address'
			})));
		}

		if (!isValidAmount(params.amount)) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyPreview',
				message: 'Amount must be a positive integer string'
			})));
		}

		if (params.action !== 'mint' && params.action !== 'burn') {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyPreview',
				message: 'Action must be mint or burn'
			})));
		}

		const { client, account, signer } = yield* getUserClientEffect();

		const builder = client.initBuilder();

		builder.updateAccounts({
			account: client.account,
			...(client.signer ? { signer: client.signer } : {})
		});

		const bundle = buildTokenSupplyBundle({
			tokenAddress: params.tokenAddress.trim(),
			action: params.action,
			amount: BigInt(params.amount)
		});

		yield* Effect.tryPromise(() =>
			applyBuilderPlanAsync(builder, bundle.plan, {
				account: account,
				signer: signer ?? undefined
			})
		).pipe(
			Effect.mapError((error) =>
				new TokenModificationHandlerError({
					operation: 'modifyTokenSupplyPreview',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		const result = yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new TokenModificationHandlerError({
					operation: 'modifyTokenSupplyPreview',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		const blocksRaw = result.blocks;
		if (!Array.isArray(blocksRaw)) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyPreview',
				message: 'computeBuilderBlocks returned invalid result: missing blocks array'
			})));
		}

		const serializedBlocks = blocksRaw.map((block) => serializeBlock(block));

		return ({
			blocks: serializedBlocks,
			success: true
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TokenModificationHandlerError
				? error
				: new TokenModificationHandlerError({
					operation: 'modifyTokenSupplyPreview',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

const modifyTokenSupplyDeltaPreviewEffect = (
	params: ModifyTokenSupplyDeltaParams
): Effect.Effect<TokenSupplyPreviewResult, TokenModificationHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		if (!isValidTokenAddress(params.tokenAddress)) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyDeltaPreview',
				message: 'Invalid token address'
			})));
		}

		if (!isValidDelta(params.delta)) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyDeltaPreview',
				message: 'Delta must be a non-zero integer string (positive for mint, negative for burn)'
			})));
		}

		const { client, account, signer } = yield* getUserClientEffect();

		const builder = client.initBuilder();

		builder.updateAccounts({
			account: client.account,
			...(client.signer ? { signer: client.signer } : {})
		});

		const bundle = buildTokenSupplyDeltaBundle({
			tokenAddress: params.tokenAddress.trim(),
			delta: BigInt(params.delta)
		});

		yield* Effect.tryPromise(() =>
			applyBuilderPlanAsync(builder, bundle.plan, {
				account: account,
				signer: signer ?? undefined
			})
		).pipe(
			Effect.mapError((error) =>
				new TokenModificationHandlerError({
					operation: 'modifyTokenSupplyDeltaPreview',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		const result = yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new TokenModificationHandlerError({
					operation: 'modifyTokenSupplyDeltaPreview',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		const blocksRaw = result.blocks;
		if (!Array.isArray(blocksRaw)) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyDeltaPreview',
				message: 'computeBuilderBlocks returned invalid result: missing blocks array'
			})));
		}

		const serializedBlocks = blocksRaw.map((block) => serializeBlock(block));

		return ({
			blocks: serializedBlocks,
			success: true
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TokenModificationHandlerError
				? error
				: new TokenModificationHandlerError({
					operation: 'modifyTokenSupplyDeltaPreview',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

const modifyTokenSupplyEffect = (
	params: ModifyTokenSupplyParams,
	previewResult: TokenSupplyPreviewResult,
	userConfirmed: boolean
): Effect.Effect<TokenSupplyResult, TokenModificationHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		if (!isValidTokenAddress(params.tokenAddress)) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupply',
				message: 'Invalid token address'
			})));
		}

		if (!isValidAmount(params.amount)) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupply',
				message: 'Amount must be a positive integer string'
			})));
		}

		if (params.action !== 'mint' && params.action !== 'burn') {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupply',
				message: 'Action must be mint or burn'
			})));
		}

		if (!previewResult.success) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupply',
				message: 'Token supply modification preview must succeed before execution'
			})));
		}

		if (!userConfirmed) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupply',
				message: 'User confirmation required before execution'
			})));
		}

		const { client, account, signer } = yield* getUserClientEffect();

		const builder = client.initBuilder();

		builder.updateAccounts({
			account: client.account,
			...(client.signer ? { signer: client.signer } : {})
		});

		const bundle = buildTokenSupplyBundle({
			tokenAddress: params.tokenAddress.trim(),
			action: params.action,
			amount: BigInt(params.amount)
		});

		yield* Effect.tryPromise(() =>
			applyBuilderPlanAsync(builder, bundle.plan, {
				account: account,
				signer: signer ?? undefined
			})
		).pipe(
			Effect.mapError((error) =>
				new TokenModificationHandlerError({
					operation: 'modifyTokenSupply',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new TokenModificationHandlerError({
					operation: 'modifyTokenSupply',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		const publishResultRaw = yield* Effect.tryPromise({
			try: () => client.publishBuilder(builder),
			catch: (error) => new TokenModificationHandlerError({
				operation: 'modifyTokenSupply',
				message: getErrorMessage(error),
				cause: error
			})
		});

		let blocksRaw: unknown[] = [];
		if (typeof publishResultRaw === 'object' && publishResultRaw !== null && 'blocks' in publishResultRaw) {
			const blocksValue = publishResultRaw.blocks;
			if (Array.isArray(blocksValue)) {
				blocksRaw = blocksValue;
			}
		}

		if (blocksRaw.length === 0) {
			return ({
				success: false,
				error: 'Publish returned no blocks'
			});
		}

		const lastBlockRaw = blocksRaw[blocksRaw.length - 1];
		let transactionHash: string | undefined;
		if (typeof lastBlockRaw === 'object' && lastBlockRaw !== null && 'hash' in lastBlockRaw) {
			const hashValue = lastBlockRaw.hash;
			if (typeof hashValue === 'string') {
				transactionHash = hashValue;
			}
		}

		return ({
			success: true,
			transactionHash: transactionHash,
			tokenId: params.tokenAddress
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TokenModificationHandlerError
				? error
				: new TokenModificationHandlerError({
					operation: 'modifyTokenSupply',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

const modifyTokenSupplyDeltaEffect = (
	params: ModifyTokenSupplyDeltaParams,
	previewResult: TokenSupplyPreviewResult,
	userConfirmed: boolean
): Effect.Effect<TokenSupplyResult, TokenModificationHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		if (!isValidTokenAddress(params.tokenAddress)) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyDelta',
				message: 'Invalid token address'
			})));
		}

		if (!isValidDelta(params.delta)) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyDelta',
				message: 'Delta must be a non-zero integer string'
			})));
		}

		if (!previewResult.success) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyDelta',
				message: 'Token supply modification preview must succeed before execution'
			})));
		}

		if (!userConfirmed) {
			return (yield* Effect.fail(new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyDelta',
				message: 'User confirmation required before execution'
			})));
		}

		const { client, account, signer } = yield* getUserClientEffect();

		const builder = client.initBuilder();

		builder.updateAccounts({
			account: client.account,
			...(client.signer ? { signer: client.signer } : {})
		});

		const bundle = buildTokenSupplyDeltaBundle({
			tokenAddress: params.tokenAddress.trim(),
			delta: BigInt(params.delta)
		});

		yield* Effect.tryPromise(() =>
			applyBuilderPlanAsync(builder, bundle.plan, {
				account: account,
				signer: signer ?? undefined
			})
		).pipe(
			Effect.mapError((error) =>
				new TokenModificationHandlerError({
					operation: 'modifyTokenSupplyDelta',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new TokenModificationHandlerError({
					operation: 'modifyTokenSupplyDelta',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		const publishResultRaw = yield* Effect.tryPromise({
			try: () => client.publishBuilder(builder),
			catch: (error) => new TokenModificationHandlerError({
				operation: 'modifyTokenSupplyDelta',
				message: getErrorMessage(error),
				cause: error
			})
		});

		let blocksRaw: unknown[] = [];
		if (typeof publishResultRaw === 'object' && publishResultRaw !== null && 'blocks' in publishResultRaw) {
			const blocksValue = publishResultRaw.blocks;
			if (Array.isArray(blocksValue)) {
				blocksRaw = blocksValue;
			}
		}

		if (blocksRaw.length === 0) {
			return ({
				success: false,
				error: 'Publish returned no blocks'
			});
		}

		const lastBlockRaw = blocksRaw[blocksRaw.length - 1];
		let transactionHash: string | undefined;
		if (typeof lastBlockRaw === 'object' && lastBlockRaw !== null && 'hash' in lastBlockRaw) {
			const hashValue = lastBlockRaw.hash;
			if (typeof hashValue === 'string') {
				transactionHash = hashValue;
			}
		}

		return ({
			success: true,
			transactionHash: transactionHash,
			tokenId: params.tokenAddress
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TokenModificationHandlerError
				? error
				: new TokenModificationHandlerError({
					operation: 'modifyTokenSupplyDelta',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

export const modifyTokenSupplyPreviewAsync = async (params: ModifyTokenSupplyParams): Promise<TokenSupplyPreviewResult> => {
	return (await runBackgroundEffect(
		modifyTokenSupplyPreviewEffect(params).pipe(Effect.provide(sessionControllerLayer))
	));
};

export const modifyTokenSupplyDeltaPreviewAsync = async (params: ModifyTokenSupplyDeltaParams): Promise<TokenSupplyPreviewResult> => {
	return (await runBackgroundEffect(
		modifyTokenSupplyDeltaPreviewEffect(params).pipe(Effect.provide(sessionControllerLayer))
	));
};

export const modifyTokenSupplyAsync = async (
	params: ModifyTokenSupplyParams,
	previewResult: TokenSupplyPreviewResult,
	userConfirmed: boolean
): Promise<TokenSupplyResult> => {
	return (await runBackgroundEffect(
		modifyTokenSupplyEffect(params, previewResult, userConfirmed).pipe(Effect.provide(sessionControllerLayer))
	));
};

export const modifyTokenSupplyDeltaAsync = async (
	params: ModifyTokenSupplyDeltaParams,
	previewResult: TokenSupplyPreviewResult,
	userConfirmed: boolean
): Promise<TokenSupplyResult> => {
	return (await runBackgroundEffect(
		modifyTokenSupplyDeltaEffect(params, previewResult, userConfirmed).pipe(Effect.provide(sessionControllerLayer))
	));
};

export type {
	ModifyTokenSupplyParams,
	ModifyTokenSupplyDeltaParams,
	TokenSupplyPreviewResult,
	TokenSupplyResult
};
