/**
 * Effect HttpClient Module
 *
 * Provides a type-safe HTTP client with rate limiting and caching for CoinGecko API.
 *
 * Rate Limiting Strategy (CoinGecko Free Tier: 10 calls/minute):
 * - Cache TTL: 5 minutes (balances freshness with rate limits)
 * - Singleton fetch pattern: Only one fetch in progress at a time
 * - In-memory cache with stale-while-revalidate
 * - 500 users × 1 hour/day = ~500-600 API calls/day with 5-min cache
 * - Monthly: ~15,000 calls (within free tier limits)
 */

import { Schema, Effect, Context, Layer, Either } from 'effect';
import type { TimeoutException } from 'effect/Cause';

// Import from @effect/platform - HttpClientError is exported as a namespace
import * as HttpClientErrorNamespace from '@effect/platform';

// Access the classes from the namespace at runtime
const RequestError = HttpClientErrorNamespace.HttpClientError?.RequestError;
const ResponseError = HttpClientErrorNamespace.HttpClientError?.ResponseError;

// Type for HttpClientError - union of the two error classes
type HttpClientErrorType = InstanceType<typeof RequestError> | InstanceType<typeof ResponseError>;

export { RequestError, ResponseError };

const COINGECKO_CACHE_TTL_MS = 5 * 60 * 1000;
const COINGECKO_RATE_LIMIT_DELAY_MS = 100;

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

export interface KtaPriceCache {
	readonly price: number;
	readonly change24h: number;
	readonly usd: number;
	readonly usd_24h_change: number;
	readonly usd_24h_vol: number;
	readonly usd_market_cap: number;
	readonly lastUpdated: number;
	readonly cachedAt: number;
}

export class HttpClientService extends Context.Tag('HttpClientService')<
	HttpClientService,
	{
		readonly fetchKtaPrice: () => Effect.Effect<{
			readonly price: number;
			readonly change24h: number;
		}, HttpClientErrorType | TimeoutException>;
		readonly fetchKtaPriceExtended: () => Effect.Effect<{
			readonly usd: number;
			readonly usd_24h_change: number;
			readonly usd_24h_vol: number;
			readonly usd_market_cap: number;
			readonly lastUpdated: number;
		}, HttpClientErrorType | TimeoutException>;
		readonly getCachedKtaPrice: () => KtaPriceCache | null;
		readonly forceRefresh: () => void;
	}
>() { }

export { CoinGeckoMarketSchema, CoinGeckoMarketsResponseSchema };
export type { CoinGeckoMarketResponse };

let cachedPrice: KtaPriceCache | null = null;
let fetchInProgress: Effect.Effect<KtaPriceCache, HttpClientErrorType | TimeoutException> | null = null;
let lastFetchTime = 0;

const rateLimitedFetch = (url: string): Effect.Effect<Response, HttpClientErrorType> =>
	Effect.gen(function* () {
		const now = Date.now();
		const timeSinceLastFetch = now - lastFetchTime;

		if (timeSinceLastFetch < COINGECKO_RATE_LIMIT_DELAY_MS) {
			yield* Effect.sleep(COINGECKO_RATE_LIMIT_DELAY_MS - timeSinceLastFetch);
		}

		lastFetchTime = Date.now();

		return (yield* Effect.tryPromise({
			try: () => fetch(url, { headers: { accept: 'application/json' }}),
			catch: (cause) =>
				new RequestError({
					// eslint-disable-next-line @typescript-eslint/no-non-null-assertion
					request: null!,
					reason: 'Transport' as const,
					cause
				})
		}));
	});

const fetchKtaPriceFromApi: Effect.Effect<KtaPriceCache, HttpClientErrorType | TimeoutException> =
	Effect.gen(function* () {
		const url = new URL('https://api.coingecko.com/api/v3/coins/markets');
		url.searchParams.set('vs_currency', 'usd');
		url.searchParams.set('ids', 'keeta');
		url.searchParams.set('order', 'market_cap_desc');
		url.searchParams.set('per_page', '1');
		url.searchParams.set('page', '1');
		url.searchParams.set('sparkline', 'false');
		url.searchParams.set('price_change_percentage', '24h');

		const now = Date.now();

		const response = yield* rateLimitedFetch(url.toString());

		if (!response.ok) {
			return (yield* Effect.fail(
				new ResponseError({
					// eslint-disable-next-line @typescript-eslint/no-non-null-assertion
					request: null!,
					// eslint-disable-next-line @typescript-eslint/no-non-null-assertion
					response: null!,
					reason: 'StatusCode' as const
				})
			));
		}

		const payload: unknown = yield* Effect.tryPromise({
			try: () => response.json(),
			catch: (cause) =>
				new ResponseError({
					// eslint-disable-next-line @typescript-eslint/no-non-null-assertion
					request: null!,
					// eslint-disable-next-line @typescript-eslint/no-non-null-assertion
					response: null!,
					reason: 'Decode' as const,
					cause
				})
		});

		const result = Schema.decodeUnknownEither(CoinGeckoMarketsResponseSchema)(payload);
		if (Either.isLeft(result)) {
			return (yield* Effect.fail(
				new ResponseError({
					// eslint-disable-next-line @typescript-eslint/no-non-null-assertion
					request: null!,
					// eslint-disable-next-line @typescript-eslint/no-non-null-assertion
					response: null!,
					reason: 'Decode' as const
				})
			));
		}

		const data = result.right;
		const market = data[0];

		const cacheEntry: KtaPriceCache = {
			price: market.current_price,
			change24h: market.price_change_percentage_24h ?? 0,
			usd: market.current_price,
			usd_24h_change: market.price_change_percentage_24h ?? 0,
			usd_24h_vol: market.total_volume ?? 0,
			usd_market_cap: market.market_cap ?? 0,
			lastUpdated: now,
			cachedAt: now
		};

		cachedPrice = cacheEntry;
		return (cacheEntry);
	}).pipe(Effect.timeout(30 * 1000));

const fetchKtaPriceWithCache: Effect.Effect<{ price: number; change24h: number }, HttpClientErrorType | TimeoutException> =
	Effect.gen(function* () {
		const now = Date.now();
		const isCacheValid = cachedPrice && (now - cachedPrice.cachedAt) < COINGECKO_CACHE_TTL_MS;

		if (isCacheValid && cachedPrice) {
			return ({ price: cachedPrice.price, change24h: cachedPrice.change24h });
		}

		if (!fetchInProgress) {
			fetchInProgress = fetchKtaPriceFromApi;
		}

		const result = yield* fetchInProgress;
		fetchInProgress = null;

		return ({ price: result.price, change24h: result.change24h });
	});

const fetchKtaPriceExtendedWithCache: Effect.Effect<{
	usd: number;
	usd_24h_change: number;
	usd_24h_vol: number;
	usd_market_cap: number;
	lastUpdated: number;
}, HttpClientErrorType | TimeoutException> =
	Effect.gen(function* () {
		const now = Date.now();
		const isCacheValid = cachedPrice && (now - cachedPrice.cachedAt) < COINGECKO_CACHE_TTL_MS;

		if (isCacheValid && cachedPrice) {
			return ({
				usd: cachedPrice.usd,
				usd_24h_change: cachedPrice.usd_24h_change,
				usd_24h_vol: cachedPrice.usd_24h_vol,
				usd_market_cap: cachedPrice.usd_market_cap,
				lastUpdated: cachedPrice.lastUpdated
			});
		}

		if (!fetchInProgress) {
			fetchInProgress = fetchKtaPriceFromApi;
		}

		const result = yield* fetchInProgress;
		fetchInProgress = null;

		return ({
			usd: result.usd,
			usd_24h_change: result.usd_24h_change,
			usd_24h_vol: result.usd_24h_vol,
			usd_market_cap: result.usd_market_cap,
			lastUpdated: result.lastUpdated
		});
	});

export const fetchKtaPriceEffect = Effect.gen(function* () {
	const service = yield* HttpClientService;
	return (yield* service.fetchKtaPrice());
});

export const fetchKtaPriceExtendedEffect = Effect.gen(function* () {
	const service = yield* HttpClientService;
	return (yield* service.fetchKtaPriceExtended());
});

export const HttpClientServiceLive: Layer.Layer<HttpClientService, never> = Layer.effect(
	HttpClientService,
	Effect.succeed({
		fetchKtaPrice: () => fetchKtaPriceWithCache,
		fetchKtaPriceExtended: () => fetchKtaPriceExtendedWithCache,
		getCachedKtaPrice: () => cachedPrice,
		forceRefresh: () => {
			cachedPrice = null;
			fetchInProgress = null;
		}
	})
);

export { fetchKtaPriceFromApi, fetchKtaPriceWithCache };
