import { describe, it, expect, vi, beforeEach } from 'vitest'
import { previewCreateStorageAsync, createStorageAsync } from '~background/handlers/keeta-provider/state-modifiers-storage'
import { userClientRegistry } from '~background/user-client-registry'
import { KeetaNet } from '~/lib/platform/keetanet-client'

vi.mock('@keetanetwork/wallet-core', async () => {
	const actual = await vi.importActual('@keetanetwork/wallet-core')
	return ({
		...actual,
		applyBuilderPlanAsync: vi.fn().mockResolvedValue({ target: 'target-address' }),
		buildStorageCreateBundle: (input: any) => ({
			plan: {},
			intent: input
		})
	});
})

vi.mock('~background/session-controller-effect', async () => {
	const { Effect, Layer } = await import('effect')

	return ({
		getSessionStateEffect: () => Effect.succeed({ session: { isLocked: false }}),
		sessionControllerLayer: Layer.empty
	})
})

describe('storage creation operations', () => {
	const params = {
		name: 'My Storage',
		description: 'Storage Description',
		metadata: 'metadata-string',
		permissions: []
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
	})

	it('previews storage creation', async () => {
		const result = await previewCreateStorageAsync(params)

		expect(result.success).toBe(true)
		expect(Array.isArray(result.blocks)).toBe(true)
		expect(result.blocks.length).toBe(0)
	})

	it('executes storage creation after approval', async () => {
		const preview = await previewCreateStorageAsync(params)
		const result = await createStorageAsync(params, preview, true)

		expect(result.success).toBe(false)
		expect(result.error).toBe('Publish returned no blocks')
	})

	it('rejects execution without successful preview', async () => {
		await expect(createStorageAsync(params, { success: false, blocks: [] }, true)).rejects.toThrow(
			'Storage creation preview must succeed before execution'
		)
	})
})
