import { describe, it, expect, beforeEach } from 'vitest';
import { RPCCache, CACHEABLE_METHODS, RPC_CACHE_TTL } from '../../apps/extension/src/lib/cache/rpc-cache';

describe('RPCCache', () => {
    let cache: RPCCache;

    beforeEach(() => {
        cache = new RPCCache();
    });

    describe('cacheability', () => {
        it('should define cacheable methods', () => {
            expect(CACHEABLE_METHODS.has('keeta_getBalance')).toBe(true);
            expect(CACHEABLE_METHODS.has('keeta_getAllBalances')).toBe(true);
            expect(CACHEABLE_METHODS.has('keeta_getNetwork')).toBe(true);
            expect(CACHEABLE_METHODS.has('keeta_chainId')).toBe(true);
        });

        it('should not cache non-cacheable methods', () => {
            const method = 'keeta_signMessage';
            const params = ['test message'];
            const value = { signature: '0xabc...' };

            cache.set(method, params, value);
            const result = cache.get(method, params);

            expect(result).toBeUndefined();
        });

        it('should cache cacheable methods', () => {
            const method = 'keeta_getBalance';
            const params = ['0x123...'];
            const value = { balance: '1000000' };

            cache.set(method, params, value);
            const result = cache.get(method, params);

            expect(result).toEqual(value);
        });
    });

    describe('cache hit/miss behavior', () => {
        it('should return undefined for cache miss', () => {
            const result = cache.get('keeta_getBalance', ['0x123...']);
            expect(result).toBeUndefined();
        });

        it('should return cached value for cache hit', () => {
            const method = 'keeta_getBalance';
            const params = ['0x123...'];
            const value = { balance: '1000000' };

            cache.set(method, params, value);
            const result = cache.get(method, params);

            expect(result).toEqual(value);
        });

        it('should differentiate between different params', () => {
            const method = 'keeta_getBalance';
            const payload1 = { balance: '1000000' };
            const payload2 = { balance: '2000000' };

            cache.set(method, ['0x123...'], payload1);
            cache.set(method, ['0x456...'], payload2);

            expect(cache.get(method, ['0x123...'])).toEqual(payload1);
            expect(cache.get(method, ['0x456...'])).toEqual(payload2);
        });

        it('should handle undefined params', () => {
            const method = 'keeta_getNetwork';
            const value = { network: 'mainnet' };

            cache.set(method, undefined, value);
            const result = cache.get(method, undefined);

            expect(result).toEqual(value);
        });

        it('should handle empty array params', () => {
            const method = 'keeta_getNetwork';
            const value = { network: 'mainnet' };

            cache.set(method, [], value);
            const result = cache.get(method, []);

            expect(result).toEqual(value);
        });
    });

    describe('TTL configuration', () => {
        it('should have correct TTL values configured', () => {
            expect(RPC_CACHE_TTL.keeta_getBalance).toBe(10000);  // 10s
            expect(RPC_CACHE_TTL.keeta_getNetwork).toBe(60000);  // 1min
            expect(RPC_CACHE_TTL.keeta_getBaseToken).toBe(300000); // 5min
            expect(RPC_CACHE_TTL.keeta_getKtaPrice).toBe(30000);  // 30s
        });

        it('should have different TTLs for different methods', () => {
            const stats = cache.getStats();

            expect(stats.keeta_getBalance.ttl).not.toBe(stats.keeta_getNetwork.ttl);
            expect(stats.keeta_getKtaPrice.ttl).not.toBe(stats.keeta_getBaseToken.ttl);
        });
    });

    describe('invalidation', () => {
        beforeEach(() => {
            cache.set('keeta_getBalance', ['0x123...'], { balance: '1000000' });
            cache.set('keeta_getAllBalances', [], { balances: [] });
            cache.set('keeta_getNetwork', [], { network: 'mainnet' });
        });

        it('should invalidate specific method', () => {
            cache.invalidate('keeta_getBalance');

            expect(cache.get('keeta_getBalance', ['0x123...'])).toBeUndefined();
            expect(cache.get('keeta_getAllBalances', [])).toBeDefined();
            expect(cache.get('keeta_getNetwork', [])).toBeDefined();
        });

        it('should invalidate all methods when no method specified', () => {
            cache.invalidate();

            expect(cache.get('keeta_getBalance', ['0x123...'])).toBeUndefined();
            expect(cache.get('keeta_getAllBalances', [])).toBeUndefined();
            expect(cache.get('keeta_getNetwork', [])).toBeUndefined();
        });

        it('should handle invalidating non-existent method', () => {
            expect(() => cache.invalidate('keeta_nonExistent')).not.toThrow();
        });
    });

    describe('statistics', () => {
        it('should return cache statistics', () => {
            cache.set('keeta_getBalance', ['0x123...'], { balance: '1000000' });
            cache.set('keeta_getNetwork', [], { network: 'mainnet' });

            const stats = cache.getStats();

            expect(stats.keeta_getBalance).toBeDefined();
            expect(stats.keeta_getBalance.ttl).toBe(10000);
            expect(stats.keeta_getNetwork).toBeDefined();
            expect(stats.keeta_getNetwork.ttl).toBe(60000);
        });

        it('should track cache size correctly', () => {
            const stats1 = cache.getStats();
            expect(stats1.keeta_getBalance.size).toBe(0);

            cache.set('keeta_getBalance', ['0x123...'], { balance: '1000000' });

            const stats2 = cache.getStats();
            expect(stats2.keeta_getBalance.size).toBe(1);
        });
    });

    describe('LRU eviction', () => {
        it('should evict least recently used entries when cache is full', () => {
            const smallCache = new RPCCache(2); // Max 2 items per method
            const method = 'keeta_getBalance';

            smallCache.set(method, ['0x111'], { balance: '1' });
            smallCache.set(method, ['0x222'], { balance: '2' });
            smallCache.set(method, ['0x333'], { balance: '3' }); // Should evict 0x111

            expect(smallCache.get(method, ['0x111'])).toBeUndefined();
            expect(smallCache.get(method, ['0x222'])).toBeDefined();
            expect(smallCache.get(method, ['0x333'])).toBeDefined();
        });
    });
});
