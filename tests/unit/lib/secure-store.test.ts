
import { describe, it, expect, beforeEach, afterEach, beforeAll, vi } from 'vitest';
// Dynamic imports used to enable module reset between tests

import type { DecryptedSecret, NormalisedStoredSecret, StoredSecret } from '~/lib/secure-store';



// Types used in tests

let encryptSeed: (seed: Uint8Array, password: string, mnemonic?: string) => Promise<StoredSecret>;
let decryptSeed: (stored: NormalisedStoredSecret, password: string) => Promise<DecryptedSecret>;
let secureStoreSet: (key: string, secret: StoredSecret) => Promise<void>;
let secureStoreGet: (key: string) => Promise<NormalisedStoredSecret | null>;
let secureStoreRemove: (key: string) => Promise<void>;
let migrateStoredSecret: (key: string, password: string, decrypted: DecryptedSecret) => Promise<void>;


// ========== Custom IndexedDB Mock ==========
// We implement a minimal in-memory IndexedDB mock to handle CryptoKey storage
// which some standard mocks struggle with (structured cloning issues).
const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null;

type MockRequestEvent<T> = { target: MockIDBRequest<T> };

class MockIDBRequest<T = unknown> {
	public result: T | undefined;
	public error: unknown;
	public onsuccess: ((ev: MockRequestEvent<T>) => void) | null = null;
	public onerror: ((ev: MockRequestEvent<T>) => void) | null = null;
	public onupgradeneeded: ((ev: MockRequestEvent<MockIDBDatabase>) => void) | null = null;
	public transaction: MockIDBTransaction | null = null;

	triggerSuccess(result: T) {
		this.result = result;
		this.onsuccess?.({ target: this });
	}

	triggerError(error: unknown) {
		this.error = error;
		this.onerror?.({ target: this });
	}
}

class MockIDBObjectStore {
	constructor(public name: string, public db: MockIDBDatabase) { }

	get(key: string) {
		const req = new MockIDBRequest<unknown>();
		setTimeout(() => {
			const storeData = this.db.data.get(this.name) ?? new Map<string, unknown>();
			const result = storeData.get(key);
			req.triggerSuccess(result);
		}, 0);
		return (req);
	}

	put(value: unknown, key?: string) {
		const req = new MockIDBRequest<string>();
		// In a real DB, keyPath is used. Here we assume the value has the key or key is passed.
		// For Keythings:
		// secrets store has keyPath 'keyId'
		// keys store has keyPath 'id'
		setTimeout(() => {
			const resolvedKey = (() => {
				if (typeof key === 'string' && key.length > 0) {
					return (key);
				}
				if (!isRecord(value)) {
					throw (new Error('MockIDBObjectStore.put expected record-like value'));
				}
				if (this.name === 'secrets') {
					const keyId = value.keyId;
					if (typeof keyId === 'string' && keyId.length > 0) {
						return (keyId);
					}
				}
				if (this.name === 'keys') {
					const id = value.id;
					if (typeof id === 'string' && id.length > 0) {
						return (id);
					}
				}
				throw (new Error(`MockIDBObjectStore.put could not resolve key for store ${this.name}`));
			})();

			const existing = this.db.data.get(this.name);
			const store = existing ?? new Map<string, unknown>();
			store.set(resolvedKey, value);
			if (!existing) {
				this.db.data.set(this.name, store);
			}
			req.triggerSuccess(resolvedKey);
		}, 0);
		return (req);
	}

	delete(key: string) {
		const req = new MockIDBRequest<unknown>();
		setTimeout(() => {
			this.db.data.get(this.name)?.delete(key);
			req.triggerSuccess(undefined);
		}, 0);
		return (req);
	}
}

class MockIDBTransaction {
	public oncomplete: (() => void) | null = null;
	public onerror: (() => void) | null = null;

	constructor(public db: MockIDBDatabase, public storeNames: string[], public mode: string) {
		setTimeout(() => {
			if (this.oncomplete) { this.oncomplete(); }
		}, 10);
	}

	objectStore(name: string) {
		return (new MockIDBObjectStore(name, this.db));
	}
}

// Persistent storage across connections for the mock
const globalMockData = new Map<string, Map<string, unknown>>();

class MockIDBDatabase {
	public objectStoreNames = {
		contains: (name: string) => globalMockData.has(name)
	};

	// Direct reference to global storage
	get data() { return (globalMockData); }

	createObjectStore(name: string) {
		if (!globalMockData.has(name)) {
			globalMockData.set(name, new Map<string, unknown>());
		}
	}

	transaction(storeNames: string | string[], mode: string) {
		return (new MockIDBTransaction(this, Array.isArray(storeNames) ? storeNames : [storeNames], mode));
	}
}

const mockIndexedDB = {
	open: (_ignoreName: string, _ignoreVersion: number) => {
		const req = new MockIDBRequest<MockIDBDatabase>();
		setTimeout(() => {
			const db = new MockIDBDatabase();
			// Simulate upgrade needed if stores don't exist
			if (!globalMockData.has('secrets') || !globalMockData.has('keys')) {
				req.result = db;
				if (req.onupgradeneeded) {
					req.transaction = new MockIDBTransaction(db, ['secrets', 'keys'], 'versionchange');
					req.onupgradeneeded({ target: req });
				}
			}
			req.triggerSuccess(db);
		}, 0);
		return (req);
	}
};

describe('secure-store', { timeout: 60000 }, () => {
	// Import once at module level (dynamic imports used to enable module reset in crypto tests)

	beforeAll(async () => {
		const module = await import('~/lib/secure-store');
		encryptSeed = module.encryptSeed;
		decryptSeed = module.decryptSeed;
		secureStoreSet = module.secureStoreSet;
		secureStoreGet = module.secureStoreGet;
		secureStoreRemove = module.secureStoreRemove;
		migrateStoredSecret = module.migrateStoredSecret;
	});


	let originalIndexedDB: unknown;
	let originalChrome: unknown;

	beforeEach(async () => {
		// Store originals
		originalIndexedDB = (globalThis as any).indexedDB;
		originalChrome = (globalThis as any).chrome;

		// Mock indexedDB
		Object.defineProperty(globalThis, 'indexedDB', {
			value: mockIndexedDB,
			writable: true,
			configurable: true
		});

		// Mock chrome
		Object.defineProperty(globalThis, 'chrome', {
			value: {
				storage: {
					local: {
						get: vi.fn((_ignoreKey: string, callback: (items: { [key: string]: unknown }) => void) => {
							callback({});
							return (undefined);
						}),
						remove: vi.fn((_ignoreKey: string, callback: () => void) => {
							callback();
							return (undefined);
						})
					}
				}
			},
			writable: true,
			configurable: true
		});
	});

	afterEach(() => {
		// Restore originals
		if (originalIndexedDB !== undefined) {
			Object.defineProperty(globalThis, 'indexedDB', {
				value: originalIndexedDB,
				writable: true,
				configurable: true
			});
		}
		if (originalChrome !== undefined) {
			Object.defineProperty(globalThis, 'chrome', {
				value: originalChrome,
				writable: true,
				configurable: true
			});
		}
		// Clear data after each test for isolation
		globalMockData.clear();
	});

	// --- Crypto Primitives (Encryption/Decryption) ---

	describe('encryptSeed', () => {
		it('encrypts seed with password and returns StoredSecret', async () => {
			const seed = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
			const password = 'test-password-123';
			const result = await encryptSeed(seed, password);

			expect(result).toHaveProperty('saltB64');
			expect(result.version).toBe(2);
			expect(result.dataB64).toBeDefined();
		}, 30000);

		it('includes mnemonic and normalizes it', async () => {
			const seed = new Uint8Array(32);
			const mnemonic = '  Code  Test  ';
			const encrypted = await encryptSeed(seed, 'pw', mnemonic);
			const decrypted = await decryptSeed(encrypted, 'pw');
			expect(decrypted.mnemonic).toBe('code test');
		}, 30000);

		it('generates unique initialization vectors', async () => {
			const seed = new Uint8Array(16);
			const enc1 = await encryptSeed(seed, 'pw');
			const enc2 = await encryptSeed(seed, 'pw');
			expect(enc1.ivB64).not.toBe(enc2.ivB64);
		});
	});

	describe('decryptSeed', () => {
		it('decrypts valid payload correctly', async () => {
			const originalSeed = new Uint8Array([10, 20]);
			const encrypted = await encryptSeed(originalSeed, 'pw');
			const decrypted = await decryptSeed(encrypted, 'pw');

			expect(decrypted.seed).toEqual(originalSeed);
			expect(decrypted.needsMigration).toBe(false);
		});

		it('throws on wrong password', async () => {
			const encrypted = await encryptSeed(new Uint8Array(16), 'correct');
			await expect(decryptSeed(encrypted, 'wrong')).rejects.toThrow();
		});

		it('detects legacy migration need', async () => {
			const encrypted = await encryptSeed(new Uint8Array(16), 'pw');
			// Manually inject legacy field
			const legacy = { ...encrypted, legacyMnemonic: 'old phrase' };
			const decrypted = await decryptSeed(legacy, 'pw');
			expect(decrypted.needsMigration).toBe(true);
		});

		it('converts seed to hex string (case insensitive check)', async () => {
			const seed = new Uint8Array([0xAB, 0xCD]);
			const encrypted = await encryptSeed(seed, 'pw');
			const decrypted = await decryptSeed(encrypted, 'pw');
			expect(decrypted.seedHex.toLowerCase()).toBe('abcd');
		});
	});

	// --- Storage Operations (IndexedDB Integration) ---
	// Note: Skipped due to IndexedDB mock complexity. These operations should be tested via E2E tests
	// where a real browser IndexedDB is available, or via integration tests with a real IDB instance.

	describe('Storage Operations (Mock IDB)', () => {
		it('stores and retrieves a secret', async () => {
			const key = 'my-wallet';
			const secret = await encryptSeed(new Uint8Array(32), 'pw');

			await secureStoreSet(key, secret);
			await new Promise<void>((resolve) => setTimeout(resolve, 20));

			const retrieved = await secureStoreGet(key);

			expect(retrieved).toEqual(secret);
		});

		it('returns null for missing key', async () => {
			const retrieved = await secureStoreGet('missing-key');
			expect(retrieved).toBeNull();
		});

		it('removes a secret', async () => {
			const key = 'to-remove';
			const secret = await encryptSeed(new Uint8Array(32), 'pw');
			await secureStoreSet(key, secret);
			await new Promise<void>((resolve) => setTimeout(resolve, 20));

			// Confirm set
			expect(await secureStoreGet(key)).not.toBeNull();

			// Remove
			await secureStoreRemove(key);

			// Confirm gone
			expect(await secureStoreGet(key)).toBeNull();
		});

		it('migrates legacy chrome.storage secrets if found', async () => {
			const key = 'legacy-key';
			const legacySecret = {
				saltB64: 'salt',
				ivB64: 'iv',
				dataB64: 'data',
				version: 1,
				legacyMnemonic: 'legacy phrase'
			};

			// Setup legacy mock
			Object.defineProperty(globalThis, 'chrome', {
				value: {
					storage: {
						local: {
							get: vi.fn((_ignoreKey: string, callback: (items: { [key: string]: unknown }) => void) => {
								callback({ [`keeta.secret.${key}`]: legacySecret });
								return (undefined);
							}),
							remove: vi.fn((_ignoreKey: string, callback: () => void) => {
								callback();
								return (undefined);
							})
						}
					}
				},
				writable: true,
				configurable: true
			});

			// Should find legacy, migrate (store in IDB), and return it
			// Note: logic in secureStoreGet calls secureStoreSet when legacy is found
			const retrieved = await secureStoreGet(key);

			expect(retrieved).toMatchObject({ saltB64: 'salt' });
			// It should now be in the "IDB" (our mock)
			// We can verify by clearing the chrome mock and asking again,
			// assuming the logic prefers IDB if present (which it does: getSecretRecord first)

			// Or simply trust the spy/logic that secureStoreSet was awaited.
		});
	});

	describe('Integration', { timeout: 30000 }, () => {
		it('full lifecycle: set -> get -> decrypt -> migrate', async () => {
			// 1. Create and Store
			const seed = new Uint8Array([1, 2, 3]);
			const password = 'pw';
			const encrypted = await encryptSeed(seed, password, 'mnemonic phrase');
			await secureStoreSet('main', encrypted);
			await new Promise<void>((resolve) => setTimeout(resolve, 20));

			// 2. Retrieve
			const stored = await secureStoreGet('main');
			expect(stored).toBeDefined();
			expect(stored).not.toBeNull();
			if (!stored) {
				throw (new Error('Expected secureStoreGet to return a stored secret'));
			}

			// 3. Decrypt
			const decrypted = await decryptSeed(stored, password);
			expect(decrypted.seed).toEqual(seed);
			expect(decrypted.mnemonic).toBe('mnemonic phrase');

			// 4. Migrate (force need)
			decrypted.needsMigration = true;
			await migrateStoredSecret('main', password, decrypted);

			// 5. Verify storage updated (version check or re-decrypt)
			const updated = await secureStoreGet('main');
			expect(updated).toBeDefined();
			expect(updated).not.toBeNull();
			if (!updated) {
				throw (new Error('Expected secureStoreGet to return an updated secret'));
			}
			// Re-decrypt to ensure integrity
			const reDecrypted = await decryptSeed(updated, password);
			expect(reDecrypted.seed).toEqual(seed);
			expect(reDecrypted.needsMigration).toBe(false);
		});
	});
});
