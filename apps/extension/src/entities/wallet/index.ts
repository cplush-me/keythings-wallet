import { z } from 'zod';

export const WalletIdSchema = z.string().min(1);
export type WalletId = z.infer<typeof WalletIdSchema>;

export const WalletNameSchema = z.string().min(1).max(50);
export type WalletName = z.infer<typeof WalletNameSchema>;

export interface Wallet {
	id: WalletId;
	name: WalletName;
	createdAt: number;
	lastUsed: number;
}

export interface WalletState {
	currentWallet: Wallet | null;
	wallets: Wallet[];
}

export const WALLET_INITIAL_STATE: WalletState = {
	currentWallet: null,
	wallets: []
};
