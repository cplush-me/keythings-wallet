import { describe, it, expect, vi } from 'vitest'
import { applyBuilderPlanAsync, Account } from '@keetanetwork/wallet-core'

describe('@keetanetwork/wallet-core builder plan', () => {
	it('allows updatePermissions to use the generated target when includeTarget=true and targetAddress is missing', async () => {
		const seed = '0'.repeat(64)
		const signer = Account.fromSeed(seed, 0)
		const target = Account.fromSeed(seed, 1)

		const updatePermissions = vi.fn()
		const builder = { updatePermissions } as unknown as Parameters<typeof applyBuilderPlanAsync>[0]

		await applyBuilderPlanAsync(builder, {
			v: 1,
			ops: [
				{
					op: 'updatePermissions',
					accountRef: 'target',
					principalRef: 'signer',
					permissions: ['ACCESS'],
					method: 'ADD',
					includeTarget: true
				}
			]
		}, {
			account: signer,
			signer,
			target
		})

		expect(updatePermissions).toHaveBeenCalledTimes(1)
		const args = updatePermissions.mock.calls[0] ?? []
		expect(args[2]).toBe(target)
		expect(args[4]).toEqual({ account: target, signer })
	})
})

