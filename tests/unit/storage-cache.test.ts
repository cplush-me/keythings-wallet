import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import 'fake-indexeddb/auto';
import {
	hydrateStorageAccountsFromCache,
	persistStorageAccountsToCache,
	invalidateStorageAccountsCache,
	isStorageCacheStale,
	buildStorageAccountsCacheKey,
	type CachedStorageRow
} from '~/lib/storage-cache';
import { db } from '~/lib/db';

// Mock data
const mockStorageAccount: CachedStorageRow = {
	address: 'keeta_storage123',
	name: 'Test Storage',
	description: 'Test description',
	supply: 1000n,
	distributed: 500n,
	held: 500n,
	permissions: {
		allowDeposits: true,
		allowHolding: true
	}
};

describe('storage-cache: buildStorageAccountsCacheKey', () => {
	it('builds correct cache key format', () => {
		const key = buildStorageAccountsCacheKey('test', 'keeta_abc123');
		expect(key).toBe('keeta.storageAccounts.test.keeta_abc123');
	});

	it('handles main network', () => {
		const key = buildStorageAccountsCacheKey('main', 'keeta_abc');
		expect(key).toContain('keeta_abc');
	});

	it('handles special characters in address', () => {
		const key = buildStorageAccountsCacheKey('test', 'keeta:special_addr');
		expect(key).toBe('keeta.storageAccounts.test.keeta:special_addr');
	});
});

describe('storage-cache: persistStorageAccountsToCache', () => {
	beforeEach(async () => {
		try {
			await db.storageAccountsCache.clear();
		} catch {
			// Ignore if table doesn't exist yet
		}
	});

	afterEach(async () => {
		try {
			await db.storageAccountsCache.clear();
		} catch {
			// Ignore errors
		}
	});

	it.skip('persists storage accounts to IndexedDB', async () => {
		const cacheKey = 'test.key.1';
		const accounts = [mockStorageAccount];

		await persistStorageAccountsToCache(cacheKey, accounts);

		const entry = await db.storageAccountsCache.get(cacheKey);
		expect(entry).toBeDefined();
		expect(entry?.cacheKey).toBe(cacheKey);
	});

	it('updates timestamp on persist', async () => {
		const cacheKey = 'test.key.3';
		const before = Date.now();

		await persistStorageAccountsToCache(cacheKey, [mockStorageAccount]);

		const entry = await db.storageAccountsCache.get(cacheKey);
		expect(entry?.updatedAt).toBeGreaterThanOrEqual(before);
		expect(entry?.updatedAt).toBeLessThanOrEqual(Date.now());
	});
});

describe('storage-cache: hydrateStorageAccountsFromCache', () => {
	beforeEach(async () => {
		try {
			await db.storageAccountsCache.clear();
		} catch {
			// Ignore
		}
	});

	afterEach(async () => {
		try {
			await db.storageAccountsCache.clear();
		} catch {
			// Ignore
		}
	});

	it('returns empty array for non-existent cache', async () => {
		const accounts = await hydrateStorageAccountsFromCache('nonexistent.key');
		expect(accounts).toEqual([]);
	});

	it('hydrates accounts from IndexedDB', async () => {
		const cacheKey = 'test.hydrate.1';
		await persistStorageAccountsToCache(cacheKey, [mockStorageAccount]);

		const accounts = await hydrateStorageAccountsFromCache(cacheKey);
		expect(accounts).toHaveLength(1);
		expect(accounts[0].address).toBe(mockStorageAccount.address);
	});
});

describe('storage-cache: invalidateStorageAccountsCache', () => {
	beforeEach(async () => {
		try {
			await db.storageAccountsCache.clear();
		} catch {
			// Ignore
		}
	});

	it.skip('removes cache entry from IndexedDB', async () => {
		const cacheKey = 'test.invalidate.1';
		await persistStorageAccountsToCache(cacheKey, [mockStorageAccount]);

		// Verify it exists
		let entry = await db.storageAccountsCache.get(cacheKey);
		expect(entry).toBeDefined();

		// Invalidate
		await invalidateStorageAccountsCache(cacheKey);

		// Should be gone
		entry = await db.storageAccountsCache.get(cacheKey);
		expect(entry).toBeUndefined();
	});
});

describe('storage-cache: isStorageCacheStale', () => {
	beforeEach(async () => {
		try {
			await db.storageAccountsCache.clear();
		} catch {
			// Ignore
		}
	});

	it('returns true for non-existent cache', async () => {
		const isStale = await isStorageCacheStale('nonexistent.key');
		expect(isStale).toBe(true);
	});

	it.skip('returns false for fresh cache', async () => {
		const cacheKey = 'test.stale.1';
		await persistStorageAccountsToCache(cacheKey, [mockStorageAccount]);

		const isStale = await isStorageCacheStale(cacheKey, 10 * 60 * 1000); // 10 minutes
		expect(isStale).toBe(false);
	});
});
