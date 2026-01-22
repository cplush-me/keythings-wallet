import { Effect, Data } from 'effect';
import type { UserClient } from '@keetanetwork/keetanet-client';
import { buildSendBundle, applyBuilderPlan } from '@keetanetwork/wallet-core';
import type { SessionControllerService } from '../../session-controller-effect';
import { getSessionStateEffect, sessionControllerLayer } from '../../session-controller-effect';
import { runBackgroundEffect } from '../../effect-runtime';
import { userClientRegistry } from '../../user-client-registry';

export class TransactionPreviewHandlerError extends Data.TaggedError('TransactionPreviewHandlerError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

interface TransactionPreviewResult {
	blocks: {
		bytes: number[];
		bytesHex: string;
		hash: string | null;
	}[];
	success: boolean;
	estimatedFees?: string;
	simulatedStateChanges?: {
		type: string;
		from?: string;
		to?: string;
		amount?: string;
		token?: string;
	}[];
}

interface TransactionPreviewParams {
	recipient: string;
	amount: string;
	token: string;
	feeToken?: string;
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
}, TransactionPreviewHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new TransactionPreviewHandlerError({
				operation: 'getUserClient',
				message: 'Wallet is locked'
			})));
		}

		const context = yield* Effect.tryPromise({
			try: () => userClientRegistry.getActiveClient(),
			catch: (error) => new TransactionPreviewHandlerError({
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
			error instanceof TransactionPreviewHandlerError
				? error
				: new TransactionPreviewHandlerError({
					operation: 'getUserClient',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

const validateAddress = (address: string): Effect.Effect<void, TransactionPreviewHandlerError> =>
	Effect.gen(function* () {
		if (!address || typeof address !== 'string' || address.trim().length === 0) {
			return (yield* Effect.fail(new TransactionPreviewHandlerError({
				operation: 'validateAddress',
				message: 'Address is required'
			})));
		}

		const trimmed = address.trim();
		if (!/^[a-z2-7]+$/.test(trimmed)) {
			return (yield* Effect.fail(new TransactionPreviewHandlerError({
				operation: 'validateAddress',
				message: 'Invalid address format'
			})));
		}
	});

const validateAmount = (amount: string): Effect.Effect<void, TransactionPreviewHandlerError> =>
	Effect.gen(function* () {
		if (!amount || typeof amount !== 'string' || amount.trim().length === 0) {
			return (yield* Effect.fail(new TransactionPreviewHandlerError({
				operation: 'validateAmount',
				message: 'Amount is required'
			})));
		}

		try {
			const amountBigInt = BigInt(amount);
			if (amountBigInt <= 0n) {
				return (yield* Effect.fail(new TransactionPreviewHandlerError({
					operation: 'validateAmount',
					message: 'Amount must be greater than zero'
				})));
			}
		} catch {
			return (yield* Effect.fail(new TransactionPreviewHandlerError({
				operation: 'validateAmount',
				message: 'Invalid amount format'
			})));
		}
	});

const validateTokenAddress = (token: string): Effect.Effect<void, TransactionPreviewHandlerError> =>
	Effect.gen(function* () {
		if (!token || typeof token !== 'string' || token.trim().length === 0) {
			return (yield* Effect.fail(new TransactionPreviewHandlerError({
				operation: 'validateTokenAddress',
				message: 'Token address is required'
			})));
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

const previewTransactionEffect = (
	params: TransactionPreviewParams
): Effect.Effect<TransactionPreviewResult, TransactionPreviewHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		yield* validateAddress(params.recipient);
		yield* validateAmount(params.amount);
		yield* validateTokenAddress(params.token);

		const { client, accountAddress, account, signer } = yield* getUserClientEffect();

		const builder = client.initBuilder();

		builder.updateAccounts({
			account: client.account,
			...(client.signer ? { signer: client.signer } : {})
		});

		const bundle = buildSendBundle({
			toAddress: params.recipient.trim(),
			tokenAddress: params.token.trim(),
			amount: BigInt(params.amount)
		});

		applyBuilderPlan(builder, bundle.plan, {
			account: account,
			signer: signer ?? undefined
		});

		const result = yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new TransactionPreviewHandlerError({
					operation: 'previewTransaction',
					message: getErrorMessage(error),
					cause: error
				})
			)
		);

		const blocks = result?.blocks;
		if (!Array.isArray(blocks)) {
			return (yield* Effect.fail(new TransactionPreviewHandlerError({
				operation: 'previewTransaction',
				message: 'computeBuilderBlocks returned invalid result: missing blocks array'
			})));
		}

		const serializedBlocks = blocks.map((block) => serializeBlock(block));

		const simulatedStateChanges = [
			{
				type: 'token_transfer',
				from: accountAddress,
				to: params.recipient.trim(),
				amount: params.amount,
				token: params.token.trim()
			}
		];

		return ({
			blocks: serializedBlocks,
			success: true,
			simulatedStateChanges
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TransactionPreviewHandlerError
				? error
				: new TransactionPreviewHandlerError({
					operation: 'previewTransaction',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

export const previewTransactionAsync = async (params: TransactionPreviewParams): Promise<TransactionPreviewResult> => {
	return (await runBackgroundEffect(
		previewTransactionEffect(params).pipe(Effect.provide(sessionControllerLayer))
	));
};

export type { TransactionPreviewParams, TransactionPreviewResult };
