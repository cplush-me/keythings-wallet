/**
 * Centralized asset URL exports
 *
 * This module consolidates all asset URL constants that were previously
 * duplicated across multiple popup files.
 */

import btcIconUrl from 'cryptocurrency-icons/svg/color/btc.svg?url';
import daiIconUrl from 'cryptocurrency-icons/svg/color/dai.svg?url';
import ethIconUrl from 'cryptocurrency-icons/svg/color/eth.svg?url';
import eurIconUrl from 'cryptocurrency-icons/svg/color/eur.svg?url';
import maticIconUrl from 'cryptocurrency-icons/svg/color/matic.svg?url';
import solIconUrl from 'cryptocurrency-icons/svg/color/sol.svg?url';
import trxIconUrl from 'cryptocurrency-icons/svg/color/trx.svg?url';
import usdcIconUrl from 'cryptocurrency-icons/svg/color/usdc.svg?url';
import usdtIconUrl from 'cryptocurrency-icons/svg/color/usdt.svg?url';
import avaxIconUrl from 'cryptocurrency-icons/svg/color/avax.svg?url';
import { NETWORK_ICONS } from '~/lib/network-icons';

// Custom icons
const pyusdIconUrl = new URL('../../../../../icons/pyusd-logo.svg', import.meta.url).href;

export { NETWORK_ICONS, getNetworkIconUrl } from '~/lib/network-icons';
export type { NetworkIconKey } from '~/lib/network-icons';

// Processing animation used across many screens
export const PROCESSING_ANIMATION_URL = new URL(
	'../../../../../icons/processing-animation.mp4',
	import.meta.url
).href;

const CRYPTO_ICON_MAP: { [key: string]: string } = {
	KTA: NETWORK_ICONS.keeta,
	BTC: btcIconUrl,
	WBTC: btcIconUrl,
	CBBTC: btcIconUrl,
	ETH: ethIconUrl,
	WETH: ethIconUrl,
	USDC: usdcIconUrl,
	USDT: usdtIconUrl,
	DAI: daiIconUrl,
	SOL: solIconUrl,
	TRX: trxIconUrl,
	MATIC: maticIconUrl,
	POL: maticIconUrl,
	AVAX: avaxIconUrl,
	EUR: eurIconUrl,
	EURC: eurIconUrl,
	PYUSD: pyusdIconUrl
};

const normalizeCryptoSymbol = (symbol: string): string => {
	const trimmed = symbol.trim().toUpperCase();
	if (!trimmed) {
		return ('');
	}
	return (trimmed.replace(/[^A-Z0-9]/g, ''));
};

export function getCryptoIconUrl(symbol: string): string | undefined {
	const normalized = normalizeCryptoSymbol(symbol);
	if (!normalized) {
		return (undefined);
	}
	return (CRYPTO_ICON_MAP[normalized]);
}
