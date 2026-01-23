import { describe, it, expect, vi, beforeEach } from 'vitest'
import { previewCreateStorageAsync, createStorageAsync } from '~background/handlers/keeta-provider/state-modifiers-storage'
import { userClientRegistry } from '~background/user-client-registry'

vi.mock('~background/session-controller-effect', async () => {
	const { Effect, Layer } = await import('effect')

	return ({
		getSessionStateEffect: () => Effect.succeed({ session: { isLocked: false }}),
		sessionControllerLayer: Layer.empty
	})
})

vi.mock('~background/user-client-registry', () => ({
	userClientRegistry: {
		getActiveClient: vi.fn(),
		invalidate: vi.fn()
	}
}))

vi.mock('@keetanetwork/wallet-core', async (importOriginal) => {
	const actual: any = await importOriginal()
	return {
		...actual,
		applyBuilderPlanAsync: vi.fn()
	}
})

import { applyBuilderPlanAsync } from '@keetanetwork/wallet-core'

describe('storage account operations', () => {
	const mockUserClient = {
		account: { publicKeyString: { get: () => 'keeta_signer' } },
		initBuilder: vi.fn(),
		publishBuilder: vi.fn(),
		state: vi.fn(),
		accountAddress: 'keeta_signer'
	}

	const mockBuilder = {
		updateAccounts: vi.fn(),
		setInfo: vi.fn(),
		computeBlocks: vi.fn(),
		generateIdentifier: vi.fn().mockReturnValue('keeta_new_storage')
	}

	beforeEach(() => {
		vi.clearAllMocks()
		;(userClientRegistry.getActiveClient as any).mockResolvedValue({
			client: mockUserClient,
			account: mockUserClient.account,
			accountAddress: 'keeta_signer',
			network: 'main'
		})
		mockUserClient.initBuilder.mockReturnValue(mockBuilder)
		;(applyBuilderPlanAsync as any).mockResolvedValue({
			target: { publicKeyString: { get: () => 'keeta_new_storage' } }
		})
		mockBuilder.computeBlocks.mockResolvedValue({ blocks: [] })
		mockUserClient.publishBuilder.mockResolvedValue({ 
			status: 'published',
			blocks: [{ hash: 'keeta_tx_hash' }]
		})
	})

	it('previews storage account creation', async () => {
		const params = {
			name: 'My Storage',
			description: 'Test Description',
			metadata: '',
			permissions: ['ACCESS']
		}

		const result = await previewCreateStorageAsync(params)

		expect(result.success).toBe(true)
		if (result.success) {
			expect(result.targetAddress).toBe('keeta_new_storage')
			expect(applyBuilderPlanAsync).toHaveBeenCalled()
		}
	})

	it('executes storage account creation after approval', async () => {
		const params = {
			name: 'My Storage',
			description: '',
			metadata: '',
			permissions: []
		}

		const preview = await previewCreateStorageAsync(params)
		const result = await createStorageAsync(params, preview, true)

		expect(result.success).toBe(true)
		if (result.success) {
			expect(result.targetAddress).toBe('keeta_new_storage')
			expect(mockUserClient.publishBuilder).toHaveBeenCalled()
		}
	})

	it('rejects execution without successful preview', async () => {
		const params = { 
			name: 'Fail',
			description: '',
			metadata: '',
			permissions: []
		}
		const invalidPreview: any = { success: false }

		const result = await createStorageAsync(params, invalidPreview, true)
		expect(result.success).toBe(false)
		if (!result.success) {
			expect(result.error).toContain('preview must succeed')
		}
	})
})
