import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { Effect, Data } from 'effect';
import { useUserClient } from './use-user-client';
import { effectQueryFn, runUiEffect } from './query-effect';
import { queryKeys } from './query-keys';
import {
	listCreatedTokens,
	hydrateCreatedTokensFromCache,
	persistCreatedTokensToCache,
	buildCreatedTokensCacheKey
} from '~/features/tokens/model/list-created-tokens';
import type { TokenInfo } from '~/types/token';
import { secureLogger } from './secure-logger';
import { normalizeAccountPublicKey } from './public-key-utils';

const CREATED_TOKENS_STALE_MS = 5 * 60 * 1000;

/**
 * Prefix of every created-tokens key, so one invalidation covers all networks
 * and accounts. Matches the leading elements of queryKeys.createdTokens().
 */
export const CREATED_TOKENS_QUERY_ROOT = ['keythings', 'createdTokens'] as const;

/**
 * Drop the cached token list after creating one.
 *
 * Without this the list stays fresh for CREATED_TOKENS_STALE_MS, so a token
 * created right after Manage Tokens has been opened once does not appear for
 * five minutes. The TRANSACTION_SUBMITTED message does not cover this: it goes
 * to the background service worker, which has its own cache, not this one.
 */
export const invalidateCreatedTokensQueries = async (queryClient: QueryClient): Promise<void> => {
	await queryClient.invalidateQueries({ queryKey: CREATED_TOKENS_QUERY_ROOT });
};

export class CreatedTokensQueryError extends Data.TaggedError('CreatedTokensQueryError')<{
	operation: 'fetch';
	cause?: unknown;
}> { }

const fetchCreatedTokensEffect = (
	client: ReturnType<typeof useUserClient>['client'],
	accountAddress: string | null,
	cacheKey: string | null
): Effect.Effect<TokenInfo[], CreatedTokensQueryError> =>
	Effect.gen(function* () {
		if (!client || !accountAddress) {
			return ([]);
		}

		const tokens = yield* Effect.tryPromise({
			try: () => listCreatedTokens(client, accountAddress),
			catch: (cause) => new CreatedTokensQueryError({ operation: 'fetch', cause })
		});

		if (cacheKey && tokens.length > 0) {
			yield* Effect.tryPromise({
				try: () => persistCreatedTokensToCache(cacheKey, tokens),
				catch: (err) => {
					secureLogger.debug('createdTokens.cachePersistFailed', { err });
					return (err);
				}
			}).pipe(Effect.ignore);
		}

		return (tokens);
	});


const hydrateCreatedTokensEffect = (
	cacheKey: string,
	queryKey: ReturnType<typeof queryKeys.createdTokens>,
	queryClient: ReturnType<typeof useQueryClient>
): Effect.Effect<void, never> =>
	Effect.gen(function* () {
		const existing = queryClient.getQueryData<TokenInfo[]>(queryKey);
		if (typeof existing !== 'undefined') {
			return;
		}

		const cached = yield* Effect.tryPromise({
			try: () => hydrateCreatedTokensFromCache(cacheKey),
			catch: (e) => e
		}).pipe(
			Effect.orElseSucceed(() => [])
		);

		if (cached.length === 0) {
			return;
		}

		yield* Effect.sync(() => {
			queryClient.setQueryData(queryKey, cached);
		});

		yield* Effect.tryPromise(() =>
			queryClient.invalidateQueries({ queryKey, refetchType: 'active' })
		).pipe(Effect.ignore);
	});

export type UseCreatedTokensQueryOptions = {
	enabled?: boolean;
};

export function useCreatedTokensQuery(options: UseCreatedTokensQueryOptions = {}) {
	const { client, account, network } = useUserClient();
	const queryClient = useQueryClient();

	const accountAddress = normalizeAccountPublicKey(account);
	const normalizedNetwork = network === 'test' || network === 'main' ? network : null;

	const cacheKey = accountAddress && normalizedNetwork ? buildCreatedTokensCacheKey(normalizedNetwork, accountAddress) : null;
	const queryKey = useMemo(
		() => queryKeys.createdTokens({ network, accountAddress }),
		[accountAddress, network]
	);

	const isEnabled = Boolean(options.enabled !== false && client && accountAddress && normalizedNetwork);

	useEffect(() => {
		if (!cacheKey || !isEnabled) {
			return;
		}

		const effect = hydrateCreatedTokensEffect(cacheKey, queryKey, queryClient);
		void runUiEffect(effect);
	}, [cacheKey, isEnabled, queryClient, queryKey]);

	return (useQuery({
		queryKey,
		queryFn: effectQueryFn(
			() => fetchCreatedTokensEffect(client, accountAddress, cacheKey),
			{ operation: 'createdTokens' }
		),
		enabled: isEnabled,
		staleTime: CREATED_TOKENS_STALE_MS
	}));
}
