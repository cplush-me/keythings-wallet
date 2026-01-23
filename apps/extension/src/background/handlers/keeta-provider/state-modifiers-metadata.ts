/* eslint-disable @typescript-eslint/array-type, @typescript-eslint/consistent-indexed-object-style, @typescript-eslint/no-base-to-string */
import { Effect, Data, Schema, Either } from 'effect'
import type { BuilderPlan } from '@keetanetwork/wallet-core'
import { applyBuilderPlanAsync } from '@keetanetwork/wallet-core'
import type { SessionControllerService } from '~/background/session-controller-effect'
import { getSessionStateEffect, sessionControllerLayer } from '~/background/session-controller-effect'
import { runBackgroundEffect } from '~/background/effect-runtime'
import { userClientRegistry, type UserClientContext } from '~/background/user-client-registry'
import { KeetaNet } from '~/lib/platform/keetanet-client'
import { normalizeAccountPublicKey } from '~/lib/public-key-utils'
import { KeetaAddressSchema } from '~/lib/input-validation'

export class MetadataHandlerError extends Data.TaggedError('MetadataHandlerError')<{
	operation: string
	message: string
	cause?: unknown
}> {}

const SetInfoParamsSchema = Schema.Struct({
	account: KeetaAddressSchema,
	info: Schema.Record({ key: Schema.String, value: Schema.Unknown })
})

type SetInfoParams = Schema.Schema.Type<typeof SetInfoParamsSchema>

type SetInfoPreviewResult = {
	blocks: Array<{
		bytes: Array<number>
		bytesHex: string
		hash: string | null
	}>
	success: boolean
	estimatedFees?: string
}

type SetInfoResult = {
	success: boolean
	transactionHash?: string
	error?: string
}

type SetInfoPayload = {
	name: string
	description: string
	metadata: string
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null

const normalizeInfoPayload = (info: Record<string, unknown>): SetInfoPayload => {
	const name = typeof info.name === 'string' ? info.name : ''
	const description = typeof info.description === 'string' ? info.description : ''
	const metadata = typeof info.metadata === 'string' ? info.metadata : ''

	return ({
		name,
		description,
		metadata
	})
}

const validateSetInfoParams = (params: unknown): Effect.Effect<SetInfoParams, MetadataHandlerError> =>
	Effect.gen(function* () {
		const decoded = Schema.decodeUnknownEither(SetInfoParamsSchema)(params)
		if (Either.isLeft(decoded)) {
			return (yield* Effect.fail(new MetadataHandlerError({
				operation: 'validateSetInfoParams',
				message: 'Invalid setInfo parameters'
			})))
		}

		if (Array.isArray(decoded.right.info)) {
			return (yield* Effect.fail(new MetadataHandlerError({
				operation: 'validateSetInfoParams',
				message: 'Invalid setInfo info payload'
			})))
		}

		const normalizedAccount = normalizeAccountPublicKey(decoded.right.account)
		if (!normalizedAccount) {
			return (yield* Effect.fail(new MetadataHandlerError({
				operation: 'validateSetInfoParams',
				message: 'Invalid account address'
			})))
		}

		return ({
			account: normalizedAccount,
			info: decoded.right.info
		})
	})

const getUserClientEffect = (): Effect.Effect<{
	client: UserClientContext['client']
	account: UserClientContext['account']
	signer?: UserClientContext['client']['signer']
	accountAddress: string
}, MetadataHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect()

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new MetadataHandlerError({
				operation: 'getUserClient',
				message: 'Wallet is locked'
			})))
		}

		const context = yield* Effect.tryPromise({
			try: () => userClientRegistry.getActiveClient(),
			catch: (error) => new MetadataHandlerError({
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
			error instanceof MetadataHandlerError
				? error
				: new MetadataHandlerError({
					operation: 'getUserClient',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

const buildSetInfoPlan = (info: SetInfoPayload): BuilderPlan => ({
	v: 1,
	ops: [
		{
			op: 'updateAccounts',
			accountRef: 'account',
			signerRef: 'signer'
		},
		{
			op: 'setInfo',
			accountRef: 'target',
			signerRef: 'signer',
			info: {
				name: info.name,
				description: info.description,
				metadata: info.metadata
			}
		}
	]
})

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

const setInfoPreviewEffect = (
	params: SetInfoParams
): Effect.Effect<SetInfoPreviewResult, MetadataHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const validated = yield* validateSetInfoParams(params)
		const info = normalizeInfoPayload(validated.info)

		const { client, account, signer } = yield* getUserClientEffect()

		const targetAccount = yield* Effect.try({
			try: () => KeetaNet.lib.Account.fromPublicKeyString(validated.account),
			catch: (error) => new MetadataHandlerError({
				operation: 'setInfoPreview',
				message: 'Invalid account address',
				cause: error
			})
		})

		const builder = client.initBuilder()
		const plan = buildSetInfoPlan(info)

		yield* Effect.tryPromise(() =>
			applyBuilderPlanAsync(builder, plan, {
				account: account,
				signer: signer ?? undefined,
				target: targetAccount
			})
		).pipe(
			Effect.mapError((error) =>
				new MetadataHandlerError({
					operation: 'setInfoPreview',
					message: getErrorMessage(error),
					cause: error
				})
			)
		)

		const result = yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new MetadataHandlerError({
					operation: 'setInfoPreview',
					message: getErrorMessage(error),
					cause: error
				})
			)
		)

		const blocksRaw = result.blocks
		if (!Array.isArray(blocksRaw)) {
			return (yield* Effect.fail(new MetadataHandlerError({
				operation: 'setInfoPreview',
				message: 'computeBuilderBlocks returned invalid result: missing blocks array'
			})))
		}

		const serializedBlocks = blocksRaw.map((block) => serializeBlock(block))

		return ({
			blocks: serializedBlocks,
			success: true
		})
	}).pipe(
		Effect.mapError((error) =>
			error instanceof MetadataHandlerError
				? error
				: new MetadataHandlerError({
					operation: 'setInfoPreview',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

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

const setInfoEffect = (
	params: SetInfoParams,
	previewResult: SetInfoPreviewResult,
	userConfirmed: boolean
): Effect.Effect<SetInfoResult, MetadataHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const validated = yield* validateSetInfoParams(params)
		const info = normalizeInfoPayload(validated.info)

		if (!previewResult.success) {
			return (yield* Effect.fail(new MetadataHandlerError({
				operation: 'setInfo',
				message: 'Metadata preview must succeed before execution'
			})))
		}

		if (!userConfirmed) {
			return (yield* Effect.fail(new MetadataHandlerError({
				operation: 'setInfo',
				message: 'User confirmation required before execution'
			})))
		}

		const { client, account, signer } = yield* getUserClientEffect()

		const targetAccount = yield* Effect.try({
			try: () => KeetaNet.lib.Account.fromPublicKeyString(validated.account),
			catch: (error) => new MetadataHandlerError({
				operation: 'setInfo',
				message: 'Invalid account address',
				cause: error
			})
		})

		const builder = client.initBuilder()
		const plan = buildSetInfoPlan(info)

		yield* Effect.tryPromise(() =>
			applyBuilderPlanAsync(builder, plan, {
				account: account,
				signer: signer ?? undefined,
				target: targetAccount
			})
		).pipe(
			Effect.mapError((error) =>
				new MetadataHandlerError({
					operation: 'setInfo',
					message: getErrorMessage(error),
					cause: error
				})
			)
		)

		yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new MetadataHandlerError({
					operation: 'setInfo',
					message: getErrorMessage(error),
					cause: error
				})
			)
		)

		const publishResult = yield* Effect.tryPromise({
			try: () => client.publishBuilder(builder),
			catch: (error) => new MetadataHandlerError({
				operation: 'setInfo',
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

		return ({
			success: true,
			transactionHash: transactionHash
		})
	}).pipe(
		Effect.mapError((error) =>
			error instanceof MetadataHandlerError
				? error
				: new MetadataHandlerError({
					operation: 'setInfo',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

export const previewSetInfoAsync = async (params: SetInfoParams): Promise<SetInfoPreviewResult> => {
	return (await runBackgroundEffect(
		setInfoPreviewEffect(params).pipe(Effect.provide(sessionControllerLayer))
	))
}

export const setInfoAsync = async (
	params: SetInfoParams,
	previewResult: SetInfoPreviewResult,
	userConfirmed: boolean
): Promise<SetInfoResult> => {
	return (await runBackgroundEffect(
		setInfoEffect(params, previewResult, userConfirmed).pipe(Effect.provide(sessionControllerLayer))
	))
}

export type {
	SetInfoParams,
	SetInfoPreviewResult,
	SetInfoResult
}
