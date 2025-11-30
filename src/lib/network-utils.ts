import type { Networks as KeetaSdkNetwork } from '@keetanetwork/keetanet-client/config';
import type { KeetaNetworkName } from './wallet-provider';

/**
 * Map wallet-supported network to SDK network type.
 * The wallet only supports 'test' and 'main', which map directly.
 */
export function mapNetworkToSDK(network: KeetaNetworkName): KeetaSdkNetwork {
  switch (network) {
    case 'main':
      return('main');
    case 'test':
    default:
      return('test');
  }
}
