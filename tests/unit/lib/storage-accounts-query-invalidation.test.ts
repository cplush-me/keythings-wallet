import { describe, it, expect } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { queryKeys } from '~/lib/query-keys'
import { STORAGE_ACCOUNTS_QUERY_ROOT, invalidateStorageAccountsQueries } from '~/lib/use-storage-accounts'

/**
 * Manage Storage caches its list with a five minute staleTime, exactly like
 * Manage Tokens did. Creating a storage account, or editing its name or
 * description, has to invalidate that list or the page keeps rendering the
 * pre-change values for five minutes.
 */
describe('storage accounts query invalidation', () => {
	it('uses a prefix that matches the key useStorageAccountsQuery caches under', () => {
		const key = queryKeys.storageAccounts({ network: 'test', accountAddress: 'keeta_aabu' })

		expect(key.slice(0, STORAGE_ACCOUNTS_QUERY_ROOT.length)).toEqual([...STORAGE_ACCOUNTS_QUERY_ROOT])
	})

	it('marks a cached empty list stale so Manage Storage refetches', async () => {
		const queryClient = new QueryClient()
		const key = queryKeys.storageAccounts({ network: 'test', accountAddress: 'keeta_aabu' })

		queryClient.setQueryData(key, [])
		expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false)

		await invalidateStorageAccountsQueries(queryClient)

		expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
	})

	it('invalidates lists cached under any network and address', async () => {
		const queryClient = new QueryClient()
		const testKey = queryKeys.storageAccounts({ network: 'test', accountAddress: 'keeta_one' })
		const mainKey = queryKeys.storageAccounts({ network: 'main', accountAddress: 'keeta_two' })

		queryClient.setQueryData(testKey, [])
		queryClient.setQueryData(mainKey, [])

		await invalidateStorageAccountsQueries(queryClient)

		expect(queryClient.getQueryState(testKey)?.isInvalidated).toBe(true)
		expect(queryClient.getQueryState(mainKey)?.isInvalidated).toBe(true)
	})

	it('leaves unrelated cached queries alone', async () => {
		const queryClient = new QueryClient()
		const unrelated = queryKeys.createdTokens({ network: 'test', accountAddress: 'keeta_aabu' })

		queryClient.setQueryData(unrelated, [])

		await invalidateStorageAccountsQueries(queryClient)

		expect(queryClient.getQueryState(unrelated)?.isInvalidated).toBe(false)
	})
})
