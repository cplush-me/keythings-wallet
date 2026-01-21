import { Schema } from 'effect';

export const CoinGeckoSimplePriceResponseSchema = Schema.Struct({
	keeta: Schema.Struct({
		usd: Schema.Number,
		usd_24h_change: Schema.optional(Schema.Number),
		usd_24h_vol: Schema.optional(Schema.Number),
		usd_market_cap: Schema.optional(Schema.Number)
	})
});

export type CoinGeckoSimplePriceResponse = Schema.Schema.Type<typeof CoinGeckoSimplePriceResponseSchema>;
