import { secureLogger } from '~/lib/secure-logger';
import { NETWORK_ICONS } from '~/lib/network-icons';

export type ExternalTokenMetadata = {
	symbol: string;
	name: string;
	decimals: number;
	iconUrl?: string;
};

// Map: ChainID -> AssetID (lowercase) -> Metadata
// Note: ChainID is the numeric part of the CAIP-2 or internal ID (e.g. '42161' for Arbitrum One)
const ANCHOR_TOKEN_REGISTRY: { [key: string]: { [key: string]: ExternalTokenMetadata }} = {
	// Ethereum (1)
	'1': {
		// USDC
		'0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': {
			symbol: 'USDC',
			name: 'USD Coin',
			decimals: 6
		},
		// PYUSD
		'0x6c3ea9036406852006290770bedfc107f1867ecd': {
			symbol: 'PYUSD',
			name: 'PayPal USD',
			decimals: 6
		}
	},
	// Arbitrum One (42161)
	'42161': {
		// Native USDC
		'0xaf88d065e77c8cc2239327c5edb3a432268e5831': {
			symbol: 'USDC',
			name: 'USD Coin',
			decimals: 6
		},
		// Bridged USDC (USDC.e) - frequent confusion point, adding for completeness
		'0xff970a61a04b1ca14834a43f5de4533ebddb5cc8': {
			symbol: 'USDC.e',
			name: 'Bridged USDC',
			decimals: 6
		},
		// USDT
		'0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9': {
			symbol: 'USDT',
			name: 'Tether USD',
			decimals: 6
		}
	},
	// Base (8453)
	'8453': {
		// USDbC (Bridged USDC)
		'0xd9aaec86b65d86f6a7b5b1b0c42ffa531710b6ca': {
			symbol: 'USDbC',
			name: 'Bridged USD Base Coin',
			decimals: 6
		},
		// Native USDC
		'0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': {
			symbol: 'USDC',
			name: 'USD Coin',
			decimals: 6
		},
		// PYUSD
		'0x733ebcc0d85590985288bf40497cb2c1730cf9bb': {
			symbol: 'PYUSD',
			name: 'PayPal USD',
			decimals: 6
		},
		// cbBTC
		'0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf': {
			symbol: 'cbBTC',
			name: 'Coinbase Wrapped BTC',
			decimals: 8,
			iconUrl: NETWORK_ICONS.bitcoin
		},
		// KTA (Keeta)
		'0xc0634090f2fe6c6d75e61be2b949464abb498973': {
			symbol: 'KTA',
			name: 'Keeta',
			decimals: 18,
			iconUrl: NETWORK_ICONS.keeta
		},
		// EURC
		'0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42': {
			symbol: 'EURC',
			name: 'EURC',
			decimals: 6
		}
	},
	// Polygon (137)
	'137': {
		// USDC (PoS)
		// The address shown in the user's screenshot was 0x3c499c5c3359?
		// But USDC (PoS) is 0x2791Bca1f2de4661ED88A30C99A7a922Aa846f30
		// And "Circle: USDC Token" (Bridged from ETH) is 0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359
		// The screenshot shows 0x3c499c...5c3359.
		// That matches 0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359 exactly (starts with 3c499c, ends with 5c3359)
		'0x3c499c542cef5e3811e1192ce70d8cc03d5c3359': {
			symbol: 'USDC',
			name: 'USD Coin',
			decimals: 6
		},
		// USDT
		'0xc2132d05d31c914a87c6611c10748aeb04b58e8f': {
			symbol: 'USDT',
			name: 'Tether USD',
			decimals: 6
		}
	},
	// Avalanche C-Chain (43114)
	'43114': {
		// USDC
		'0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e': {
			symbol: 'USDC',
			name: 'USD Coin',
			decimals: 6
		},
		// USDT
		'0x9702230a8ea53601f5cd2dc00fdbc13d4df4a8c7': {
			symbol: 'USDT',
			name: 'Tether USD',
			decimals: 6
		}
	},
	// Base Sepolia (84532)
	'84532': {
		// USDC
		'0x036cbd53842c5426634e7929541ec2318f3dcf7e': {
			symbol: 'USDC',
			name: 'USD Coin',
			decimals: 6
		},
		// EURC
		'0x3043acb0bcc8e9c3dfdbc5b23102fc81b4b97f45': {
			symbol: 'EURC',
			name: 'EURC',
			decimals: 6
		},
		// cbBTC
		'0xcbb7c0006f23900c38eb856149f799620fcb8a4a': {
			symbol: 'cbBTC',
			name: 'Coinbase Wrapped BTC',
			decimals: 8,
			iconUrl: NETWORK_ICONS.bitcoin
		}
	}
};

/**
 * Resolves token metadata for external chain assets.
 *
 * @param chainId The chain ID (e.g. '42161' for Arbitrum, '1' for Ethereum)
 * @param assetId The asset identifier (symbol or address)
 */
export const resolveAnchorToken = (chainId: string, assetId: string): ExternalTokenMetadata | null => {
	// If the assetId is clearly a symbol (no 0x prefix), return it as-is
	// This handles cases like 'USDT' or 'ETH' on mainnet if returned as such
	if (!assetId.startsWith('0x')) {
		const symbol = assetId.startsWith('$') ? assetId.slice(1) : assetId;
		return ({
			symbol,
			name: symbol,
			decimals: 18 // Default assumption, though typically unused for symbol-only lookups
		});
	}

	const chainTokens = ANCHOR_TOKEN_REGISTRY[chainId];
	if (!chainTokens) {
		return (null);
	}

	const normalizedId = assetId.toLowerCase();
	const token = chainTokens[normalizedId];

	if (!token) {
		secureLogger.debug(`[AnchorRegistry] Unknown token for chain ${chainId}: ${assetId}`);
		return (null);
	}

	return (token);
};
