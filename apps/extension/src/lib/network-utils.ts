import {
	mapNetworkToSDK as mapNetworkToSDKCore,
	type KeetaSdkNetwork,
	type KeetaNetworkName
} from '@keetanetwork/wallet-core';

import { UserClient } from './platform/keetanet-client';
import { getDefaultResolverConfig } from './platform/keeta-anchor';

/**
 * Map wallet-supported network to SDK network type.
 * The wallet only supports 'test' and 'main', which map directly.
 */
export function mapNetworkToSDK(network: KeetaNetworkName): KeetaSdkNetwork {
	return (mapNetworkToSDKCore(network));
}

/**
 * Resolve trustedCAs for a given network to ensure client connectivity.
 */
export function getNetworkTrustedCAs(network: KeetaNetworkName): string[] | undefined {
	try {
		const sdkNetwork = mapNetworkToSDK(network);
		// Create a minimal client to extract network configuration
		// @ts-expect-error - null account is used for temporary config extraction
		const tempClient = UserClient.fromNetwork(sdkNetwork, null);
		const config = getDefaultResolverConfig(tempClient);      		if (config && 'trustedCAs' in config && Array.isArray(config.trustedCAs)) {
			return (config.trustedCAs);
		}
	} catch {
		// Ignore errors during preresolution
	}
	return (undefined);
}
