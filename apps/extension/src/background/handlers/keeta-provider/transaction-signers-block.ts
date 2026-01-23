import { Effect, Data, Schema, Either } from 'effect'
import type { SessionControllerService } from '~/background/session-controller-effect'
import { getSessionStateEffect, sessionControllerLayer } from '~/background/session-controller-effect'
import { runBackgroundEffect } from '~/background/effect-runtime'
import { userClientRegistry } from '~/background/user-client-registry'
import { KeetaNet } from '~/lib/platform/keetanet-client'
import { normalizeAccountPublicKey } from '~/lib/public-key-utils'

export class BlockSigningHandlerError extends Data.TaggedError('BlockSigningHandlerError')<{
	operation: string
	message: string
	cause?: unknown
}> {}

const MAX_BLOCK_BYTES = 1024 * 1024
const MAX_BLOCK_HEX_LENGTH = MAX_BLOCK_BYTES * 2
const MAX_BLOCK_OPERATION_COUNT = 500

const BlockPayloadSchema = Schema.Record({ key: Schema.String, value: Schema.Unknown })

const ByteSchema = Schema.Number.pipe(
	Schema.int(),
	Schema.filter((value) => value >= 0 && value <= 255)
)

const BytesSchema = Schema.Array(ByteSchema)

const getErrorMessage = (error: unknown): string => {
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

const validateBlockPayload = (payload: unknown): Effect.Effect<{ [key: string]: unknown }, BlockSigningHandlerError> =>
	Effect.gen(function* () {
		const decoded = Schema.decodeUnknownEither(BlockPayloadSchema)(payload)
		if (Either.isLeft(decoded) || Array.isArray(decoded.right)) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'validateBlockPayload',
				message: 'Block payload must be an object'
			})))
		}

		return (decoded.right)
	})

const validateBytesArray = (value: unknown): Effect.Effect<Uint8Array, BlockSigningHandlerError> =>
	Effect.gen(function* () {
		if (value instanceof Uint8Array) {
			if (value.length === 0) {
				return (yield* Effect.fail(new BlockSigningHandlerError({
					operation: 'validateBytes',
					message: 'Block bytes cannot be empty'
				})))
			}
			if (value.length > MAX_BLOCK_BYTES) {
				return (yield* Effect.fail(new BlockSigningHandlerError({
					operation: 'validateBytes',
					message: 'Block bytes exceed maximum allowed size'
				})))
			}
			return (value)
		}

		if (value instanceof ArrayBuffer) {
			const view = new Uint8Array(value)
			if (view.length === 0) {
				return (yield* Effect.fail(new BlockSigningHandlerError({
					operation: 'validateBytes',
					message: 'Block bytes cannot be empty'
				})))
			}
			if (view.length > MAX_BLOCK_BYTES) {
				return (yield* Effect.fail(new BlockSigningHandlerError({
					operation: 'validateBytes',
					message: 'Block bytes exceed maximum allowed size'
				})))
			}
			return (view)
		}

		const decoded = Schema.decodeUnknownEither(BytesSchema)(value)
		if (Either.isLeft(decoded)) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'validateBytes',
				message: 'Block bytes must be an array of byte values'
			})))
		}

		if (decoded.right.length === 0) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'validateBytes',
				message: 'Block bytes cannot be empty'
			})))
		}

		if (decoded.right.length > MAX_BLOCK_BYTES) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'validateBytes',
				message: 'Block bytes exceed maximum allowed size'
			})))
		}

		return (Uint8Array.from(decoded.right))
	})

const decodeHex = (value: string): Effect.Effect<Uint8Array, BlockSigningHandlerError> =>
	Effect.gen(function* () {
		const trimmed = value.startsWith('0x') || value.startsWith('0X')
			? value.slice(2)
			: value

		if (!trimmed) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'decodeHex',
				message: 'Block hex payload is empty'
			})))
		}

		if (trimmed.length % 2 !== 0) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'decodeHex',
				message: 'Block hex payload must have an even length'
			})))
		}

		if (!/^[0-9a-fA-F]+$/.test(trimmed)) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'decodeHex',
				message: 'Block hex payload contains invalid characters'
			})))
		}

		if (trimmed.length > MAX_BLOCK_HEX_LENGTH) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'decodeHex',
				message: 'Block hex payload exceeds maximum allowed size'
			})))
		}

		const bytes = new Uint8Array(trimmed.length / 2)
		for (let index = 0; index < trimmed.length; index += 2) {
			const parsed = Number.parseInt(trimmed.slice(index, index + 2), 16)
			if (Number.isNaN(parsed)) {
				return (yield* Effect.fail(new BlockSigningHandlerError({
					operation: 'decodeHex',
					message: 'Block hex payload contains invalid bytes'
				})))
			}
			bytes[index / 2] = parsed
		}

		return (bytes)
	})

const decodeBase64 = (value: string): Effect.Effect<Uint8Array, BlockSigningHandlerError> =>
	Effect.gen(function* () {
		if (typeof atob !== 'function') {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'decodeBase64',
				message: 'Base64 decoding is unavailable in this environment'
			})))
		}

		let binary: string
		try {
			binary = atob(value)
		} catch (error) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'decodeBase64',
				message: 'Block base64 payload is invalid',
				cause: error
			})))
		}

		if (!binary) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'decodeBase64',
				message: 'Block base64 payload is empty'
			})))
		}

		if (binary.length > MAX_BLOCK_BYTES) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'decodeBase64',
				message: 'Block base64 payload exceeds maximum allowed size'
			})))
		}

		const bytes = new Uint8Array(binary.length)
		for (let index = 0; index < binary.length; index += 1) {
			bytes[index] = binary.charCodeAt(index)
		}

		return (bytes)
	})

const resolveBlockBytes = (
	payload: { [key: string]: unknown }
): Effect.Effect<Uint8Array | null, BlockSigningHandlerError> =>
	Effect.gen(function* () {
		if (payload.bytes !== undefined) {
			return (yield* validateBytesArray(payload.bytes))
		}

		if (typeof payload.bytesHex === 'string') {
			return (yield* decodeHex(payload.bytesHex))
		}

		if (typeof payload.$binary === 'string') {
			return (yield* decodeBase64(payload.$binary))
		}

		return (null)
	})

const createBlockFromPayload = (
	payload: { [key: string]: unknown }
): Effect.Effect<InstanceType<typeof KeetaNet.lib.Block>, BlockSigningHandlerError> =>
	Effect.gen(function* () {
		const bytes = yield* resolveBlockBytes(payload)
		if (bytes) {
			const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
			return (yield* Effect.try({
				try: () => new KeetaNet.lib.Block(buffer),
				catch: (error) => new BlockSigningHandlerError({
					operation: 'parseBlock',
					message: 'Unable to decode block bytes',
					cause: error
				})
			}))
		}

		if (KeetaNet.lib.Block.isValidJSON(payload, 1) || KeetaNet.lib.Block.isValidJSON(payload, 2)) {
			return (yield* Effect.try({
				try: () => new KeetaNet.lib.Block(payload),
				catch: (error) => new BlockSigningHandlerError({
					operation: 'parseBlock',
					message: 'Unable to decode block JSON',
					cause: error
				})
			}))
		}

		return (yield* Effect.fail(new BlockSigningHandlerError({
			operation: 'parseBlock',
			message: 'Block payload must include signature(s) or encoded bytes'
		})))
	})

const normalizeHash = (value: unknown): string | null => {
	if (typeof value !== 'string') {
		if (isRecord(value)) {
			const toStringFn: unknown = Reflect.get(value, 'toString')
			if (typeof toStringFn === 'function') {
				try {
					const result: unknown = toStringFn.call(value)
					if (typeof result === 'string' && result.trim().length > 0 && result !== '[object Object]') {
						return (result.trim())
					}
				} catch {
					return (null)
				}
			}
		}

		return (null)
	}
	const trimmed = value.trim()
	return (trimmed.length > 0 ? trimmed : null)
}

const toHexString = (input: ArrayBuffer | Uint8Array): string => {
	const view = input instanceof Uint8Array ? input : new Uint8Array(input)
	return (Array.from(view).map((byte) => byte.toString(16).padStart(2, '0')).join(''))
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

const getUserClientEffect = (): Effect.Effect<{
	account: Awaited<ReturnType<typeof userClientRegistry.getActiveClient>>['account']
	accountAddress: string
}, BlockSigningHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect()

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'getUserClient',
				message: 'Wallet is locked'
			})))
		}

		const context = yield* Effect.tryPromise({
			try: () => userClientRegistry.getActiveClient(),
			catch: (error) => new BlockSigningHandlerError({
				operation: 'getUserClient',
				message: getErrorMessage(error),
				cause: error
			})
		})

		return ({
			account: context.account,
			accountAddress: context.accountAddress
		})
	}).pipe(
		Effect.mapError((error) =>
			error instanceof BlockSigningHandlerError
				? error
				: new BlockSigningHandlerError({
					operation: 'getUserClient',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

const signBlockEffect = (
	payload: unknown
): Effect.Effect<string, BlockSigningHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const validatedPayload = yield* validateBlockPayload(payload)
		const { account, accountAddress } = yield* getUserClientEffect()

		const normalizedAccount = normalizeAccountPublicKey(accountAddress)
		if (!normalizedAccount) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'validateSigner',
				message: 'Active account address is invalid'
			})))
		}

		const hasPrivateKey = isRecord(account) && Reflect.get(account, 'hasPrivateKey')
		if (!hasPrivateKey) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'validateSigner',
				message: 'Active account cannot sign blocks'
			})))
		}

		const block = yield* createBlockFromPayload(validatedPayload)

		if (Array.isArray(block.operations) && block.operations.length > MAX_BLOCK_OPERATION_COUNT) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'validateBlock',
				message: 'Block contains too many operations'
			})))
		}

		const expectedHash = normalizeHash(validatedPayload.$hash) ?? normalizeHash(validatedPayload.hash)
		if (expectedHash) {
			const actualHash = block.hash.toString()
			if (actualHash.toLowerCase() !== expectedHash.toLowerCase()) {
				return (yield* Effect.fail(new BlockSigningHandlerError({
					operation: 'validateBlock',
					message: 'Block hash does not match payload'
				})))
			}
		}

		const principal = normalizeAccountPublicKey(block.principal)
		if (!principal) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'validateSigner',
				message: 'Block signer is invalid'
			})))
		}

		if (principal !== normalizedAccount) {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'validateSigner',
				message: 'Block signer does not match active account'
			})))
		}

		const signFnRaw = isRecord(account) ? Reflect.get(account, 'sign') : undefined
		const signFn = typeof signFnRaw === 'function' ? signFnRaw : undefined
		if (typeof signFn !== 'function') {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'signBlock',
				message: 'Signer does not support signing'
			})))
		}

		const hashBuffer = block.hash.get()
		const signatureValue = yield* Effect.tryPromise({
			try: () => signFn.call(account, hashBuffer),
			catch: (error) => new BlockSigningHandlerError({
				operation: 'signBlock',
				message: getErrorMessage(error),
				cause: error
			})
		})

		const signatureHex = extractHexString(signatureValue)
		if (!signatureHex || typeof signatureHex !== 'string') {
			return (yield* Effect.fail(new BlockSigningHandlerError({
				operation: 'signBlock',
				message: 'Unable to generate signature'
			})))
		}

		return (signatureHex satisfies string)
	}).pipe(
		Effect.mapError((error) =>
			error instanceof BlockSigningHandlerError
				? error
				: new BlockSigningHandlerError({
					operation: 'signBlock',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

export const signBlockAsync = async (payload: unknown): Promise<string> => {
	return (await runBackgroundEffect(
		signBlockEffect(payload).pipe(Effect.provide(sessionControllerLayer))
	))
}
