import { describe, it, expect } from 'vitest'
import { buildStorageCreateBundle } from '@keetanetwork/wallet-core'

describe('@keetanetwork/wallet-core storage create bundle', () => {
	it('grants creator SEND_ON_BEHALF + ACCESS via updatePermissions without an explicit target', () => {
		const bundle = buildStorageCreateBundle({
			name: 'My Storage',
			description: 'Storage Description',
			metadata: '',
			permissions: ['ACCESS', 'STORAGE_DEPOSIT', 'STORAGE_CAN_HOLD']
		})

		const updatePermissionsOp = bundle.plan.ops.find((op) => op.op === 'updatePermissions')
		expect(updatePermissionsOp).toBeTruthy()

		if (!updatePermissionsOp || updatePermissionsOp.op !== 'updatePermissions') {
			throw (new Error('Missing updatePermissions op'))
		}

		expect(updatePermissionsOp.accountRef).toBe('target')
		expect(updatePermissionsOp.principalRef).toBe('signer')
		expect(updatePermissionsOp.method).toBe('ADD')
		expect(updatePermissionsOp.includeTarget).toBe(false)
		expect(updatePermissionsOp.permissions).toEqual(['SEND_ON_BEHALF', 'ACCESS'])
	})
})

