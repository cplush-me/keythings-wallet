import { Schema } from 'effect';

export const NetworkIdSchema = Schema.String;
export type NetworkId = Schema.Schema.Type<typeof NetworkIdSchema>;

export const NetworkNameSchema = Schema.String;
export type NetworkName = Schema.Schema.Type<typeof NetworkNameSchema>;

export const NetworkTypeSchema = Schema.Union(
	Schema.Literal('mainnet'),
	Schema.Literal('testnet'),
	Schema.Literal('devnet')
);
export type NetworkType = Schema.Schema.Type<typeof NetworkTypeSchema>;

export const NetworkStatusSchema = Schema.Union(
	Schema.Literal('connected'),
	Schema.Literal('disconnected'),
	Schema.Literal('connecting'),
	Schema.Literal('error')
);
export type NetworkStatus = Schema.Schema.Type<typeof NetworkStatusSchema>;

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
