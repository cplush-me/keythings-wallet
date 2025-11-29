/**
 * RPC Cache with TTL support for Keythings wallet
 * Provides specialized caching for read-only RPC methods to reduce network overhead
 */

import { LRUCache } from './LRUCache';

// Method-specific cache TTLs (in milliseconds)
export const RPC_CACHE_TTL = {
    'keeta_getBalance': 10000,       // 10s - balance changes frequently
    'keeta_getAllBalances': 10000,   // 10s - balance data
    'keeta_getNormalizedBalances': 10000,
    'keeta_getNetwork': 60000,       // 1min - rarely changes
    'keeta_chainId': 60000,          // 1min - constant per network
    'keeta_getBaseToken': 300000,    // 5min - constant per network
    'keeta_getKtaPrice': 30000,      // 30s - price data updates frequently
    'keeta_getAccountState': 15000,  // 15s - account state
    'keeta_getAccounts': 60000,      // 1min - rarely changes during session
    'keeta_isLocked': 5000          // 5s - lock state
} as const;

// Methods that are cacheable (read-only)
export const CACHEABLE_METHODS = new Set(Object.keys(RPC_CACHE_TTL));

/**
 * Specialized cache for RPC method results
 * Uses LRU eviction with per-method TTL configuration
 */
export class RPCCache {
    private caches: Map<string, LRUCache<string, unknown>>;

    constructor(maxSizePerMethod: number = 50) {
        this.caches = new Map();

        // Create a separate cache for each cacheable method
        CACHEABLE_METHODS.forEach(method => {
            const ttl = RPC_CACHE_TTL[method as keyof typeof RPC_CACHE_TTL];
            this.caches.set(method, new LRUCache({ max: maxSizePerMethod, ttlMs: ttl }));
        });
    }

    /**
     * Generate cache key from method and parameters
     */
    private getCacheKey(params?: unknown[]): string {
        return(JSON.stringify(params ?? []));
    }

    /**
     * Get cached result if available and not expired
     * @returns cached value or undefined if not found/expired
     */
    get(method: string, params?: unknown[]): unknown | undefined {
        if (!CACHEABLE_METHODS.has(method)) {
            return(undefined);
        }

        const cache = this.caches.get(method);
        if (!cache) {
            return(undefined);
        }

        const key = this.getCacheKey(params);
        return(cache.get(key));
    }

    /**
     * Store result in cache for the specified method
     */
    set(method: string, params: unknown[] | undefined, value: unknown): void {
        if (!CACHEABLE_METHODS.has(method)) {
            return;
        }

        const cache = this.caches.get(method);
        if (!cache) {
            return;
        }

        const key = this.getCacheKey(params);
        cache.set(key, value);
    }

    /**
     * Invalidate cache for a specific method or all methods
     * @param method - Optional method name, clears all if not provided
     */
    invalidate(method?: string): void {
        if (method && this.caches.has(method)) {
            this.caches.get(method)?.clear();
        } else if (!method) {
            // Clear all caches
            this.caches.forEach(cache => cache.clear());
        }
    }

    /**
     * Get cache statistics (useful for monitoring)
     */
    getStats(): { [key: string]: { size: number; ttl: number }} {
        const stats: { [key: string]: { size: number; ttl: number }} = {};

        this.caches.forEach((cache, method) => {
            stats[method] = {
                size: cache.size(),
                ttl: RPC_CACHE_TTL[method as keyof typeof RPC_CACHE_TTL] || 0
            };
        });

        return(stats);
    }
}
