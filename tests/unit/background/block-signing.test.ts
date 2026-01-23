import { describe, it, expect, vi, beforeEach } from 'vitest'
import { signBlockAsync } from '~background/handlers/keeta-provider/transaction-signers-block'
import { userClientRegistry } from '~background/user-client-registry'
import { KeetaNet } from '~/lib/platform/keetanet-client'

vi.mock('~background/session-controller-effect', async () => {
	const { Effect, Layer } = await import('effect')

	return ({
		getSessionStateEffect: () => Effect.succeed({ session: { isLocked: false }}),
		sessionControllerLayer: Layer.empty
	})
})

describe('block signing', () => {
	let blockPayload: unknown = null
	let account: ReturnType<typeof KeetaNet.lib.Account.fromSeed>

	beforeEach(async () => {
		vi.clearAllMocks()

		const seed = '0'.repeat(64)
		account = KeetaNet.lib.Account.fromSeed(seed, 0)
		const accountAddress = KeetaNet.lib.Account.toPublicKeyString(account)
		const { baseToken } = KeetaNet.lib.Account.generateBaseAddresses(0n)
		const client = KeetaNet.UserClient.fromNetwork('test', account)

		const builder = new KeetaNet.lib.Block.Builder()
		builder.version = 2
		builder.network = 0n
		builder.account = account
		builder.signer = account
		builder.previous = KeetaNet.lib.Block.NO_PREVIOUS
		builder.date = new Date()
		builder.addOperation({
			type: KeetaNet.lib.Block.OperationType.SEND,
			to: accountAddress,
			amount: 1n,
			token: baseToken
		})

		const block = await builder.seal()
		blockPayload = block.toJSON()

		vi.spyOn(userClientRegistry, 'getActiveClient').mockResolvedValue({
			client,
			account,
			accountAddress,
			network: 'test'
		})
	})

	it('signs a block hash', async () => {
		const signSpy = vi.spyOn(account, 'sign')

		const signature = await signBlockAsync(blockPayload)

		expect(signature).toMatch(/^[0-9a-f]+$/i)
		expect(signSpy).toHaveBeenCalledTimes(1)

		const signedArg = signSpy.mock.calls[0]?.[0]
		const isBuffer = typeof Buffer !== 'undefined' && Buffer.isBuffer(signedArg)
		expect(isBuffer || signedArg instanceof Uint8Array).toBe(true)
		if (isBuffer || signedArg instanceof Uint8Array) {
			expect(signedArg.byteLength).toBe(32)
		}
	})
})
