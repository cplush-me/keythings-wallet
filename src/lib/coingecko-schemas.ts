import { z } from 'zod';

const finiteNumberSchema = z.number().finite();

export const CoinGeckoSimplePriceResponseSchema = z
  .object({
    keeta: z
      .object({
        usd: finiteNumberSchema,
        usd_24h_change: finiteNumberSchema.optional(),
        usd_24h_vol: finiteNumberSchema.optional(),
        usd_market_cap: finiteNumberSchema.optional(),
      })
      .strict(),
  })
  .strict();

export type CoinGeckoSimplePriceResponse = z.infer<typeof CoinGeckoSimplePriceResponseSchema>;
