import { FX, lib as AnchorLib, getDefaultResolverConfig } from '~/lib/platform/keeta-anchor';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import type { UserClient } from '~/lib/platform/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';

// Type helper for FX client token parameters
export type FxTokenInput = Parameters<typeof FX.Client.prototype.listPossibleConversions>[0]['from'];

// Type helper for FX client token parameters
// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
export const asFxToken = (token: string): FxTokenInput => token as unknown as FxTokenInput;

/**
 * Create an FX.Client with an optional custom resolver.
 * If resolverAddress is provided, the FX client will use a Resolver rooted at that address.
 */
export function createFxClient(
	client: UserClient,
	resolverAddress?: string | null
): InstanceType<typeof FX.Client> {
	if (resolverAddress?.trim()) {
		try {
			const resolverRootAccount = KeetaNet.lib.Account.fromPublicKeyString(resolverAddress.trim());
			const defaultConfig = getDefaultResolverConfig(client);

			const customResolver = new AnchorLib.Resolver({
				...defaultConfig,
				root: resolverRootAccount
			});
			return (new FX.Client(client, { resolver: customResolver }));
		} catch (error) {
			secureLogger.warn('Swap: failed to create custom resolver, falling back to default', error);
		}
	}
	return (new FX.Client(client));
}
