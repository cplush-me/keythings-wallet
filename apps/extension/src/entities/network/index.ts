import { z } from 'zod';

export const NetworkIdSchema = z.string();
export type NetworkId = z.infer<typeof NetworkIdSchema>;

export const NetworkNameSchema = z.string();
export type NetworkName = z.infer<typeof NetworkNameSchema>;

export const NetworkTypeSchema = z.enum(['mainnet', 'testnet', 'devnet']);
export type NetworkType = z.infer<typeof NetworkTypeSchema>;

export const NetworkStatusSchema = z.enum(['connected', 'disconnected', 'connecting', 'error']);
export type NetworkStatus = z.infer<typeof NetworkStatusSchema>;

export interface Network {
	id: NetworkId;
	name: NetworkName;
	type: NetworkType;
	rpcUrl: string;
	explorerUrl: string;
	status: NetworkStatus;
	chainId: number;
	nativeCurrency: {
		symbol: string;
		decimals: number;
		name: string;
	};
}

export interface NetworkState {
	currentNetwork: Network | null;
	networks: Network[];
}

export const NETWORK_INITIAL_STATE: NetworkState = {
	currentNetwork: null,
	networks: []
};
