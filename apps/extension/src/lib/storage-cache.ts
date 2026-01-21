/**
 * Storage Account Cache Service
 * Provides IndexedDB-backed persistent caching for storage account data
 * following the same pattern as token-service.ts and list-created-tokens.ts
 */

import { Schema, Either } from 'effect';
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

const StorageRowSchema = Schema.Struct({
	address: Schema.String.pipe(Schema.minLength(1)),
	name: Schema.optional(Schema.String),
	description: Schema.optional(Schema.String),
	metadata: Schema.optional(Schema.String),
	supply: Schema.optional(Schema.String),
	distributed: Schema.optional(Schema.String),
	held: Schema.optional(Schema.String),
	permissions: Schema.optional(Schema.Struct({
		allowDeposits: Schema.optional(Schema.Boolean),
		allowHolding: Schema.optional(Schema.Boolean)
	}))
});

const StorageAccountsCacheEntrySchema = Schema.Struct({
	cacheKey: Schema.String.pipe(Schema.minLength(1)),
	accounts: Schema.Array(Schema.Unknown),
	updatedAt: Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(0))
});

/**
 * Convert a serialized storage row back to proper types (strings -> bigints)
 */
function deserializeStorageRow(data: { [key: string]: unknown }): CachedStorageRow | null {
	const result = Schema.validateEither(StorageRowSchema)(data);

	if (Either.isLeft(result)) {
		secureLogger.warn('StorageCache.deserializationFailed', { error: result.left });
		return (null);
	}

	const validated = result.right;
	return ({
		address: validated.address,
		name: validated.name,
		description: validated.description,
		metadata: validated.metadata,
		supply: validated.supply ? BigInt(validated.supply) : undefined,
		distributed: validated.distributed ? BigInt(validated.distributed) : undefined,
		held: validated.held ? BigInt(validated.held) : undefined,
		permissions: validated.permissions
	});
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
		return (memoryCache);
	}

	try {
		// Fall back to IndexedDB
		const entry = await db.storageAccountsCache.get(cacheKey);
		if (!entry) {
			return ([]);
		}

		const parsedEntry = Schema.validateEither(StorageAccountsCacheEntrySchema)(entry);
		if (Either.isLeft(parsedEntry)) {
			secureLogger.warn('StorageCache.invalidEntry', { error: parsedEntry.left });
			await db.storageAccountsCache.delete(cacheKey);
			return ([]);
		}

		// Check if cache is too old (1 hour TTL for IndexedDB)
		const ONE_HOUR_MS = 60 * 60 * 1000;
		if (Date.now() - parsedEntry.right.updatedAt > ONE_HOUR_MS) {
			secureLogger.debug('StorageCache.staleEntry', { cacheKey, age: Date.now() - parsedEntry.right.updatedAt });
			// Don't delete, return stale data but caller should refresh
			// This allows showing something immediately while fetching fresh data
		}

		const rawAccounts = parsedEntry.right.accounts;
		if (!Array.isArray(rawAccounts)) {
			return ([]);
		}

		// Deserialize and validate each entry
		const accounts: CachedStorageRow[] = [];
		for (const raw of rawAccounts) {
			const isRecord = (v: unknown): v is { [key: string]: unknown } =>
				typeof v === 'object' && v !== null;

			if (isRecord(raw)) {
				const deserialized = deserializeStorageRow(raw);
				if (deserialized) {
					accounts.push(deserialized);
				}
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
		const parsedEntry = Schema.validateEither(StorageAccountsCacheEntrySchema)(entry);
		if (Either.isLeft(parsedEntry)) {
			return(true);
		}
		return(Date.now() - parsedEntry.right.updatedAt > maxAgeMs);
	} catch {
		return(true);
	}
}
