/**
 * Storage Account Cache Service
 * Provides IndexedDB-backed persistent caching for storage account data
 * following the same pattern as token-service.ts and list-created-tokens.ts
 */

import { secureLogger } from './secure-logger';
import { db } from './db';
import { LRUCache } from './cache/lru-cache';

// Type for cached storage account data
export interface CachedStorageRow {
	address: string;
	name?: string;
	description?: string;
	metadata?: string;
	supply?: bigint;
	distributed?: bigint;
	held?: bigint;
	permissions?: {
		allowDeposits?: boolean;
		allowHolding?: boolean;
	};
}

// Interface for the IndexedDB cache entry
export interface StorageAccountsCacheEntryDB {
	cacheKey: string;
	accounts: unknown;
	updatedAt: number;
}

// In-memory LRU cache with 10-minute TTL
const storageAccountsMemoryCache = new LRUCache<string, CachedStorageRow[]>({
	max: 5, // Keep last 5 network+account combinations
	ttlMs: 10 * 60 * 1000 // 10 minutes
});

/**
 * Build a cache key for storage accounts
 */
export function buildStorageAccountsCacheKey(network: 'test' | 'main', accountAddress: string): string {
	return(`keeta.storageAccounts.${network}.${accountAddress.toLowerCase()}`);
}

/**
 * Convert a storage row to a serializable format (bigints -> strings)
 */
function serializeStorageRow(row: CachedStorageRow): { [key: string]: unknown } {
	return({
		...row,
		supply: row.supply !== undefined ? row.supply.toString() : undefined,
		distributed: row.distributed !== undefined ? row.distributed.toString() : undefined,
		held: row.held !== undefined ? row.held.toString() : undefined
	});
}

/**
 * Convert a serialized storage row back to proper types (strings -> bigints)
 */
function deserializeStorageRow(data: { [key: string]: unknown }): CachedStorageRow | null {
	try {
		const addressValue = data.address;
		const address = typeof addressValue === 'string' ? addressValue : '';
		if (!address) {
			return(null);
		}

		return({
			address,
			name: typeof data.name === 'string' ? data.name : undefined,
			description: typeof data.description === 'string' ? data.description : undefined,
			metadata: typeof data.metadata === 'string' ? data.metadata : undefined,
			supply: typeof data.supply === 'string' ? BigInt(data.supply) : undefined,
			distributed: typeof data.distributed === 'string' ? BigInt(data.distributed) : undefined,
			held: typeof data.held === 'string' ? BigInt(data.held) : undefined,
			permissions: data.permissions as CachedStorageRow['permissions']
		});
	} catch (error) {
		secureLogger.warn('StorageCache.deserializationFailed', { error });

		return(null);
	}
}

/**
 * Hydrate storage accounts from IndexedDB cache
 * Returns cached data if available and not expired
 */
export async function hydrateStorageAccountsFromCache(cacheKey: string): Promise<CachedStorageRow[]> {
	// Check memory cache first for fastest access
	const memoryCache = storageAccountsMemoryCache.get(cacheKey);
	if (memoryCache) {
		secureLogger.debug('StorageCache.memoryHit', { cacheKey, count: memoryCache.length });
		return(memoryCache);
	}

	try {
		// Fall back to IndexedDB
		const entry = await db.storageAccountsCache.get(cacheKey);
		if (!entry) {
			return([]);
		}

		// Check if cache is too old (1 hour TTL for IndexedDB)
		const ONE_HOUR_MS = 60 * 60 * 1000;
		if (Date.now() - entry.updatedAt > ONE_HOUR_MS) {
			secureLogger.debug('StorageCache.staleEntry', { cacheKey, age: Date.now() - entry.updatedAt });
			// Don't delete, return stale data but caller should refresh
			// This allows showing something immediately while fetching fresh data
		}

		const rawAccounts = entry.accounts;
		if (!Array.isArray(rawAccounts)) {
			return([]);
		}

		// Deserialize and validate each entry
		const accounts: CachedStorageRow[] = [];
		for (const raw of rawAccounts) {
			const deserialized = deserializeStorageRow(raw as { [key: string]: unknown });
			if (deserialized) {
				accounts.push(deserialized);
			}
		}

		// Update memory cache
		storageAccountsMemoryCache.set(cacheKey, accounts);
		secureLogger.debug('StorageCache.indexedDbHit', { cacheKey, count: accounts.length });

		return(accounts);
	} catch (error) {
		secureLogger.warn('StorageCache.hydrationFailed', { cacheKey, error });
		return([]);
	}
}

/**
 * Persist storage accounts to IndexedDB cache
 */
export async function persistStorageAccountsToCache(cacheKey: string, accounts: CachedStorageRow[]): Promise<void> {
	// Update memory cache immediately
	storageAccountsMemoryCache.set(cacheKey, accounts);

	// Serialize for IndexedDB (bigints aren't supported directly)
	const serialized = accounts.map(serializeStorageRow);

	const record: StorageAccountsCacheEntryDB = {
		cacheKey,
		accounts: serialized,
		updatedAt: Date.now()
	};

	try {
		await db.storageAccountsCache.put(record);
		secureLogger.debug('StorageCache.persisted', { cacheKey, count: accounts.length });
	} catch (error) {
		secureLogger.warn('StorageCache.persistFailed', { cacheKey, error });
	}
}

/**
 * Invalidate the cache for a specific key
 */
export async function invalidateStorageAccountsCache(cacheKey: string): Promise<void> {
	storageAccountsMemoryCache.delete(cacheKey);

	try {
		await db.storageAccountsCache.delete(cacheKey);
		secureLogger.debug('StorageCache.invalidated', { cacheKey });
	} catch (error) {
		secureLogger.warn('StorageCache.invalidationFailed', { cacheKey, error });
	}
}

/**
 * Check if cached data is stale (older than specified TTL)
 */
export async function isStorageCacheStale(cacheKey: string, maxAgeMs: number = 5 * 60 * 1000): Promise<boolean> {
	try {
		const entry = await db.storageAccountsCache.get(cacheKey);
		if (!entry) {
			return(true);
		}
		return(Date.now() - entry.updatedAt > maxAgeMs);
	} catch {
		return(true);
	}
}
