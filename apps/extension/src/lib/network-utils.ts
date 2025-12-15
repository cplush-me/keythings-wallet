import {
	mapNetworkToSDK as mapNetworkToSDKCore,
	type KeetaSdkNetwork,
	type KeetaNetworkName
} from '@keetanetwork/wallet-core';

/**
 * Map wallet-supported network to SDK network type.
 * The wallet only supports 'test' and 'main', which map directly.
 */
export function mapNetworkToSDK(network: KeetaNetworkName): KeetaSdkNetwork {
	return (mapNetworkToSDKCore(network));
}
