import maticIconUrl from 'cryptocurrency-icons/svg/color/matic.svg?url';
import avaxIconUrl from 'cryptocurrency-icons/svg/color/avax.svg?url';

export type NetworkIconKey = 'keeta' | 'base' | 'ethereum' | 'polygon' | 'avalanche' | 'arbitrum' | 'solana' | 'bitcoin' | 'tron';

interface NetworkIcons {
	keeta: string;
	base: string;
	ethereum: string;
	polygon: string;
	avalanche: string;
	arbitrum: string;
	solana: string;
	bitcoin: string;
	tron: string;
}

const NETWORK_ICONS_INTERNAL: NetworkIcons = {
	keeta: new URL('../../../../icons/keeta-logo.jpg', import.meta.url).href,
	base: new URL('../../../../icons/base-network-logo.png', import.meta.url).href,
	ethereum: new URL('../../../../icons/ethereum-logo.png', import.meta.url).href,
	polygon: maticIconUrl,
	avalanche: avaxIconUrl,
	arbitrum: new URL('../../../../icons/arbitrum-logo.svg', import.meta.url).href,
	solana: new URL('../../../../icons/solana-logo.svg', import.meta.url).href,
	bitcoin: new URL('../../../../icons/bitcoin-logo.svg', import.meta.url).href,
	tron: new URL('../../../../icons/tron-logo.svg', import.meta.url).href
};

export const NETWORK_ICONS = NETWORK_ICONS_INTERNAL;

const isNetworkIconKey = (value: string): value is NetworkIconKey => {
	const keys: string[] = ['keeta', 'base', 'ethereum', 'polygon', 'avalanche', 'arbitrum', 'solana', 'bitcoin', 'tron'];
	return (keys.includes(value));
};

export function getNetworkIconUrl(network: string): string | undefined {
	const key = network.toLowerCase();
	if (isNetworkIconKey(key)) {
		return (NETWORK_ICONS[key]);
	}
	return (undefined);
}
