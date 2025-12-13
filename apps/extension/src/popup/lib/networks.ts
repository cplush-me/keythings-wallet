/**
 * Centralized network configuration
 *
 * This module provides a single source of truth for network definitions
 * used across the popup UI.
 */

import { NETWORK_ICONS, type NetworkIconKey } from './assets';

export interface NetworkOption {
    value: NetworkIconKey;
    label: string;
    icon: string;
}

/**
 * Canonical list of supported networks with their display configuration
 */
export const NETWORK_OPTIONS: readonly NetworkOption[] = [
    { value: 'keeta', label: 'Keeta', icon: NETWORK_ICONS.keeta },
    { value: 'base', label: 'Base', icon: NETWORK_ICONS.base },
    { value: 'ethereum', label: 'Ethereum', icon: NETWORK_ICONS.ethereum },
] as const;

/**
 * Get network option by value
 */
export function getNetworkOption(value: string): NetworkOption | undefined {
    return NETWORK_OPTIONS.find(
        (opt) => opt.value.toLowerCase() === value.toLowerCase()
    );
}

/**
 * Get network label by value
 */
export function getNetworkLabel(value: string): string {
    return getNetworkOption(value)?.label ?? value;
}
