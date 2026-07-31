/**
 * React hooks for the token service. Split from token-service.ts so the pure
 * core stays importable from worker contexts (background, content scripts).
 */

import { useKeeta } from './keeta-provider';
import { useEffect, useState } from 'react';
import { normalizeAccountPublicKey } from './public-key-utils';
import {
	buildTokenCacheKey,
	processTokenMetadata,
	type TokenFieldType
} from './token-service';

/**
 * Hook for using token service in components
 */
export function useTokenService() {
	const { account, network, getTokenMetadata, client } = useKeeta();

	const accountPublicKey = normalizeAccountPublicKey(account) ?? '';
	const baseTokenAddress = normalizeAccountPublicKey(client?.baseToken) ?? '';

	return ({
		accountPublicKey,
		baseTokenAddress,
		network,
		getTokenMetadata,
		buildTokenCacheKey: (key: string) => buildTokenCacheKey(key, network)
	});
}

/**
 * React hook: returns base token metadata (decimalPlaces/fieldType/ticker) when available.
 * No hardcoded fallbacks; returns null if metadata cannot be resolved.
 */
export function useBaseTokenInfo(): { decimalPlaces: number; fieldType: TokenFieldType; ticker: string; currencyCode?: string } | null {
	const { baseTokenAddress, getTokenMetadata } = useTokenService();
	const [info, setInfo] = useState<{ decimalPlaces: number; fieldType: TokenFieldType; ticker: string; currencyCode?: string } | null>(null);

	useEffect(() => {
		let cancelled = false;
		const load = async () => {
			if (!baseTokenAddress) {
				setInfo(null);
				return;
			}
			try {
				const processed = await processTokenMetadata(
					baseTokenAddress,
					undefined,
					undefined,
					baseTokenAddress,
					getTokenMetadata
				);
				if (!cancelled) {
					setInfo({
						decimalPlaces: processed.decimalPlaces,
						fieldType: processed.fieldType,
						ticker: processed.ticker,
						currencyCode: processed.currencyCode
					});
				}
			} catch {
				if (!cancelled) { setInfo(null); }
			}
		};
		void load();
		return (() => { cancelled = true; });
	}, [baseTokenAddress, getTokenMetadata]);

	return (info);
}
