import { describe, it, expect } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { queryKeys } from '~/lib/query-keys'
import { PROFILE_QUERY_ROOT, invalidateProfileQueries } from '~/lib/use-profile-query'

/**
 * Saving a profile has to invalidate the cached profile query.
 *
 * `useProfileQuery` caches with a five minute staleTime, so without this the
 * profile page keeps rendering whatever was cached before the save. For a
 * wallet with no profile yet that is DEFAULT_PROFILE_INFO, whose empty
 * displayName renders as "Anonymous" — the update appears to have silently
 * done nothing.
 */
describe('profile query invalidation', () => {
	it('uses a prefix that matches the key useProfileQuery caches under', () => {
		const key = queryKeys.profile({ network: 'test', accountAddress: 'keeta_aabu' })

		// Prefix matching is what makes the invalidation reach every cached
		// profile regardless of network or address normalisation.
		expect(key.slice(0, PROFILE_QUERY_ROOT.length)).toEqual([...PROFILE_QUERY_ROOT])
	})

	it('marks a cached profile query stale so the page refetches', async () => {
		const queryClient = new QueryClient()
		const key = queryKeys.profile({ network: 'test', accountAddress: 'keeta_aabu' })

		queryClient.setQueryData(key, { displayName: '', bio: '' })
		expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false)

		await invalidateProfileQueries(queryClient)

		expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
	})

	it('invalidates profiles cached under any network and address', async () => {
		const queryClient = new QueryClient()
		const testKey = queryKeys.profile({ network: 'test', accountAddress: 'keeta_one' })
		const mainKey = queryKeys.profile({ network: 'main', accountAddress: 'keeta_two' })

		queryClient.setQueryData(testKey, { displayName: 'a', bio: '' })
		queryClient.setQueryData(mainKey, { displayName: 'b', bio: '' })

		await invalidateProfileQueries(queryClient)

		expect(queryClient.getQueryState(testKey)?.isInvalidated).toBe(true)
		expect(queryClient.getQueryState(mainKey)?.isInvalidated).toBe(true)
	})

	it('leaves unrelated cached queries alone', async () => {
		const queryClient = new QueryClient()
		const unrelated = queryKeys.contactProfile({ network: 'keeta', address: 'keeta_other' })

		queryClient.setQueryData(unrelated, { displayName: 'contact' })

		await invalidateProfileQueries(queryClient)

		expect(queryClient.getQueryState(unrelated)?.isInvalidated).toBe(false)
	})
})
