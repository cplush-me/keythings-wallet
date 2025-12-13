/**
 * Centralized asset URL exports
 *
 * This module consolidates all asset URL constants that were previously
 * duplicated across multiple popup files.
 */

// Processing animation used across many screens
export const PROCESSING_ANIMATION_URL = new URL(
    '../../../../../icons/processing-animation.mp4',
    import.meta.url
).href;

// Network icons
export const NETWORK_ICONS = {
    keeta: new URL('../../../../../icons/keeta-logo.jpg', import.meta.url).href,
    base: new URL('../../../../../icons/base-network-logo.png', import.meta.url).href,
    ethereum: new URL('../../../../../icons/ethereum-logo.png', import.meta.url).href,
} as const;

// Type for network keys
export type NetworkIconKey = keyof typeof NETWORK_ICONS;

/**
 * Get network icon URL by network type
 */
export function getNetworkIconUrl(network: string): string | undefined {
    const key = network.toLowerCase() as NetworkIconKey;
    return NETWORK_ICONS[key];
}
