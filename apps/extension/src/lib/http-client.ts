/**
 * Effect HttpClient Module
 *
 * Provides a type-safe HTTP client using @effect/platform/HttpClient.
 * Integrates with Effect Schema for response validation.
 */

import { Schema, Effect, Context, Layer, Either } from 'effect';
import { RequestError, ResponseError, type HttpClientError } from '@effect/platform/HttpClientError';
import type { TimeoutException } from 'effect/Cause';

const CoinGeckoPriceResponseSchema = Schema.Struct({
	usd: Schema.Number,
	usd_24h_change: Schema.optional(Schema.Number),
	usd_24h_vol: Schema.optional(Schema.Number),
	usd_market_cap: Schema.optional(Schema.Number)
});

const CoinGeckoSimplePriceSchema = Schema.Struct({
	keeta: CoinGeckoPriceResponseSchema
});

type CoinGeckoResponse = Schema.Schema.Type<typeof CoinGeckoSimplePriceSchema>;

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

export { CoinGeckoSimplePriceSchema };
export type { CoinGeckoResponse };

const fetchKtaPriceImpl = Effect.gen(function* () {
	const url = new URL('https://api.coingecko.com/api/v3/simple/price');
	url.searchParams.set('ids', 'keeta');
	url.searchParams.set('vs_currencies', 'usd');
	url.searchParams.set('include_24h_change', 'true');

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

	const result = Schema.decodeUnknownEither(CoinGeckoSimplePriceSchema)(payload);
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

	return {
		price: data.keeta.usd,
		change24h: data.keeta.usd_24h_change ?? 0
	};
}).pipe(Effect.timeout(30 * 1000));

const fetchKtaPriceExtendedImpl = Effect.gen(function* () {
	const url = new URL('https://api.coingecko.com/api/v3/simple/price');
	url.searchParams.set('ids', 'keeta');
	url.searchParams.set('vs_currencies', 'usd');
	url.searchParams.set('include_24h_change', 'true');
	url.searchParams.set('include_24h_vol', 'true');
	url.searchParams.set('include_market_cap', 'true');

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

	const result = Schema.decodeUnknownEither(CoinGeckoSimplePriceSchema)(payload);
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

	return {
		usd: data.keeta.usd,
		usd_24h_change: data.keeta.usd_24h_change ?? 0,
		usd_24h_vol: data.keeta.usd_24h_vol ?? 0,
		usd_market_cap: data.keeta.usd_market_cap ?? 0,
		lastUpdated: now
	};
}).pipe(Effect.timeout(30 * 1000));

export const fetchKtaPriceEffect = Effect.provideService(fetchKtaPriceImpl, HttpClientService, {
	fetchKtaPrice: () => fetchKtaPriceImpl,
	fetchKtaPriceExtended: () => fetchKtaPriceExtendedImpl
});

export const fetchKtaPriceExtendedEffect = Effect.provideService(fetchKtaPriceExtendedImpl, HttpClientService, {
	fetchKtaPrice: () => fetchKtaPriceImpl,
	fetchKtaPriceExtended: () => fetchKtaPriceExtendedImpl
});

export const HttpClientServiceLive = Layer.succeed(HttpClientService, {
	fetchKtaPrice: () => fetchKtaPriceImpl,
	fetchKtaPriceExtended: () => fetchKtaPriceExtendedImpl
});
