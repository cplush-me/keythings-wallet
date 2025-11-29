import { z } from 'zod';

// z.number() already disallows infinite values in Zod v4+
const finiteNumberSchema = z.number();

export const CoinGeckoSimplePriceResponseSchema = z
  .object({
    keeta: z
      .object({
        usd: finiteNumberSchema,
        usd_24h_change: finiteNumberSchema.optional(),
        usd_24h_vol: finiteNumberSchema.optional(),
        usd_market_cap: finiteNumberSchema.optional()
      })
      .strict()
  })
  .strict();

export type CoinGeckoSimplePriceResponse = z.infer<typeof CoinGeckoSimplePriceResponseSchema>;
