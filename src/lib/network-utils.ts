import type { KeetaSdkNetwork as WalletSdkNetwork } from './wallet-provider';
import type { KeetaSdkNetwork } from '@keetanetwork/wallet-core';

// Re-export the full SDK network type for consumers that need staging/dev
export type { KeetaSdkNetwork };

/**
 * Map wallet-supported network to SDK network type.
 * The wallet only supports 'test' and 'main', which map directly.
 */
export function mapNetworkToSDK(network: WalletSdkNetwork): KeetaSdkNetwork {
  switch (network) {
    case 'main':
      return('main');
    case 'test':
    default:
      return('test');
  }
}
