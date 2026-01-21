
import { Schema } from 'effect';
import { create } from 'zustand';

export const TokenIdSchema = Schema.String;
export type TokenId = Schema.Schema.Type<typeof TokenIdSchema>;

export const TokenAddressSchema = Schema.String;
export type TokenAddress = Schema.Schema.Type<typeof TokenAddressSchema>;

export const TokenSymbolSchema = Schema.String.pipe(Schema.minLength(1), Schema.maxLength(10));
export type TokenSymbol = Schema.Schema.Type<typeof TokenSymbolSchema>;

export const TokenSchema = Schema.Struct({
	id: TokenIdSchema,
	address: TokenAddressSchema,
	symbol: TokenSymbolSchema,
	name: Schema.String,
	decimals: Schema.Number.pipe(Schema.int(), Schema.between(0, 18)),
	logoUri: Schema.optional(Schema.String), // Note: Schema.String is enough for URL if not strictly needed
	networkId: Schema.String,
	isNative: Schema.optional(Schema.Boolean),
	isVerified: Schema.optional(Schema.Boolean)
});
export type Token = Schema.Schema.Type<typeof TokenSchema>;

export const TokenBalanceSchema = Schema.Struct({
	tokenId: TokenIdSchema,
	balance: Schema.String,
	balanceInUSD: Schema.optional(Schema.Number),
	formattedBalance: Schema.optional(Schema.String)
});
export type TokenBalance = Schema.Schema.Type<typeof TokenBalanceSchema>;

export interface TokensState {
	tokens: Token[];
	balances: { [key: TokenId]: TokenBalance };
	favorites: TokenId[];
	isLoading: boolean;
	error: string | null;
	setTokens: (tokens: Token[]) => void;
	setBalances: (balances: { [key: TokenId]: TokenBalance }) => void;
	addFavorite: (tokenId: TokenId) => void;
	removeFavorite: (tokenId: TokenId) => void;
	setLoading: (isLoading: boolean) => void;
	setError: (error: string | null) => void;
}

export const useTokensStore = create<TokensState>((set) => ({
	tokens: [],
	balances: {},
	favorites: [],
	isLoading: false,
	error: null,

	setTokens: (tokens) => set({ tokens }),
	setBalances: (balances) => set({ balances }),
	addFavorite: (tokenId) =>
		set((state) => ({
			favorites: [...state.favorites, tokenId]
		})),
	removeFavorite: (tokenId) =>
		set((state) => ({
			favorites: state.favorites.filter((id) => id !== tokenId)
		})),
	setLoading: (isLoading) => set({ isLoading }),
	setError: (error) => set({ error })
}));

