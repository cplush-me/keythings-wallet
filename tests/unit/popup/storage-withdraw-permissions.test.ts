import { describe, it, expect } from 'vitest'
import { computeMissingWithdrawFlags, REQUIRED_WITHDRAW_FLAGS } from '~/popup/StorageWithdraw'

const entry = (principal: string, permissions: string[] = []) => ({
	principal,
	permissions
})

describe('computeMissingWithdrawFlags', () => {
	it('returns all required flags when none are present', () => {
		const missing = computeMissingWithdrawFlags({
			signerAddress: 'acc_1',
			aclEntries: [entry('acc_1', [])],
			defaultPermission: undefined
		})

		expect(missing).toEqual(Array.from(REQUIRED_WITHDRAW_FLAGS))
	})

	it('uses default permission flags when signer lacks access', () => {
		const missing = computeMissingWithdrawFlags({
			signerAddress: 'acc_1',
			aclEntries: [entry('acc_1', [])],
			defaultPermission: [['ACCESS'], []]
		})

		expect(missing).toEqual(['SEND_ON_BEHALF'])
	})

	it('combines signer and default flags to satisfy requirements', () => {
		const missing = computeMissingWithdrawFlags({
			signerAddress: 'acc_1',
			aclEntries: [entry('acc_1', ['SEND_ON_BEHALF'])],
			defaultPermission: [['ACCESS'], []]
		})

		expect(missing).toEqual([])
	})

	it('ignores unrelated ACL entries', () => {
		const missing = computeMissingWithdrawFlags({
			signerAddress: 'acc_1',
			aclEntries: [
				entry('acc_other', ['SEND_ON_BEHALF', 'ACCESS']),
				entry('acc_1', ['SEND_ON_BEHALF'])
			],
			defaultPermission: undefined
		})

		// SDK permission rules treat SEND_ON_BEHALF as implying ACCESS.
		expect(missing).toEqual([])
	})
})
