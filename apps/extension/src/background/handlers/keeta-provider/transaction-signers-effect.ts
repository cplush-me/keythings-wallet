import { Effect, Data, Schema, Either } from 'effect'
import { applyBuilderPlanAsync, buildSendBundle } from '@keetanetwork/wallet-core'
import type { SessionControllerService } from '~/background/session-controller-effect'
import { getSessionStateEffect, sessionControllerLayer } from '~/background/session-controller-effect'
import { runBackgroundEffect } from '~/background/effect-runtime'
import { userClientRegistry } from '~/background/user-client-registry'
import { KeetaNet } from '~/lib/platform/keetanet-client'
import { normalizeAccountPublicKey } from '~/lib/public-key-utils'
import {
	KeetaAddressSchema,
	MAX_MESSAGE_LENGTH,
	parseAndValidateAmount,
	validateSignMessage,
	validateTransactionData
} from '~/lib/input-validation'
import { isSerializedError } from '~/lib/wallet-provider'

export class MessageSigningHandlerError extends Data.TaggedError('MessageSigningHandlerError')<{
	operation: string
	message: string
	cause?: unknown
}> {}

export class TransactionSigningHandlerError extends Data.TaggedError('TransactionSigningHandlerError')<{
	operation: string
	message: string
	cause?: unknown
}> {}

const DOMAIN_BINDING_PREFIX = 'KeyThings Signed Message:'

const MessageParamsSchema = Schema.Struct({
	message: Schema.String.pipe(
		Schema.filter((value) => value.length > 0, { message: () => 'Message cannot be empty' }),
		Schema.filter((value) => value.length <= MAX_MESSAGE_LENGTH, { message: () => 'Message exceeds size limits' })
	),
	origin: Schema.String.pipe(Schema.filter((value) => value.length > 0, { message: () => 'Origin is required' }))
})

type MessageParams = Schema.Schema.Type<typeof MessageParamsSchema>

const TransactionParamsSchema = Schema.Struct({
	to: KeetaAddressSchema,
	amount: Schema.String.pipe(
		Schema.filter((value) => value.trim().length > 0, { message: () => 'Amount is required' })
	),
	token: Schema.optional(KeetaAddressSchema),
	data: Schema.optional(Schema.String),
	from: Schema.optional(KeetaAddressSchema),
	userConfirmed: Schema.Boolean
})

type TransactionParams = Schema.Schema.Type<typeof TransactionParamsSchema>

const getErrorMessage = (error: unknown): string => {
	if (isSerializedError(error)) {
		return (error.message)
	}
	if (error instanceof Error) {
		return (error.message)
	}
	if (typeof error === 'string') {
		return (error)
	}
	return ('Unknown error')
}

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value)

const isAccountInstance = (value: unknown): value is InstanceType<typeof KeetaNet.lib.Account> =>
	typeof value === 'object' && value !== null && Boolean(KeetaNet.lib.Account.isInstance?.(value))

const validateMessageParams = (params: unknown): Effect.Effect<MessageParams, MessageSigningHandlerError> =>
	Effect.gen(function* () {
		const decoded = Schema.decodeUnknownEither(MessageParamsSchema)(params)
		if (Either.isLeft(decoded)) {
			return (yield* Effect.fail(new MessageSigningHandlerError({
				operation: 'validateMessageParams',
				message: 'Invalid message signing parameters'
			})))
		}

		return (decoded.right)
	})

const validateTransactionParams = (
	params: unknown
): Effect.Effect<TransactionParams, TransactionSigningHandlerError> =>
	Effect.gen(function* () {
		const decoded = Schema.decodeUnknownEither(TransactionParamsSchema)(params)
		if (Either.isLeft(decoded)) {
			return (yield* Effect.fail(new TransactionSigningHandlerError({
				operation: 'validateTransactionParams',
				message: 'Invalid transaction signing parameters'
			})))
		}

		const data = decoded.right.data
		if (typeof data === 'string') {
			yield* Effect.try({
				try: () => validateTransactionData(data),
				catch: (error) => new TransactionSigningHandlerError({
					operation: 'validateData',
					message: getErrorMessage(error),
					cause: error
				})
			})
		}

		return (decoded.right)
	})

const decodeHexMessage = (hex: string): Effect.Effect<Uint8Array, MessageSigningHandlerError> =>
	Effect.gen(function* () {
		const trimmed = hex.startsWith('0x') || hex.startsWith('0X')
			? hex.slice(2)
			: hex

		if (trimmed.length % 2 !== 0) {
			return (yield* Effect.fail(new MessageSigningHandlerError({
				operation: 'decodeMessage',
				message: 'Message hex payload must have an even length'
			})))
		}

		const bytes = new Uint8Array(trimmed.length / 2)
		for (let index = 0; index < trimmed.length; index += 2) {
			const slice = trimmed.slice(index, index + 2)
			const parsed = Number.parseInt(slice, 16)
			if (Number.isNaN(parsed)) {
				return (yield* Effect.fail(new MessageSigningHandlerError({
					operation: 'decodeMessage',
					message: 'Message contains invalid hex characters'
				})))
			}
			bytes[index / 2] = parsed
		}

		return (bytes)
	})

const decodeMessageInput = (message: string): Effect.Effect<Uint8Array, MessageSigningHandlerError> =>
	Effect.gen(function* () {
		if (message.startsWith('0x') || message.startsWith('0X')) {
			return (yield* decodeHexMessage(message))
		}

		return (new TextEncoder().encode(message))
	})

const createDomainBoundMessage = (
	origin: string,
	message: string
): Effect.Effect<Uint8Array, MessageSigningHandlerError> =>
	Effect.gen(function* () {
		const prefix = `${DOMAIN_BINDING_PREFIX}\n${origin}\n`
		const prefixBytes = new TextEncoder().encode(prefix)
		const messageBytes = yield* decodeMessageInput(message)
		const combined = new Uint8Array(prefixBytes.length + messageBytes.length)
		combined.set(prefixBytes)
		combined.set(messageBytes, prefixBytes.length)
		return (combined)
	})

const toHexString = (input: ArrayBuffer | Uint8Array): string => {
	const view = input instanceof Uint8Array ? input : new Uint8Array(input)
	return (Array.from(view)
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join(''))
}

const extractHexString = (value: unknown): string | null => {
	if (!value) {
		return (null)
	}

	if (typeof value === 'string') {
		const trimmed = value.trim()
		return (trimmed.length > 0 ? trimmed : null)
	}

	if (value instanceof ArrayBuffer || value instanceof Uint8Array) {
		return (toHexString(value))
	}

	if (isRecord(value)) {
		const maybeToString: unknown = Reflect.get(value, 'toString')
		if (typeof maybeToString === 'function') {
			try {
				const hex: unknown = maybeToString.call(value, 'hex')
				if (typeof hex === 'string' && hex.trim().length > 0) {
					return (hex.trim())
				}
			} catch {
				try {
					const fallback: unknown = maybeToString.call(value)
					if (typeof fallback === 'string' && fallback.trim().length > 0) {
						return (fallback.trim())
					}
				} catch {
					// ignore
				}
			}
		}

		const maybeGet: unknown = Reflect.get(value, 'get')
		if (typeof maybeGet === 'function') {
			try {
				const buffer: unknown = maybeGet.call(value)
				if (buffer instanceof ArrayBuffer || buffer instanceof Uint8Array) {
					return (toHexString(buffer))
				}
			} catch {
				// ignore
			}
		}
	}

	return (null)
}

const getUserAccountEffect = (): Effect.Effect<{
	account: Awaited<ReturnType<typeof userClientRegistry.getActiveClient>>['account']
}, MessageSigningHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect()

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new MessageSigningHandlerError({
				operation: 'getUserAccount',
				message: 'Wallet is locked'
			})))
		}

		const context = yield* Effect.tryPromise({
			try: () => userClientRegistry.getActiveClient(),
			catch: (error) => new MessageSigningHandlerError({
				operation: 'getUserAccount',
				message: getErrorMessage(error),
				cause: error
			})
		})

		return ({
			account: context.account
		})
	}).pipe(
		Effect.mapError((error) =>
			error instanceof MessageSigningHandlerError
				? error
				: new MessageSigningHandlerError({
					operation: 'getUserAccount',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

const getUserClientEffect = (): Effect.Effect<{
	client: Awaited<ReturnType<typeof userClientRegistry.getActiveClient>>['client']
	account: Awaited<ReturnType<typeof userClientRegistry.getActiveClient>>['account']
	accountAddress: string
}, TransactionSigningHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect()

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new TransactionSigningHandlerError({
				operation: 'getUserClient',
				message: 'Wallet is locked'
			})))
		}

		const context = yield* Effect.tryPromise({
			try: () => userClientRegistry.getActiveClient(),
			catch: (error) => new TransactionSigningHandlerError({
				operation: 'getUserClient',
				message: getErrorMessage(error),
				cause: error
			})
		})

		return ({
			client: context.client,
			account: context.account,
			accountAddress: context.accountAddress
		})
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TransactionSigningHandlerError
				? error
				: new TransactionSigningHandlerError({
					operation: 'getUserClient',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

const signMessageEffect = (
	params: unknown
): Effect.Effect<string, MessageSigningHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const validated = yield* validateMessageParams(params)

		yield* Effect.try({
			try: () => validateSignMessage(validated.message, false),
			catch: (error) => new MessageSigningHandlerError({
				operation: 'validateMessage',
				message: getErrorMessage(error),
				cause: error
			})
		})

		const { account } = yield* getUserAccountEffect()

		const hasPrivateKey = isRecord(account) && Reflect.get(account, 'hasPrivateKey')
		if (!hasPrivateKey) {
			return (yield* Effect.fail(new MessageSigningHandlerError({
				operation: 'validateSigner',
				message: 'Active account cannot sign messages'
			})))
		}

		const signFnRaw = isRecord(account) ? Reflect.get(account, 'sign') : undefined
		const signFn = typeof signFnRaw === 'function' ? signFnRaw : undefined
		if (typeof signFn !== 'function') {
			return (yield* Effect.fail(new MessageSigningHandlerError({
				operation: 'signMessage',
				message: 'Signer does not support signing'
			})))
		}

		const messageBytes = yield* createDomainBoundMessage(validated.origin, validated.message)
		const buffer = new ArrayBuffer(messageBytes.byteLength)
		new Uint8Array(buffer).set(messageBytes)

		const signatureValue = yield* Effect.tryPromise({
			try: () => signFn.call(account, buffer),
			catch: (error) => new MessageSigningHandlerError({
				operation: 'signMessage',
				message: getErrorMessage(error),
				cause: error
			})
		})

		const signatureHex = extractHexString(signatureValue)
		if (!signatureHex || typeof signatureHex !== 'string') {
			return (yield* Effect.fail(new MessageSigningHandlerError({
				operation: 'signMessage',
				message: 'Unable to generate signature'
			})))
		}

		return (signatureHex satisfies string)
	}).pipe(
		Effect.mapError((error) =>
			error instanceof MessageSigningHandlerError
				? error
				: new MessageSigningHandlerError({
					operation: 'signMessage',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

export const signMessageAsync = async (params: unknown): Promise<string> => {
	return (await runBackgroundEffect(
		signMessageEffect(params).pipe(Effect.provide(sessionControllerLayer))
	))
}

const resolveTokenAddress = (
	token: string | undefined,
	baseToken: unknown
): Effect.Effect<string, TransactionSigningHandlerError> =>
	Effect.gen(function* () {
		const trimmedToken = typeof token === 'string' ? token.trim() : ''
		if (trimmedToken) {
			return (trimmedToken)
		}

		if (typeof baseToken === 'string') {
			const trimmed = baseToken.trim()
			if (trimmed) {
				return (trimmed)
			}
		}

		if (isAccountInstance(baseToken)) {
			const resolved = KeetaNet.lib.Account.toPublicKeyString(baseToken)
			if (typeof resolved === 'string' && resolved.trim().length > 0) {
				return (resolved)
			}
		}

		if (isRecord(baseToken)) {
			const toStringFn: unknown = Reflect.get(baseToken, 'toString')
			if (typeof toStringFn === 'function') {
				try {
					const resolved: unknown = toStringFn.call(baseToken)
					if (typeof resolved === 'string' && resolved.trim().length > 0 && resolved !== '[object Object]') {
						return (resolved.trim())
					}
				} catch {
					// ignore
				}
			}
		}

		return (yield* Effect.fail(new TransactionSigningHandlerError({
			operation: 'resolveToken',
			message: 'Unable to determine token for transfer'
		})))
	})

const extractPublishIdentifier = (result: unknown): string => {
	if (isRecord(result)) {
		const voteStaple: unknown = Reflect.get(result, 'voteStaple')
		if (isRecord(voteStaple)) {
			const hash: unknown = Reflect.get(voteStaple, 'blocksHash')
			if (isRecord(hash)) {
				const toStringFn: unknown = Reflect.get(hash, 'toString')
				if (typeof toStringFn === 'function') {
					try {
						const hashStr: unknown = toStringFn.call(hash)
						if (typeof hashStr === 'string') {
							return (hashStr)
						}
					} catch {
						// ignore
					}
				}
			}
		}
	}

	if (isRecord(result)) {
		const blocks: unknown = Reflect.get(result, 'blocks')
		if (Array.isArray(blocks)) {
			const first: unknown = blocks[0]
			if (isRecord(first)) {
				const hash: unknown = Reflect.get(first, 'hash')
				if (isRecord(hash)) {
					const toStringFn: unknown = Reflect.get(hash, 'toString')
					if (typeof toStringFn === 'function') {
						try {
							const hashStr: unknown = toStringFn.call(hash)
							if (typeof hashStr === 'string') {
								return (hashStr)
							}
						} catch {
							// ignore
						}
					}
				}
			}
		}
	}

	return ('pending')
}

const signAndSendTransactionEffect = (
	params: unknown
): Effect.Effect<string, TransactionSigningHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const validated = yield* validateTransactionParams(params)

		if (!validated.userConfirmed) {
			return (yield* Effect.fail(new TransactionSigningHandlerError({
				operation: 'confirmTransaction',
				message: 'User confirmation required before signing'
			})))
		}

		const { client, account, accountAddress } = yield* getUserClientEffect()

		const normalizedAccount = normalizeAccountPublicKey(accountAddress)
		if (!normalizedAccount) {
			return (yield* Effect.fail(new TransactionSigningHandlerError({
				operation: 'validateSigner',
				message: 'Active account address is invalid'
			})))
		}

		if (typeof validated.from === 'string') {
			const normalizedFrom = normalizeAccountPublicKey(validated.from)
			if (!normalizedFrom) {
				return (yield* Effect.fail(new TransactionSigningHandlerError({
					operation: 'validateFrom',
					message: 'From address is invalid'
				})))
			}

			if (normalizedFrom !== normalizedAccount) {
				return (yield* Effect.fail(new TransactionSigningHandlerError({
					operation: 'validateFrom',
					message: 'From address does not match active account'
				})))
			}
		}

		const hasPrivateKey = isRecord(account) && Reflect.get(account, 'hasPrivateKey')
		if (!hasPrivateKey) {
			return (yield* Effect.fail(new TransactionSigningHandlerError({
				operation: 'validateSigner',
				message: 'Active account cannot sign transactions'
			})))
		}

		const amountValue = yield* Effect.try({
			try: () => parseAndValidateAmount(validated.amount, 9),
			catch: (error) => new TransactionSigningHandlerError({
				operation: 'validateAmount',
				message: getErrorMessage(error),
				cause: error
			})
		})

		const tokenAddress = yield* resolveTokenAddress(validated.token, client.baseToken)

		const bundle = yield* Effect.try({
			try: () => buildSendBundle({
				toAddress: validated.to,
				tokenAddress,
				amount: amountValue,
				external: typeof validated.data === 'string' ? validated.data : undefined
			}),
			catch: (error) => new TransactionSigningHandlerError({
				operation: 'buildTransaction',
				message: getErrorMessage(error),
				cause: error
			})
		})

		const builder = client.initBuilder()

		yield* Effect.tryPromise(() =>
			applyBuilderPlanAsync(builder, bundle.plan, {
				account: client.account,
				signer: account
			})
		).pipe(
			Effect.mapError((error) =>
				new TransactionSigningHandlerError({
					operation: 'applyPlan',
					message: getErrorMessage(error),
					cause: error
				})
			)
		)

		yield* Effect.tryPromise(() =>
			builder.computeBlocks()
		).pipe(
			Effect.mapError((error) =>
				new TransactionSigningHandlerError({
					operation: 'computeBlocks',
					message: getErrorMessage(error),
					cause: error
				})
			)
		)

		const publishResult = yield* Effect.tryPromise({
			try: () => client.publishBuilder(builder),
			catch: (error) => new TransactionSigningHandlerError({
				operation: 'publishTransaction',
				message: getErrorMessage(error),
				cause: error
			})
		})

		return (extractPublishIdentifier(publishResult))
	}).pipe(
		Effect.mapError((error) =>
			error instanceof TransactionSigningHandlerError
				? error
				: new TransactionSigningHandlerError({
					operation: 'signTransaction',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

export const signAndSendTransactionAsync = async (params: unknown): Promise<string> => {
	return (await runBackgroundEffect(
		signAndSendTransactionEffect(params).pipe(Effect.provide(sessionControllerLayer))
	))
}
