import { describe, it, expect } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { queryKeys } from '~/lib/query-keys'
import { CREATED_TOKENS_QUERY_ROOT, invalidateCreatedTokensQueries } from '~/lib/use-created-tokens'

/**
 * Creating a token has to invalidate the cached created-tokens query.
 *
 * `useCreatedTokensQuery` caches with a five minute staleTime, so once Manage
 * Tokens has been opened the empty list stays fresh. A token created afterwards
 * does not appear there — the page reports "No tokens found" even though the
 * creation succeeded.
 *
 * The TRANSACTION_SUBMITTED message the create flow already sends does not
 * cover this: it goes to the background service worker, which keeps its own
 * cache, not the popup's query cache.
 */
describe('created tokens query invalidation', () => {
	it('uses a prefix that matches the key useCreatedTokensQuery caches under', () => {
		const key = queryKeys.createdTokens({ network: 'test', accountAddress: 'keeta_aabu' })

		expect(key.slice(0, CREATED_TOKENS_QUERY_ROOT.length)).toEqual([...CREATED_TOKENS_QUERY_ROOT])
	})

	it('marks a cached empty list stale so Manage Tokens refetches', async () => {
		const queryClient = new QueryClient()
		const key = queryKeys.createdTokens({ network: 'test', accountAddress: 'keeta_aabu' })

		// Exactly the state that produced the bug: the page was opened before
		// the token existed, so an empty array is cached and still fresh.
		queryClient.setQueryData(key, [])
		expect(queryClient.getQueryState(key)?.isInvalidated).toBe(false)

		await invalidateCreatedTokensQueries(queryClient)

		expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)
	})

	it('invalidates lists cached under any network and address', async () => {
		const queryClient = new QueryClient()
		const testKey = queryKeys.createdTokens({ network: 'test', accountAddress: 'keeta_one' })
		const mainKey = queryKeys.createdTokens({ network: 'main', accountAddress: 'keeta_two' })

		queryClient.setQueryData(testKey, [])
		queryClient.setQueryData(mainKey, [])

		await invalidateCreatedTokensQueries(queryClient)

		expect(queryClient.getQueryState(testKey)?.isInvalidated).toBe(true)
		expect(queryClient.getQueryState(mainKey)?.isInvalidated).toBe(true)
	})

	it('leaves unrelated cached queries alone', async () => {
		const queryClient = new QueryClient()
		const unrelated = queryKeys.profile({ network: 'test', accountAddress: 'keeta_aabu' })

		queryClient.setQueryData(unrelated, { displayName: 'a', bio: '' })

		await invalidateCreatedTokensQueries(queryClient)

		expect(queryClient.getQueryState(unrelated)?.isInvalidated).toBe(false)
	})
})
