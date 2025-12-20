import maticIconUrl from 'cryptocurrency-icons/svg/color/matic.svg?url';
import avaxIconUrl from 'cryptocurrency-icons/svg/color/avax.svg?url';

export const NETWORK_ICONS = {
	keeta: new URL('../../../../icons/keeta-logo.jpg', import.meta.url).href,
	base: new URL('../../../../icons/base-network-logo.png', import.meta.url).href,
	ethereum: new URL('../../../../icons/ethereum-logo.png', import.meta.url).href,
	polygon: maticIconUrl,
	avalanche: avaxIconUrl,
	arbitrum: new URL('../../../../icons/arbitrum-logo.svg', import.meta.url).href,
	solana: new URL('../../../../icons/solana-logo.svg', import.meta.url).href,
	bitcoin: new URL('../../../../icons/bitcoin-logo.svg', import.meta.url).href,
	tron: new URL('../../../../icons/tron-logo.svg', import.meta.url).href
} as const;

export type NetworkIconKey = keyof typeof NETWORK_ICONS;

export function getNetworkIconUrl(network: string): string | undefined {
	const key = network.toLowerCase() as NetworkIconKey;
	return (NETWORK_ICONS[key]);
}
