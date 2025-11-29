import type { KeetaNetworkName } from './wallet-provider';

export type KeetaSdkNetwork = 'test' | 'main' | 'staging' | 'dev';

export function mapNetworkToSDK(network: KeetaNetworkName): KeetaSdkNetwork {
  switch (network) {
    case 'main':
      return('main');
    case 'test':
    default:
      return('test');
  }
}
