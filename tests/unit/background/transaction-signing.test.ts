import { describe, it, expect, vi, beforeEach } from 'vitest'
import { signAndSendTransactionAsync } from '~background/handlers/keeta-provider/transaction-signers-effect'
import { userClientRegistry } from '~background/user-client-registry'
import { KeetaNet } from '~/lib/platform/keetanet-client'

vi.mock('~background/session-controller-effect', async () => {
	const { Effect, Layer } = await import('effect')

	return ({
		getSessionStateEffect: () => Effect.succeed({ session: { isLocked: false }}),
		sessionControllerLayer: Layer.empty
	})
})

describe('transaction signing', () => {
	const params = {
		to: '',
		amount: '1',
		userConfirmed: true
	}

	beforeEach(() => {
		vi.clearAllMocks()

		const seed = '0'.repeat(64)
		const account = KeetaNet.lib.Account.fromSeed(seed, 0)
		const accountAddress = KeetaNet.lib.Account.toPublicKeyString(account)

		const client = KeetaNet.UserClient.fromNetwork('test', account)
		const builder = client.initBuilder()

		vi.spyOn(builder, 'computeBlocks').mockResolvedValue({ blocks: [] })
		vi.spyOn(client, 'publishBuilder').mockResolvedValue({
			blocks: [],
			publish: true,
			from: 'publish-aid'
		})
		vi.spyOn(client, 'initBuilder').mockReturnValue(builder)

		vi.spyOn(userClientRegistry, 'getActiveClient').mockResolvedValue({
			client,
			account,
			accountAddress,
			network: 'test'
		})

		params.to = accountAddress
	})

	it('signs and publishes a transaction', async () => {
		const result = await signAndSendTransactionAsync(params)

		expect(result).toBe('pending')
	})

	it('rejects mismatched from address', async () => {
		const otherAccount = KeetaNet.lib.Account.fromSeed('1'.repeat(64), 0)
		const otherAddress = KeetaNet.lib.Account.toPublicKeyString(otherAccount)

		await expect(signAndSendTransactionAsync({
			...params,
			from: otherAddress
		})).rejects.toThrow('From address does not match active account')
	})

	it('requires explicit confirmation', async () => {
		await expect(signAndSendTransactionAsync({
			...params,
			userConfirmed: false
		})).rejects.toThrow('User confirmation required before signing')
	})
})
