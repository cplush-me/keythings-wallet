import type { KeetaSdkNetwork } from './keeta-sdk.js';

export type KeetaNetworkName = Extract<KeetaSdkNetwork, 'test' | 'main'>;

export function mapNetworkToSDK(network: KeetaNetworkName): KeetaSdkNetwork {
	switch (network) {
		case 'main':
			return('main');
		case 'test':
		default:
			return('test');
	}
}
