/**
 * Effect HttpClient Module
 *
 * Provides a type-safe HTTP client using Effect Schema for response validation.
 */

import { Schema, Effect, Context, Layer, Either } from 'effect';
import { RequestError, ResponseError, type HttpClientError } from '@effect/platform/HttpClientError';
import type { TimeoutException } from 'effect/Cause';

const CoinGeckoMarketSchema = Schema.Struct({
	id: Schema.String,
	symbol: Schema.String,
	name: Schema.String,
	current_price: Schema.Number,
	price_change_percentage_24h: Schema.optional(Schema.Number),
	market_cap: Schema.optional(Schema.Number),
	total_volume: Schema.optional(Schema.Number),
	last_updated: Schema.String
});

const CoinGeckoMarketsResponseSchema = Schema.Array(CoinGeckoMarketSchema);

type CoinGeckoMarketResponse = Schema.Schema.Type<typeof CoinGeckoMarketSchema>;

export class HttpClientService extends Context.Tag('HttpClientService')<
	HttpClientService,
	{
		readonly fetchKtaPrice: () => Effect.Effect<{
			readonly price: number;
			readonly change24h: number;
		}, HttpClientError | TimeoutException>;
		readonly fetchKtaPriceExtended: () => Effect.Effect<{
			readonly usd: number;
			readonly usd_24h_change: number;
			readonly usd_24h_vol: number;
			readonly usd_market_cap: number;
			readonly lastUpdated: number;
		}, HttpClientError | TimeoutException>;
	}
>() {}

export { CoinGeckoMarketSchema, CoinGeckoMarketsResponseSchema };
export type { CoinGeckoMarketResponse };

const fetchKtaPriceImpl = Effect.gen(function* () {
	const url = new URL('https://api.coingecko.com/api/v3/coins/markets');
	url.searchParams.set('vs_currency', 'usd');
	url.searchParams.set('ids', 'keeta');
	url.searchParams.set('order', 'market_cap_desc');
	url.searchParams.set('per_page', '1');
	url.searchParams.set('page', '1');
	url.searchParams.set('sparkline', 'false');
	url.searchParams.set('price_change_percentage', '24h');

	const response = yield* Effect.tryPromise({
		try: () => fetch(url.toString(), { headers: { accept: 'application/json' } }),
		catch: (cause) =>
			new RequestError({
				request: null as unknown as import('@effect/platform').HttpClientRequest.HttpClientRequest,
				reason: 'Transport' as const,
				cause
			})
	});

	if (!response.ok) {
		return yield* Effect.fail(
			new ResponseError({
				request: null as unknown as import('@effect/platform').HttpClientRequest.HttpClientRequest,
				response: null as unknown as import('@effect/platform').HttpClientResponse.HttpClientResponse,
				reason: 'StatusCode' as const
			})
		);
	}

	const payload: unknown = yield* Effect.tryPromise({
		try: () => response.json(),
		catch: (cause) =>
			new ResponseError({
				request: null as unknown as import('@effect/platform').HttpClientRequest.HttpClientRequest,
				response: null as unknown as import('@effect/platform').HttpClientResponse.HttpClientResponse,
				reason: 'Decode' as const,
				cause
			})
	});

	const result = Schema.decodeUnknownEither(CoinGeckoMarketsResponseSchema)(payload);
	if (Either.isLeft(result)) {
		return yield* Effect.fail(
			new ResponseError({
				request: null as unknown as import('@effect/platform').HttpClientRequest.HttpClientRequest,
				response: null as unknown as import('@effect/platform').HttpClientResponse.HttpClientResponse,
				reason: 'Decode' as const
			})
		);
	}

	const data = result.right;
	const market = data[0];

	return {
		price: market.current_price,
		change24h: market.price_change_percentage_24h ?? 0
	};
}).pipe(Effect.timeout(30 * 1000));

const fetchKtaPriceExtendedImpl = Effect.gen(function* () {
	const url = new URL('https://api.coingecko.com/api/v3/coins/markets');
	url.searchParams.set('vs_currency', 'usd');
	url.searchParams.set('ids', 'keeta');
	url.searchParams.set('order', 'market_cap_desc');
	url.searchParams.set('per_page', '1');
	url.searchParams.set('page', '1');
	url.searchParams.set('sparkline', 'false');
	url.searchParams.set('price_change_percentage', '24h');

	const now = Date.now();

	const response = yield* Effect.tryPromise({
		try: () => fetch(url.toString(), { headers: { accept: 'application/json' } }),
		catch: (cause) =>
			new RequestError({
				request: null as unknown as import('@effect/platform').HttpClientRequest.HttpClientRequest,
				reason: 'Transport' as const,
				cause
			})
	});

	if (!response.ok) {
		return yield* Effect.fail(
			new ResponseError({
				request: null as unknown as import('@effect/platform').HttpClientRequest.HttpClientRequest,
				response: null as unknown as import('@effect/platform').HttpClientResponse.HttpClientResponse,
				reason: 'StatusCode' as const
			})
		);
	}

	const payload: unknown = yield* Effect.tryPromise({
		try: () => response.json(),
		catch: (cause) =>
			new ResponseError({
				request: null as unknown as import('@effect/platform').HttpClientRequest.HttpClientRequest,
				response: null as unknown as import('@effect/platform').HttpClientResponse.HttpClientResponse,
				reason: 'Decode' as const,
				cause
			})
	});

	const result = Schema.decodeUnknownEither(CoinGeckoMarketsResponseSchema)(payload);
	if (Either.isLeft(result)) {
		return yield* Effect.fail(
			new ResponseError({
				request: null as unknown as import('@effect/platform').HttpClientRequest.HttpClientRequest,
				response: null as unknown as import('@effect/platform').HttpClientResponse.HttpClientResponse,
				reason: 'Decode' as const
			})
		);
	}

	const data = result.right;
	const market = data[0];

	return {
		usd: market.current_price,
		usd_24h_change: market.price_change_percentage_24h ?? 0,
		usd_24h_vol: market.total_volume ?? 0,
		usd_market_cap: market.market_cap ?? 0,
		lastUpdated: now
	};
}).pipe(Effect.timeout(30 * 1000));

export { fetchKtaPriceImpl, fetchKtaPriceExtendedImpl };

export const fetchKtaPriceEffect = Effect.gen(function* () {
	const service = yield* HttpClientService;
	return yield* service.fetchKtaPrice();
});

export const fetchKtaPriceExtendedEffect = Effect.gen(function* () {
	const service = yield* HttpClientService;
	return yield* service.fetchKtaPriceExtended();
});

export const HttpClientServiceLive: Layer.Layer<HttpClientService, never> = Layer.effect(
	HttpClientService,
	Effect.gen(function* () {
		return {
			fetchKtaPrice: () => fetchKtaPriceImpl,
			fetchKtaPriceExtended: () => fetchKtaPriceExtendedImpl
		};
	})
);
