import { Effect, Data } from 'effect';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { UserClient } from '~/lib/platform/keetanet-client';
import type { SessionControllerService } from '../../session-controller-effect';
import { getSessionStateEffect, sessionControllerLayer } from '../../session-controller-effect';
import { runBackgroundEffect } from '../../effect-runtime';
import { userClientRegistry } from '../../user-client-registry';

export class BuilderHandlerError extends Data.TaggedError('BuilderHandlerError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

interface AccountReferenceData {
	_serialized?: boolean;
	publicKeyString?: string;
}

interface BlockData {
	bytes: number[];
	bytesHex: string;
	hash: string | null;
}

interface ComputeBlocksResult {
	blocks: BlockData[];
	success: boolean;
}

interface PublishResult {
	account: AccountReferenceData | null;
	accounts: unknown;
	blocks: { hash: string | null }[] | null;
	success: boolean;
}

const isObject = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const toAccountString = (value: unknown): string | null => {
	if (isObject(value)) {
		const pk = Reflect.get(value, 'publicKeyString');
		if (typeof pk === 'string') {
			const trimmed = pk.trim();
			if (/^[a-z2-7]+$/.test(trimmed)) {
				return (trimmed);
			}
		}
	}

	if (isObject(value)) {
		const toStringFn = Reflect.get(value, 'toString');
		if (typeof toStringFn === 'function') {
			try {
				const fromToString: unknown = toStringFn.call(value);
				if (typeof fromToString === 'string' && fromToString.trim() && fromToString !== '[object Object]') {
					return (fromToString.trim());
				}
			} catch {
				return (null);
			}
		}
	}

	return (null);
};

interface PendingAccountObject {
	account?: unknown;
	publicKeyString?: string;
}

const isPendingAccountObject = (value: unknown): value is PendingAccountObject =>
	typeof value === 'object' && value !== null;

const extractAccountFromPending = (pending: unknown): string | null => {
	if (!isPendingAccountObject(pending)) {
		return (null);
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

	return (null);
};

interface BlockObject {
	toBytes?: () => Uint8Array;
	hash?: { toString?: () => string } | string;
}

const isBlockObject = (value: unknown): value is BlockObject =>
	typeof value === 'object' && value !== null;

const serializeBlock = (block: unknown): BlockData => {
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

interface PublishResultObject {
	account?: unknown;
	accounts?: unknown;
	blocks?: unknown[];
}

const isPublishResultObject = (value: unknown): value is PublishResultObject =>
	typeof value === 'object' && value !== null;

interface BlockHashObject {
	hash?: { toString?: () => string } | string;
}

const isBlockHashObject = (value: unknown): value is BlockHashObject =>
	typeof value === 'object' && value !== null;

const serializePublishResult = (result: unknown): PublishResult => {
	if (!isPublishResultObject(result)) {
		return ({ account: null, accounts: null, blocks: null, success: false });
	}

	let accountData: AccountReferenceData | null = null;
	if (result.account) {
		const accountStr = toAccountString(result.account);
		if (accountStr) {
			accountData = { publicKeyString: accountStr, _serialized: true };
		}
	}

	let serializedBlocks: { hash: string | null }[] | null = null;
	if (Array.isArray(result.blocks)) {
		serializedBlocks = result.blocks.map((block) => {
			if (!isBlockHashObject(block)) {
				return ({ hash: null });
			}

			if (typeof block.hash === 'string') {
				return ({ hash: block.hash });
			}
			if (typeof block.hash?.toString === 'function') {
				return ({ hash: block.hash.toString() });
			}
			return ({ hash: null });
		});
	}

	return ({
		account: accountData,
		accounts: null,
		blocks: serializedBlocks,
		success: true
	});
};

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
	accountAddress: string;
}, BuilderHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new BuilderHandlerError({
				operation: 'getUserClient',
				message: 'Wallet is locked'
			})));
		}

		const context = yield* Effect.tryPromise({
			try: () => userClientRegistry.getActiveClient(),
			catch: (error) => new BuilderHandlerError({
				operation: 'getUserClient',
				message: getErrorMessage(error),
				cause: error
			})
		});

		return ({
			client: context.client,
			account: context.account,
			accountAddress: context.accountAddress
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof BuilderHandlerError
				? error
				: new BuilderHandlerError({
					operation: 'getUserClient',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

const generateIdentifierEffect = (
	algorithm: string
): Effect.Effect<AccountReferenceData, BuilderHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const { client } = yield* getUserClientEffect();

		const builder = client.initBuilder();

		const upperAlgorithm = algorithm.toUpperCase();
		let algorithmValue: typeof KeetaNet.lib.Account.AccountKeyAlgorithm.NETWORK | typeof KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN | typeof KeetaNet.lib.Account.AccountKeyAlgorithm.STORAGE;

		if (upperAlgorithm === 'STORAGE') {
			algorithmValue = KeetaNet.lib.Account.AccountKeyAlgorithm.STORAGE;
		} else if (upperAlgorithm === 'TOKEN') {
			algorithmValue = KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN;
		} else {
			algorithmValue = KeetaNet.lib.Account.AccountKeyAlgorithm.NETWORK;
		}

		const generated = builder.generateIdentifier(algorithmValue);

		const publicKeyString = extractAccountFromPending(generated);

		return ({
			publicKeyString: publicKeyString ?? undefined,
			_serialized: true
		});
	}).pipe(
		Effect.mapError((error) =>
			new BuilderHandlerError({
				operation: 'generateIdentifier',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

const computeBlocksEffect = (
	operations: { [key: string]: unknown }[]
): Effect.Effect<ComputeBlocksResult, BuilderHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const { client } = yield* getUserClientEffect();

		if (operations.length === 0) {
			return (yield* Effect.fail(new BuilderHandlerError({
				operation: 'computeBlocks',
				message: 'Cannot compute blocks: no operations provided'
			})));
		}

		const builder = client.initBuilder();

		builder.updateAccounts({
			account: client.account,
			...(client.signer ? { signer: client.signer } : {})
		});

		for (const op of operations) {
			if (!isObject(op) || typeof op.type !== 'string') {
				continue;
			}

			const opType = op.type;

			if (opType === 'generateIdentifier') {
				const algorithm = typeof op.algorithm === 'string' ? op.algorithm.toUpperCase() : '';
				const isTokenAlgorithm = algorithm === 'TOKEN' || algorithm === 'STORAGE';

				if (isTokenAlgorithm) {
					builder.generateIdentifier(
						algorithm === 'STORAGE'
							? KeetaNet.lib.Account.AccountKeyAlgorithm.STORAGE
							: KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN
					);

					if (algorithm === 'TOKEN') {
						yield* Effect.tryPromise({
							try: () => builder.computeBlocks(),
							catch: (computeError) => new BuilderHandlerError({
								operation: 'computeBlocks',
								message: getErrorMessage(computeError),
								cause: computeError
							})
						});
					}
				}
			}
		}

		const result = yield* Effect.tryPromise({
			try: () => builder.computeBlocks(),
			catch: (error) => new BuilderHandlerError({
				operation: 'computeBlocks',
				message: getErrorMessage(error),
				cause: error
			})
		});

		const blocks = result?.blocks;
		if (!Array.isArray(blocks)) {
			return (yield* Effect.fail(new BuilderHandlerError({
				operation: 'computeBlocks',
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
			new BuilderHandlerError({
				operation: 'computeBlocks',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

const publishBuilderEffect = (
	operations: { [key: string]: unknown }[]
): Effect.Effect<PublishResult, BuilderHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const { client } = yield* getUserClientEffect();

		if (operations.length === 0) {
			return (yield* Effect.fail(new BuilderHandlerError({
				operation: 'publish',
				message: 'Cannot publish: no operations provided'
			})));
		}

		const builder = client.initBuilder();

		builder.updateAccounts({
			account: client.account,
			...(client.signer ? { signer: client.signer } : {})
		});

		let hasTokenGeneration = false;

		for (const op of operations) {
			if (!isObject(op) || typeof op.type !== 'string') {
				continue;
			}

			const opType = op.type;

			if (opType === 'generateIdentifier') {
				const algorithm = typeof op.algorithm === 'string' ? op.algorithm.toUpperCase() : '';
				const isTokenAlgorithm = algorithm === 'TOKEN' || algorithm === 'STORAGE';

				if (isTokenAlgorithm) {
					hasTokenGeneration = true;

					builder.generateIdentifier(
						algorithm === 'STORAGE'
							? KeetaNet.lib.Account.AccountKeyAlgorithm.STORAGE
							: KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN
					);

					if (algorithm === 'TOKEN') {
						yield* Effect.tryPromise({
							try: () => builder.computeBlocks(),
							catch: (error) => new BuilderHandlerError({
								operation: 'publish',
								message: getErrorMessage(error),
								cause: error
							})
						});
					}
				}
			}
		}

		if (hasTokenGeneration) {
			yield* Effect.tryPromise({
				try: () => builder.computeBlocks(),
				catch: (error) => new BuilderHandlerError({
					operation: 'publish',
					message: getErrorMessage(error),
					cause: error
				})
			});
		}

		const publishResult = yield* Effect.tryPromise({
			try: () => client.publishBuilder(builder),
			catch: (error) => new BuilderHandlerError({
				operation: 'publish',
				message: getErrorMessage(error),
				cause: error
			})
		});

		return (serializePublishResult(publishResult));
	}).pipe(
		Effect.mapError((error) =>
			new BuilderHandlerError({
				operation: 'publish',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

export const generateIdentifierAsync = async (algorithm: string): Promise<AccountReferenceData> => {
	return (await runBackgroundEffect(
		generateIdentifierEffect(algorithm).pipe(Effect.provide(sessionControllerLayer))
	));
};

export const computeBlocksAsync = async (operations: { [key: string]: unknown }[]): Promise<ComputeBlocksResult> => {
	return (await runBackgroundEffect(
		computeBlocksEffect(operations).pipe(Effect.provide(sessionControllerLayer))
	));
};

export const publishBuilderAsync = async (operations: { [key: string]: unknown }[]): Promise<PublishResult> => {
	return (await runBackgroundEffect(
		publishBuilderEffect(operations).pipe(Effect.provide(sessionControllerLayer))
	));
};

export type { AccountReferenceData, BlockData, ComputeBlocksResult, PublishResult };
