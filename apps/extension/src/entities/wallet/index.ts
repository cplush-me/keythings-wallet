import { Schema } from 'effect';

export const WalletIdSchema = Schema.String.pipe(Schema.minLength(1));
export type WalletId = Schema.Schema.Type<typeof WalletIdSchema>;

export const WalletNameSchema = Schema.String.pipe(Schema.minLength(1), Schema.maxLength(50));
export type WalletName = Schema.Schema.Type<typeof WalletNameSchema>;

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
