/**
 * Hook for fetching resolver supported tokens using TanStack Query with Effect TS.
 * Replaces manual loading effects in Swap.tsx.
 */
import { useQuery } from '@tanstack/react-query';
import type { UserClient } from '~/lib/platform/keetanet-client';
import { lib as AnchorLib, getDefaultResolverConfig } from '~/lib/platform/keeta-anchor';
import { effectQueryFn } from '~/lib/query-effect';
import { queryKeys } from '~/lib/query-keys';
import { secureLogger } from '~/lib/secure-logger';
import { Schema, Either, Effect } from 'effect';

const ResolverTokensSchema = Schema.Array(
	Schema.Struct({
		token: Schema.String.pipe(Schema.minLength(1))
	})
);

// Empty constant to prevent creating new objects on every render
const emptySetOfStrings: Set<string> = new Set<string>();

// ─────────────────────────────────────────────────────────────────────────────
// Effect
// ─────────────────────────────────────────────────────────────────────────────

const fetchResolverTokensEffect = (
	client: UserClient | null,
	network: 'test' | 'main' | null
): Effect.Effect<Set<string>, never> =>
	Effect.gen(function* () {
		if (!client || !network) {
			return (new Set<string>());
		}

		return (yield* Effect.tryPromise({
			try: async () => {
				const defaultConfig = getDefaultResolverConfig(client);
				const resolver = new AnchorLib.Resolver(defaultConfig);

				// List tokens without explicit casting/annotation
				const tokens = await resolver.listTokens();

				const result = Schema.decodeUnknownEither(ResolverTokensSchema)(tokens);
				const tokenSet = new Set<string>();

				if (Either.isRight(result)) {
					for (const entry of result.right) {
						tokenSet.add(entry.token);
					}
				}

				return (tokenSet);
			},
			catch: (error) => {
				secureLogger.warn('useResolverTokens: failed to list resolver tokens', error);
				return (error);
			}
		}).pipe(
			Effect.catchAll(() => Effect.succeed(new Set<string>()))
		));
	});

// ─────────────────────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────────────────────

export const useResolverTokens = (
	client: UserClient | null,
	network: 'test' | 'main' | null
) => {
	const queryKey = queryKeys.resolverTokens({ network });

	const query = useQuery<Set<string>>({
		queryKey,
		queryFn: effectQueryFn(
			() => fetchResolverTokensEffect(client, network),
			{ operation: 'resolverTokens' }
		),
		enabled: Boolean(client && network),
		staleTime: 60_000, // 1 minute
		gcTime: 5 * 60_000 // 5 minutes
	});

	return ({
		resolverSupportedTokens: query.data ?? emptySetOfStrings,
		isLoading: query.isLoading,
		isFetching: query.isFetching,
		error: query.error,
		refetch: query.refetch
	});
};
