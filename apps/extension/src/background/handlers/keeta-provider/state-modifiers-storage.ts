/* eslint-disable @typescript-eslint/array-type, @typescript-eslint/consistent-indexed-object-style, @typescript-eslint/no-base-to-string */
import { Effect, Data, Schema, Either } from 'effect'
import { applyBuilderPlanAsync, buildStorageCreateBundle } from '@keetanetwork/wallet-core'
import type { SessionControllerService } from '~/background/session-controller-effect'
import { getSessionStateEffect, sessionControllerLayer } from '~/background/session-controller-effect'
import { runBackgroundEffect } from '~/background/effect-runtime'
import { userClientRegistry, type UserClientContext } from '~/background/user-client-registry'
import { normalizeAccountPublicKey } from '~/lib/public-key-utils'

export class StorageHandlerError extends Data.TaggedError('StorageHandlerError')<{
	operation: string
	message: string
	cause?: unknown
}> {}

const CreateStorageParamsSchema = Schema.Struct({
	name: Schema.String,
	description: Schema.String,
	metadata: Schema.String,
	permissions: Schema.Array(Schema.String)
})

type CreateStorageParams = Schema.Schema.Type<typeof CreateStorageParamsSchema>

type CreateStoragePreviewResult = {
	blocks: Array<{
		bytes: Array<number>
		bytesHex: string
		hash: string | null
	}>
	success: boolean
	targetAddress?: string
	estimatedFees?: string
}

type CreateStorageResult = {
	success: boolean
	transactionHash?: string
	targetAddress?: string
	error?: string
}

const getErrorMessage = (error: unknown): string => {
	if (error instanceof Error) {
		return (error.message)
	}
	if (typeof error === 'string') {
		return (error)
	}
	return ('Unknown error')
}

const validateCreateStorageParams = (params: unknown): Effect.Effect<CreateStorageParams, StorageHandlerError> =>
	Effect.gen(function* () {
		const decoded = Schema.decodeUnknownEither(CreateStorageParamsSchema)(params)
		if (Either.isLeft(decoded)) {
			return (yield* Effect.fail(new StorageHandlerError({
				operation: 'validateCreateStorageParams',
				message: 'Invalid createStorage parameters'
			})))
		}

		const validatedParams = decoded.right

		if (!validatedParams.name || typeof validatedParams.name !== 'string' || validatedParams.name.trim().length === 0) {
			return (yield* Effect.fail(new StorageHandlerError({
				operation: 'validateCreateStorageParams',
				message: 'Storage name is required'
			})))
		}

		if (validatedParams.description && typeof validatedParams.description !== 'string') {
			return (yield* Effect.fail(new StorageHandlerError({
				operation: 'validateCreateStorageParams',
				message: 'Description must be a string'
			})))
		}

		if (validatedParams.metadata && typeof validatedParams.metadata !== 'string') {
			return (yield* Effect.fail(new StorageHandlerError({
				operation: 'validateCreateStorageParams',
				message: 'Metadata must be a string'
			})))
		}

		if (!Array.isArray(validatedParams.permissions)) {
			return (yield* Effect.fail(new StorageHandlerError({
				operation: 'validateCreateStorageParams',
				message: 'Permissions must be an array'
			})))
		}

		const hasInvalidPermission = validatedParams.permissions.some((p) => typeof p !== 'string')
		if (hasInvalidPermission) {
			return (yield* Effect.fail(new StorageHandlerError({
				operation: 'validateCreateStorageParams',
				message: 'All permissions must be strings'
			})))
		}

		return (validatedParams)
	})

const getUserClientEffect = (): Effect.Effect<{
	client: UserClientContext['client']
	account: UserClientContext['account']
	signer?: UserClientContext['client']['signer']
	accountAddress: string
}, StorageHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect()

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new StorageHandlerError({
				operation: 'getUserClient',
				message: 'Wallet is locked'
			})))
		}

		const context = yield* Effect.tryPromise({
			try: () => userClientRegistry.getActiveClient(),
			catch: (error) => new StorageHandlerError({
				operation: 'getUserClient',
				message: getErrorMessage(error),
				cause: error
			})
		})

		return ({
			client: context.client,
			account: context.account,
			signer: context.client.signer,
			accountAddress: context.accountAddress
		})
	}).pipe(
		Effect.mapError((error) =>
			error instanceof StorageHandlerError
				? error
				: new StorageHandlerError({
					operation: 'getUserClient',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

interface BlockObject {
	toBytes?: () => Uint8Array
	hash?: { toString?: () => string } | string
}

const isBlockObject = (value: unknown): value is BlockObject =>
	typeof value === 'object' && value !== null

const serializeBlock = (block: unknown): {
	bytes: Array<number>
	bytesHex: string
	hash: string | null
} => {
	if (!isBlockObject(block)) {
		return ({ bytes: [], bytesHex: '', hash: null })
	}

	try {
		const bytes = block.toBytes?.() ?? new Uint8Array([])
		const byteArray = Array.from(new Uint8Array(bytes))

		let hashValue: string | null = null
		if (block.hash) {
			if (typeof block.hash === 'string') {
				hashValue = block.hash
			} else if (typeof block.hash?.toString === 'function') {
				hashValue = block.hash.toString()
			}
		}

		return ({
			bytes: byteArray,
			bytesHex: byteArray.map((byte) => byte.toString(16).padStart(2, '0')).join(''),
			hash: hashValue
		})
	} catch {
		return ({ bytes: [], bytesHex: '', hash: null })
	}
}

const createStoragePreviewEffect = (
	params: CreateStorageParams
): Effect.Effect<CreateStoragePreviewResult, StorageHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const validated = yield* validateCreateStorageParams(params)
		const { client, account, signer } = yield* getUserClientEffect()

		const builder = client.initBuilder()
		const bundle = buildStorageCreateBundle(validated)

		const planState = yield* Effect.tryPromise(() =>
			applyBuilderPlanAsync(builder, bundle.plan, {
				account: account,
				signer: signer ?? undefined
			})
		).pipe(
			Effect.mapError((error) =>
				new StorageHandlerError({
					operation: 'createStoragePreview',
					message: getErrorMessage(error),
					cause: error
				})
			)
		)

		const result = yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new StorageHandlerError({
					operation: 'createStoragePreview',
					message: getErrorMessage(error),
					cause: error
				})
			)
		)

		const blocksRaw = result.blocks
		if (!Array.isArray(blocksRaw)) {
			return (yield* Effect.fail(new StorageHandlerError({
				operation: 'createStoragePreview',
				message: 'computeBuilderBlocks returned invalid result: missing blocks array'
			})))
		}

		const serializedBlocks = blocksRaw.map((block) => serializeBlock(block))
		const targetAddress = normalizeAccountPublicKey(planState.target) ?? undefined

		const isWithFee = (v: unknown): v is { transaction: { fee: bigint | string }} =>
			typeof v === 'object' && v !== null && 'transaction' in v

		const estimatedFees = isWithFee(builder) && builder.transaction?.fee
			? builder.transaction.fee.toString()
			: undefined

		return ({
			blocks: serializedBlocks,
			success: true,
			targetAddress,
			estimatedFees
		})
	}).pipe(
		Effect.mapError((error) =>
			error instanceof StorageHandlerError
				? error
				: new StorageHandlerError({
					operation: 'createStoragePreview',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null

const extractBlocksFromPublish = (result: unknown): Array<unknown> => {
	if (!isRecord(result)) {
		return ([])
	}

	const blocks = result.blocks
	if (!Array.isArray(blocks)) {
		return ([])
	}

	return (blocks)
}

const extractHashFromBlock = (block: unknown): string | undefined => {
	if (!isRecord(block)) {
		return (undefined)
	}

	const hashValue = block.hash
	if (typeof hashValue === 'string') {
		return (hashValue)
	}

	if (isRecord(hashValue)) {
		if (typeof hashValue.toString === 'function') {
			const hashStr = hashValue.toString()
			if (typeof hashStr === 'string' && hashStr !== '[object Object]') {
				return (hashStr)
			}
		}
	}

	return (undefined)
}

const createStorageEffect = (
	params: CreateStorageParams,
	previewResult: CreateStoragePreviewResult,
	userConfirmed: boolean
): Effect.Effect<CreateStorageResult, StorageHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const validated = yield* validateCreateStorageParams(params)

		if (!previewResult.success) {
			return (yield* Effect.fail(new StorageHandlerError({
				operation: 'createStorage',
				message: 'Storage creation preview must succeed before execution'
			})))
		}

		if (!userConfirmed) {
			return (yield* Effect.fail(new StorageHandlerError({
				operation: 'createStorage',
				message: 'User confirmation required before execution'
			})))
		}

		const { client, account, signer } = yield* getUserClientEffect()

		const builder = client.initBuilder()
		const bundle = buildStorageCreateBundle(validated)

		const planState = yield* Effect.tryPromise(() =>
			applyBuilderPlanAsync(builder, bundle.plan, {
				account: account,
				signer: signer ?? undefined
			})
		).pipe(
			Effect.mapError((error) =>
				new StorageHandlerError({
					operation: 'createStorage',
					message: getErrorMessage(error),
					cause: error
				})
			)
		)

		yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new StorageHandlerError({
					operation: 'createStorage',
					message: getErrorMessage(error),
					cause: error
				})
			)
		)

		const publishResult = yield* Effect.tryPromise({
			try: () => client.publishBuilder(builder),
			catch: (error) => new StorageHandlerError({
				operation: 'createStorage',
				message: getErrorMessage(error),
				cause: error
			})
		})

		const blocks = extractBlocksFromPublish(publishResult)
		if (blocks.length === 0) {
			return ({
				success: false,
				error: 'Publish returned no blocks'
			})
		}

		const lastBlock = blocks[blocks.length - 1]
		const transactionHash = extractHashFromBlock(lastBlock)
		const targetAddress = normalizeAccountPublicKey(planState.target) ?? undefined

		return ({
			success: true,
			transactionHash: transactionHash,
			targetAddress
		})
	}).pipe(
		Effect.mapError((error) =>
			error instanceof StorageHandlerError
				? error
				: new StorageHandlerError({
					operation: 'createStorage',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

export const previewCreateStorageAsync = async (params: CreateStorageParams): Promise<CreateStoragePreviewResult> => {
	return (await runBackgroundEffect(
		createStoragePreviewEffect(params).pipe(Effect.provide(sessionControllerLayer))
	))
}

export const createStorageAsync = async (
	params: CreateStorageParams,
	previewResult: CreateStoragePreviewResult,
	userConfirmed: boolean
): Promise<CreateStorageResult> => {
	return (await runBackgroundEffect(
		createStorageEffect(params, previewResult, userConfirmed).pipe(Effect.provide(sessionControllerLayer))
	))
}

export type {
	CreateStorageParams,
	CreateStoragePreviewResult,
	CreateStorageResult
}
