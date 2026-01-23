import { describe, it, expect, vi, beforeEach } from 'vitest'
import { previewSetInfoAsync, setInfoAsync } from '~background/handlers/keeta-provider/state-modifiers-metadata'
import { userClientRegistry } from '~background/user-client-registry'
import { KeetaNet } from '~/lib/platform/keetanet-client'

vi.mock('~background/session-controller-effect', async () => {
	const { Effect, Layer } = await import('effect')

	return ({
		getSessionStateEffect: () => Effect.succeed({ session: { isLocked: false }}),
		sessionControllerLayer: Layer.empty
	})
})

describe('metadata operations', () => {
	const params = {
		account: '',
		info: {
			name: 'Profile',
			description: 'Bio',
			metadata: 'metadata'
		}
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

		params.account = accountAddress
	})

	it('previews metadata updates', async () => {
		const result = await previewSetInfoAsync(params)

		expect(result.success).toBe(true)
		expect(Array.isArray(result.blocks)).toBe(true)
		expect(result.blocks.length).toBe(0)
	})

	it('executes metadata updates after approval', async () => {
		const preview = await previewSetInfoAsync(params)
		const result = await setInfoAsync(params, preview, true)

		expect(result.success).toBe(false)
		expect(result.error).toBe('Publish returned no blocks')
	})

	it('rejects execution without successful preview', async () => {
		await expect(setInfoAsync(params, { success: false, blocks: [] }, true)).rejects.toThrow(
			'Metadata preview must succeed before execution'
		)
	})
})
