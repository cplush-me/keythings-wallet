/**
 * Hook for fetching tradeable tokens using TanStack Query with Effect TS.
 * Replaces the large useEffect in Swap.tsx with cached, auto-managed queries.
 */
import { useQuery } from '@tanstack/react-query';
import { Effect } from 'effect';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import type { UserClient } from '~/lib/platform/keetanet-client';
import { lib as AnchorLib, getDefaultResolverConfig } from '~/lib/platform/keeta-anchor';
import { effectQueryFn } from '~/lib/query-effect';
import { queryKeys } from '~/lib/query-keys';
import { secureLogger } from '~/lib/secure-logger';
import { z } from 'zod';
import { createFxClient, asFxToken } from '~/lib/swap-utils';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type TradeableTokensResult = {
	allTradeableTokens: string[];
	validSourceAddresses: Set<string>;
};

// Empty constants to prevent creating new objects on every render (avoids infinite loops)
const emptyTokensArray: string[] = [];
const emptySetOfStrings: Set<string> = new Set<string>();

const ResolverTokensSchema = z.array(
	z.object({
		token: z.string().min(1),
		currency: z.string().min(1)
	})
);

// ─────────────────────────────────────────────────────────────────────────────
// Effect
// ─────────────────────────────────────────────────────────────────────────────

const fetchTradeableTokensEffect = (
	client: UserClient | null,
	resolverAddress: string | null,
	fromTokenAddresses: string[]
): Effect.Effect<TradeableTokensResult, never> =>
	Effect.gen(function* () {
		if (!client) {
			return ({ allTradeableTokens: [], validSourceAddresses: new Set<string>() });
		}

		const fxClient = yield* Effect.try({
			try: () => createFxClient(client, resolverAddress ?? undefined),
			catch: (error) => {
				secureLogger.warn('useSwapTradeableTokens: failed to create FX client', error);
				return (error);
			}
		}).pipe(
			Effect.catchAll(() => Effect.succeed(null))
		);

		if (!fxClient) {
			return ({ allTradeableTokens: [], validSourceAddresses: new Set<string>() });
		}

		const union = new Set<string>();
		const validSources = new Set<string>();

		// 1. Fetch all tokens from the resolver's manifest
		const resolverTokens = yield* Effect.tryPromise({
			try: async () => {
				const defaultConfig = getDefaultResolverConfig(client);
				const resolverRootAccount =
					resolverAddress?.trim()
						? KeetaNet.lib.Account.fromPublicKeyString(resolverAddress.trim())
						: defaultConfig.root;

				const resolver = new AnchorLib.Resolver({
					...defaultConfig,
					root: resolverRootAccount
				});

				return (await resolver.listTokens());
			},
			catch: (error) => {
				secureLogger.warn('useSwapTradeableTokens: failed to list resolver tokens', error);
				return (error);
			}
		}).pipe(
			Effect.catchAll(() => {
				const emptyTokens: unknown[] = [];
				return (Effect.succeed(emptyTokens));
			})
		);

		const parsedTokens = ResolverTokensSchema.safeParse(resolverTokens);
		if (parsedTokens.success) {
			for (const entry of parsedTokens.data) {
				union.add(entry.token);
			}
		}

		// 2. Map valid source tokens and discover pairs (parallel)
		// OPTIMIZATION: Only query conversions for tokens user owns AND that exist in resolver manifest
		// This reduces network calls from N (all user tokens) to ~5-10 (intersection)
		if (fromTokenAddresses.length > 0) {
			const ownedTokensInResolver = fromTokenAddresses.filter((addr) => union.has(addr));

			const conversionResults = yield* Effect.tryPromise({
				try: () =>
					Promise.allSettled(
						ownedTokensInResolver.map((tokenAddress) =>
							fxClient.listPossibleConversions({ from: asFxToken(tokenAddress) })
								.then((result) => ({ tokenAddress, result }))
						)
					),
				catch: (error) => {
					secureLogger.warn('useSwapTradeableTokens: failed to fetch conversions', error);
					return (error);
				}
			}).pipe(
				Effect.catchAll(() => {
					const emptyResult: PromiseSettledResult<{ tokenAddress: string; result: { conversions: string[] }}>[] = [];
					return (Effect.succeed(emptyResult));
				})
			);

			for (const outcome of conversionResults) {
				if (outcome.status !== 'fulfilled') { continue; }
				const { tokenAddress, result } = outcome.value;
				if (!result || !Array.isArray(result.conversions) || result.conversions.length === 0) {
					continue;
				}
				validSources.add(tokenAddress);
				for (const entry of result.conversions) {
					union.add(entry);
				}
			}
		}

		return ({
			allTradeableTokens: Array.from(union),
			validSourceAddresses: validSources
		});
	});

// ─────────────────────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────────────────────

export type UseSwapTradeableTokensParams = {
	client: UserClient | null;
	network: 'test' | 'main' | null;
	resolverAddress: string | null;
	fromTokenAddresses: string[];
};

export const useSwapTradeableTokens = ({
	client,
	network,
	resolverAddress,
	fromTokenAddresses
}: UseSwapTradeableTokensParams) => {
	const queryKey = queryKeys.swapTradeableTokens({
		network,
		resolverAddress,
		fromTokens: fromTokenAddresses
	});

	const query = useQuery<TradeableTokensResult>({
		queryKey,
		queryFn: effectQueryFn(
			() => fetchTradeableTokensEffect(client, resolverAddress, fromTokenAddresses),
			{ operation: 'swapTradeableTokens' }
		),
		enabled: Boolean(client && network),
		staleTime: 30_000, // 30 seconds
		gcTime: 5 * 60_000 // 5 minutes
	});

	return ({
		allTradeableTokens: query.data?.allTradeableTokens ?? emptyTokensArray,
		validSourceAddresses: query.data?.validSourceAddresses ?? emptySetOfStrings,
		isLoading: query.isLoading,
		isFetching: query.isFetching,
		error: query.error,
		refetch: query.refetch
	});
};
