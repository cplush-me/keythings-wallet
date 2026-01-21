/* eslint-disable @typescript-eslint/no-deprecated */
import { Schema } from 'effect';

export const TokenIdSchema = Schema.String;
export type TokenId = Schema.Schema.Type<typeof TokenIdSchema>;

export const TokenAddressSchema = Schema.String;
export type TokenAddress = Schema.Schema.Type<typeof TokenAddressSchema>;

export const TokenSymbolSchema = Schema.String.pipe(Schema.minLength(1), Schema.maxLength(10));
export type TokenSymbol = Schema.Schema.Type<typeof TokenSymbolSchema>;

export const TokenNameSchema = Schema.String.pipe(Schema.minLength(1), Schema.maxLength(100));
export type TokenName = Schema.Schema.Type<typeof TokenNameSchema>;

export const TokenLogoUriSchema = Schema.String;
export type TokenLogoUri = Schema.Schema.Type<typeof TokenLogoUriSchema>;

export const TokenSchema = Schema.Struct({
	id: TokenIdSchema,
	address: TokenAddressSchema,
	symbol: TokenSymbolSchema,
	name: TokenNameSchema,
	decimals: Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(0), Schema.lessThanOrEqualTo(18)),
	logoUri: Schema.optional(TokenLogoUriSchema),
	networkId: Schema.String,
	isNative: Schema.Boolean,
	isVerified: Schema.Boolean
});
export type Token = Schema.Schema.Type<typeof TokenSchema>;

export const TokenBalanceSchema = Schema.Struct({
	tokenId: TokenIdSchema,
	balance: Schema.String,
	balanceInUSD: Schema.optional(Schema.Number),
	formattedBalance: Schema.optional(Schema.String)
});
export type TokenBalance = Schema.Schema.Type<typeof TokenBalanceSchema>;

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
