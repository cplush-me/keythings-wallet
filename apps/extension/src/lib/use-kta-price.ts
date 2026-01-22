/**
 * KTA Price Query Hook
 *
 * Demonstrates the TanStack Query + Effect HttpClient integration pattern.
 * The HTTP fetching is done via Effect, while caching is handled by TanStack Query.
 */

import { useQuery } from '@tanstack/react-query';
import type { Effect } from 'effect';
import { ManagedRuntime } from 'effect';
import { fetchKtaPriceWithCache, HttpClientServiceLive } from './http-client';

const httpRuntime = ManagedRuntime.make(HttpClientServiceLive);

async function runHttpEffect<A>(effect: Effect.Effect<A, unknown, never>): Promise<A | null> {
	try {
		return (await httpRuntime.runPromise(effect));
	} catch (error) {
		// eslint-disable-next-line no-console
		console.error('KTA price fetch error:', error);
		return (null);
	}
}

export function useKtaPriceQuery() {
	const queryKey = ['kta-price'];

	return (useQuery({
		queryKey,
		queryFn: async () => {
			const result = await runHttpEffect(fetchKtaPriceWithCache);
			if (!result) {
				throw (new Error('Failed to fetch KTA price'));
			}
			return ({
				price: result.price,
				change24h: result.change24h,
				lastUpdated: Date.now()
			});
		},
		staleTime: 5 * 60 * 1000,
		gcTime: 10 * 60 * 1000
	}));
}

export function useKtaPrice() {
	const query = useKtaPriceQuery();

	return ({
		data: query.data,
		isLoading: query.isLoading,
		isError: query.isError,
		error: query.error
	});
}
