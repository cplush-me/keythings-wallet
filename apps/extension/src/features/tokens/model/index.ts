/* eslint-disable @typescript-eslint/no-deprecated */
import { z } from 'zod';
import { create } from 'zustand';

export const TokenIdSchema = z.string();
export type TokenId = z.infer<typeof TokenIdSchema>;

export const TokenAddressSchema = z.string();
export type TokenAddress = z.infer<typeof TokenAddressSchema>;

export const TokenSymbolSchema = z.string().min(1).max(10);
export type TokenSymbol = z.infer<typeof TokenSymbolSchema>;

export const TokenSchema = z.object({
	id: TokenIdSchema,
	address: TokenAddressSchema,
	symbol: TokenSymbolSchema,
	name: z.string(),
	decimals: z.number().int().min(0).max(18),
	logoUri: z.string().url().optional(),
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
/* eslint-enable @typescript-eslint/no-deprecated */
