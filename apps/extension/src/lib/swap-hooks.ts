import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Effect } from 'effect';
import type { UserClient } from '~/lib/platform/keetanet-client';
import type { FX } from '~/lib/platform/keeta-anchor';
import { effectQueryFn } from '~/lib/query-effect';
import { queryKeys } from '~/lib/query-keys';
import { secureLogger } from '~/lib/secure-logger';
import { getResolvers, type ResolverRecord } from '~/lib/resolvers';
import { getWalletSettings } from '~/lib/settings';
import { createFxClient, asFxToken } from '~/features/swap/model/swap-utils';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

type FxEstimate = NonNullable<Awaited<ReturnType<InstanceType<typeof FX.Client>['getEstimates']>>>[number];

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

const emptyResolvers: ResolverRecord[] = [];
const emptyStrings: string[] = [];

// ─────────────────────────────────────────────────────────────────────────────
// Resolvers Query
// ─────────────────────────────────────────────────────────────────────────────

export const useResolversQuery = (network: 'test' | 'main' | null) => {
	const queryKey = queryKeys.resolvers({ network });

	return (useQuery({
		queryKey,
		queryFn: effectQueryFn(
			() => Effect.tryPromise({
				try: () => getResolvers(),
				catch: (error) => {
					secureLogger.warn('useResolversQuery: failed to load resolvers', error);
					return (error);
				}
			}),
			{ operation: 'getResolvers' }
		),
		enabled: true, // Always load or rely on cache
		staleTime: 5 * 60_000, // 5 minutes
		initialData: emptyResolvers
	}));
};

// ─────────────────────────────────────────────────────────────────────────────
// Wallet Settings Query
// ─────────────────────────────────────────────────────────────────────────────

export const useWalletSettingsQuery = () => {
	const queryKey = queryKeys.walletSettings();

	return (useQuery({
		queryKey,
		queryFn: effectQueryFn(
			() => Effect.tryPromise({
				try: () => getWalletSettings(),
				catch: (error) => {
					secureLogger.warn('useWalletSettingsQuery: failed to load settings', error);
					return (error);
				}
			}),
			{ operation: 'getWalletSettings' }
		),
		staleTime: 60_000 // 1 minute
	}));
};

// ─────────────────────────────────────────────────────────────────────────────
// Possible Conversions Query
// ─────────────────────────────────────────────────────────────────────────────

export const usePossibleConversionsQuery = (
	client: UserClient | null,
	network: 'test' | 'main' | null,
	resolverAddress: string,
	fromTokenAddress: string | null
) => {
	const queryKey = queryKeys.possibleConversions({
		network,
		resolverAddress,
		fromToken: fromTokenAddress
	});

	return (useQuery({
		queryKey,
		queryFn: effectQueryFn(
			() => Effect.gen(function* () {
				if (!client || !fromTokenAddress) {return ([]);}

				const fxClient = createFxClient(client, resolverAddress);
				const result = yield* Effect.tryPromise({
					try: () => fxClient.listPossibleConversions({ from: asFxToken(fromTokenAddress) }),
					catch: (error) => {
						secureLogger.warn('usePossibleConversionsQuery: failed', error);
						return (error);
					}
				});

				if (!result || !Array.isArray(result.conversions)) {return ([]);}
				return (result.conversions);
			}),
			{ operation: 'listPossibleConversions' }
		),
		enabled: Boolean(client && fromTokenAddress),
		staleTime: 30_000,
		initialData: emptyStrings
	}));
};

// ─────────────────────────────────────────────────────────────────────────────
// Swap Estimate Query
// ─────────────────────────────────────────────────────────────────────────────

export type SwapEstimateParams = {
	client: UserClient | null;
	network: 'test' | 'main' | null;
	resolverAddress: string;
	fromTokenAddress: string | null;
	toTokenAddress: string | null;
	amount: bigint | null;
	amountString: string; // for key stability
};

export const useSwapEstimateQuery = ({
	client,
	network,
	resolverAddress,
	fromTokenAddress,
	toTokenAddress,
	amount,
	amountString
}: SwapEstimateParams): UseQueryResult<FxEstimate | null, Error> => {
	const queryKey = queryKeys.swapEstimate({
		network,
		resolverAddress,
		fromToken: fromTokenAddress,
		toToken: toTokenAddress,
		amount: amountString
	});

	return (useQuery({
		queryKey,
		queryFn: effectQueryFn(
			() => Effect.gen(function* () {
				if (!client || !fromTokenAddress || !toTokenAddress || !amount || amount <= 0n) {
					return (null);
				}

				const fxClient = createFxClient(client, resolverAddress);
				const conversionRequest = {
					from: asFxToken(fromTokenAddress),
					to: asFxToken(toTokenAddress),
					amount,
					affinity: 'from' as const
				};

				const estimates = yield* Effect.tryPromise({
					try: () => fxClient.getEstimates(conversionRequest),
					catch: (error) => {
						secureLogger.warn('useSwapEstimateQuery: failed', error);
						return (error);
					}
				});

				if (!estimates || estimates.length === 0) {return (null);}
				return (estimates[0]);
			}),
			{ operation: 'getSwapEstimates' }
		),
		enabled: Boolean(client && fromTokenAddress && toTokenAddress && amount && amount > 0n),
		staleTime: 10_000, // 10 seconds for quotes? Maybe less if volatile. 10s seems safe for "estimates".
		gcTime: 1 * 60_000,
		retry: false // Don't retry estimates too aggressively
	}));
};
