/**
 * IndexedDB-based storage for pending dapp requests
 * Provides reliable storage for complex nested objects that Chrome storage cannot handle
 */

import { secureLogger } from './secure-logger';
import type { PendingDappRequest } from '../types/dapp-requests';
import { PendingDappRequestSchema } from './dapp-request-schema';
import { Schema, Either } from 'effect';

const isObject = (v: unknown): v is { [key: string]: unknown } =>
	typeof v === 'object' && v !== null;

const parsePendingDappRequest = (value: unknown): PendingDappRequest | null => {
	if (value === null || value === undefined) {
		return (null);
	}
	const parsed = Schema.validateEither(PendingDappRequestSchema)(value);
	if (Either.isLeft(parsed)) {
		secureLogger.warn('DappRequestStore.invalidPayload', { error: parsed.left });
		return (null);
	}
	// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
	return (parsed.right as PendingDappRequest);
};

class DAppRequestStore {
	private db: IDBDatabase | null = null;
	private readonly DB_NAME = 'KeythingsDAppRequests';
	private readonly DB_VERSION = 1;
	private readonly STORE_NAME = 'pendingRequests';
	private readonly EXPIRATION_MS = 60 * 60 * 1000; // 1 hour

	async initialize(): Promise<void> {
		return(await new Promise((resolve, reject) => {
			const request = indexedDB.open(this.DB_NAME, this.DB_VERSION);

			request.onerror = () => {
				secureLogger.error('Failed to open IndexedDB for dapp requests:', request.error);
				reject(request.error ?? new Error('IndexedDB open failed'));
			};

			request.onsuccess = () => {
				this.db = request.result;
				secureLogger.debug('DApp request store initialized successfully');
				resolve();
			};

			request.onupgradeneeded = (event) => {
				const isIDBRequest = (v: unknown): v is IDBOpenDBRequest =>
					v instanceof IDBOpenDBRequest;

				if (isIDBRequest(event.target)) {
					const db = event.target.result;
					if (!db.objectStoreNames.contains(this.STORE_NAME)) {
						const store = db.createObjectStore(this.STORE_NAME, { keyPath: 'id' });
						// Create index for expiration cleanup
						store.createIndex('createdAt', 'createdAt', { unique: false });
					}
				}
			};
		}));
	}

	/**
   * Add a new pending dapp request
   */
	async addRequest(request: PendingDappRequest): Promise<void> {
		if (!this.db) {
			throw(new Error('DApp request store not initialized'));
		}

		const parsed = Schema.validateEither(PendingDappRequestSchema)(request);
		if (Either.isLeft(parsed)) {
			secureLogger.warn('DappRequestStore.invalidRequest', { error: parsed.left });
			throw(new Error('Invalid pending dapp request payload'));
		}

		const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
		const store = transaction.objectStore(this.STORE_NAME);

		await new Promise<void>((resolve, reject) => {
			// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
			const requestPut = store.put(parsed.right as PendingDappRequest);
			requestPut.onsuccess = () => resolve();
			requestPut.onerror = () => reject(requestPut.error ?? new Error('IndexedDB put failed'));
		});

		// Clean up expired requests in background
		void this.cleanupExpiredRequests();
	}

	/**
   * Get a specific request by ID
   */
	async getRequest(id: string): Promise<PendingDappRequest | null> {
		if (!this.db) {
			throw(new Error('DApp request store not initialized'));
		}

		const transaction = this.db.transaction([this.STORE_NAME], 'readonly');
		const store = transaction.objectStore(this.STORE_NAME);

		const request = await new Promise<unknown>((resolve, reject) => {
			const requestGet = store.get(id);
			requestGet.onsuccess = () => resolve(requestGet.result ?? null);
			requestGet.onerror = () => reject(requestGet.error ?? new Error('IndexedDB get failed'));
		});

		const parsed = parsePendingDappRequest(request);
		if (!parsed) {
			if (isObject(request) && typeof request.id === 'string') {
				await this.removeRequest(request.id);
			}
			return (null);
		}

		// Check if request has expired
		if (this.isExpired(parsed)) {
			await this.removeRequest(parsed.id);
			return(null);
		}

		return(parsed);
	}

	/**
   * Get all pending requests
   */
	async getAllRequests(): Promise<PendingDappRequest[]> {
		if (!this.db) {
			throw(new Error('DApp request store not initialized'));
		}

		const transaction = this.db.transaction([this.STORE_NAME], 'readonly');
		const store = transaction.objectStore(this.STORE_NAME);

		const requests = await new Promise<PendingDappRequest[]>((resolve, reject) => {
			const requestGetAll = store.getAll();
			requestGetAll.onsuccess = () => resolve(requestGetAll.result || []);
			requestGetAll.onerror = () => reject(requestGetAll.error ?? new Error('IndexedDB getAll failed'));
		});

		// Filter out expired requests and clean them up
		const validRequests: PendingDappRequest[] = [];
		const expiredIds: string[] = [];
		const invalidIds: string[] = [];

		for (const request of requests) {
			const parsed = parsePendingDappRequest(request);
			if (!parsed) {
				if (request && typeof request.id === 'string') {
					invalidIds.push(request.id);
				}
				continue;
			}

			if (this.isExpired(parsed)) {
				expiredIds.push(parsed.id);
			} else {
				validRequests.push(parsed);
			}
		}

		const pendingDeletes = [...expiredIds, ...invalidIds];

		// Clean up expired/invalid requests
		if (pendingDeletes.length > 0) {
			await Promise.all(pendingDeletes.map(id => this.removeRequest(id)));
		}

		return(validRequests);
	}

	/**
   * Remove a specific request
   */
	async removeRequest(id: string): Promise<void> {
		if (!this.db) {
			throw(new Error('DApp request store not initialized'));
		}

		const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
		const store = transaction.objectStore(this.STORE_NAME);

		await new Promise<void>((resolve, reject) => {
			const requestDelete = store.delete(id);
			requestDelete.onsuccess = () => resolve();
			requestDelete.onerror = () => reject(requestDelete.error ?? new Error('IndexedDB delete failed'));
		});
	}

	/**
   * Clear all requests
   */
	async clearAll(): Promise<void> {
		if (!this.db) {
			throw(new Error('DApp request store not initialized'));
		}

		const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
		const store = transaction.objectStore(this.STORE_NAME);

		await new Promise<void>((resolve, reject) => {
			const requestClear = store.clear();
			requestClear.onsuccess = () => resolve();
			requestClear.onerror = () => reject(requestClear.error ?? new Error('IndexedDB clear failed'));
		});
	}

	/**
   * Check if a request has expired
   */
	private isExpired(request: PendingDappRequest): boolean {
		const now = Date.now();
		return((now - request.createdAt) > this.EXPIRATION_MS);
	}

	/**
   * Clean up expired requests
   */
	private async cleanupExpiredRequests(): Promise<void> {
		try {
			const requests = await this.getAllRequests();
			const expiredIds = requests
				.filter(request => this.isExpired(request))
				.map(request => request.id);

			if (expiredIds.length > 0) {
				await Promise.all(expiredIds.map(id => this.removeRequest(id)));
				secureLogger.debug(`Cleaned up ${expiredIds.length} expired dapp requests`);
			}
		} catch (error) {
			secureLogger.warn('Failed to cleanup expired requests:', error);
		}
	}
}

// Export singleton instance
export const dappRequestStore = new DAppRequestStore();
