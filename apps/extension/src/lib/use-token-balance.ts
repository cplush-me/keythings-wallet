/**
 * Token Balance Hook
 * Provides consistent token balance and amount formatting across components
 * Single source of truth for token display logic
 */

import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Schema, Either, Data, Effect } from 'effect';
import { formatTokenAmountWithCommas } from './keeta-amount-utils';
import { useKeeta } from './keeta-provider';
import type { NormalizedBalance } from './keeta-provider';
import type { TokenFieldType } from './token-service';
import { secureLogger } from './secure-logger';
import { effectQueryFn } from './query-effect';
import { queryKeys } from './query-keys';
import { useUserClient } from './use-user-client';
import { shallow } from 'zustand/vanilla/shallow';

export interface TokenBalanceInfo {
	amount: bigint;
	decimalPlaces: number;
	fieldType: TokenFieldType;
	ticker: string;
}

export const TOKEN_BALANCES_STALE_MS = 5 * 1000;

export class TokenBalancesQueryError extends Data.TaggedError('TokenBalancesQueryError')<{
	operation: 'fetch' | 'parse';
}> { }

const NormalizedBalanceSchema = Schema.Struct({
	token: Schema.String.pipe(Schema.minLength(1)),
	balance: Schema.Any, // SDK returns native bigint, not string
	metadata: Schema.optional(Schema.String),
	tokenAccount: Schema.optional(Schema.Any),
	raw: Schema.Record({ key: Schema.String, value: Schema.Unknown })
});

const NormalizedBalancesSchema = Schema.Array(NormalizedBalanceSchema);

const fetchTokenBalancesEffect = (
	allBalances: () => Promise<NormalizedBalance[]>
): Effect.Effect<NormalizedBalance[], TokenBalancesQueryError> =>
	Effect.tryPromise({
		try: allBalances,
		catch: () => new TokenBalancesQueryError({ operation: 'fetch' })
	}).pipe(Effect.flatMap((balances) => {
		const result = Schema.decodeUnknownEither(NormalizedBalancesSchema)(balances);
		if (Either.isLeft(result)) {
			return (Effect.fail(new TokenBalancesQueryError({ operation: 'parse' })));
		}

		// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
		return (Effect.succeed(result.right as NormalizedBalance[]));
	}));

export type UseTokenBalancesQueryOptions = {
	enabled?: boolean;
};

export function useTokenBalancesQuery(options: UseTokenBalancesQueryOptions = {}) {
	const { accountAddress, network } = useUserClient();
	const { allBalances, client } = useKeeta(state => ({ allBalances: state.allBalances, client: state.client }), shallow);
	const queryKey = useMemo(
		() => queryKeys.tokenBalances({ network, accountAddress }),
		[accountAddress, network]
	);
	const isEnabled = Boolean(options.enabled !== false && accountAddress && allBalances && client);

	return (useQuery({
		queryKey,
		queryFn: effectQueryFn(() => {
			if (!allBalances) {
				return (Effect.succeed<NormalizedBalance[]>([]));
			}

			return (fetchTokenBalancesEffect(allBalances));
		}, { operation: 'tokenBalances' }),
		enabled: isEnabled,
		staleTime: TOKEN_BALANCES_STALE_MS
	}));
}

/**
 * Hook for formatting token balances consistently
 * Use this hook in any component that needs to display token amounts
 */
export function useTokenBalance() {
	/**
   * Format a token balance/amount for display
   * @param amount - Raw bigint amount from blockchain
   * @param decimalPlaces - Number of decimal places
   * @param fieldType - 'decimalPlaces' or 'decimalPlaces'
   * @param ticker - Token ticker/symbol (optional, for logging purposes)
   * @returns Formatted string with commas and proper decimal handling
   */
	const formatBalance = useCallback((
		amount: bigint,
		decimalPlaces: number = 0,
		_ignoreFieldType: TokenFieldType = 'decimalPlaces',
		ticker?: string
	): string => {
		try {
			return (formatTokenAmountWithCommas(amount, decimalPlaces));
		} catch (error) {
			secureLogger.warn(
				`Failed to format token balance${ticker ? ` for ${ticker}` : ''}`,
				error
			);
			return ('0');
		}
	}, []);

	/**
   * Format a token balance using TokenBalanceInfo object
   * @param info - Token balance information
   * @returns Formatted string with commas and proper decimal handling
   */
	const formatBalanceFromInfo = useCallback((info: TokenBalanceInfo): string => {
		return (formatBalance(info.amount, info.decimalPlaces, info.fieldType, info.ticker));
	}, [formatBalance]);

	return ({
		formatBalance,
		formatBalanceFromInfo
	});
}

