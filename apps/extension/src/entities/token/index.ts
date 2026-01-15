/* eslint-disable @typescript-eslint/no-deprecated */
import { z } from 'zod';

export const TokenIdSchema = z.string();
export type TokenId = z.infer<typeof TokenIdSchema>;

export const TokenAddressSchema = z.string();
export type TokenAddress = z.infer<typeof TokenAddressSchema>;

export const TokenSymbolSchema = z.string().min(1).max(10);
export type TokenSymbol = z.infer<typeof TokenSymbolSchema>;

export const TokenNameSchema = z.string().min(1).max(100);
export type TokenName = z.infer<typeof TokenNameSchema>;

export const TokenLogoUriSchema = z.string().url().optional();
export type TokenLogoUri = z.infer<typeof TokenLogoUriSchema>;

export const TokenSchema = z.object({
	id: TokenIdSchema,
	address: TokenAddressSchema,
	symbol: TokenSymbolSchema,
	name: TokenNameSchema,
	decimals: z.number().int().min(0).max(18),
	logoUri: TokenLogoUriSchema.optional(),
	networkId: z.string(),
	isNative: z.boolean().default(false),
	isVerified: z.boolean().default(false)
});
export type Token = z.infer<typeof TokenSchema>;

export const TokenBalanceSchema = z.object({
	tokenId: TokenIdSchema,
	balance: z.string(),
	balanceInUSD: z.number().optional(),
	formattedBalance: z.string().optional()
});
export type TokenBalance = z.infer<typeof TokenBalanceSchema>;

export interface TokenState {
	tokens: Token[];
	balances: { [key: TokenId]: TokenBalance };
	favorites: TokenId[];
}

export const TOKEN_INITIAL_STATE: TokenState = {
	tokens: [],
	balances: {},
	favorites: []
};
/* eslint-enable @typescript-eslint/no-deprecated */
