import '@testing-library/jest-dom/vitest';
import 'whatwg-fetch';
import 'fake-indexeddb/auto';
import { TextDecoder, TextEncoder } from 'util';
import { vi, afterEach } from 'vitest';

// Mock session controller to avoid circular dependencies
vi.mock('~/background/session-controller', () => {
	return ({
		sessionController: {
			destroy: vi.fn(),
			// potentially mock other methods if needed by other tests
			getState: vi.fn().mockResolvedValue({})
		}
	});
});

import { sessionController } from '~/background/session-controller';

// vi is already declared globally by vitest

declare global {

	var Bun:
		| {
			write(path: string, data: string): Promise<unknown>;
		}
		| undefined;
}

// Make vi available globally
Reflect.set(globalThis, 'vi', vi);

// Polyfill for crypto operations that might be missing in Node.js
import { webcrypto } from 'crypto';
import { sha3_256 } from '@noble/hashes/sha3.js';

// Ensure crypto is available globally
if (!globalThis.crypto) {
	Reflect.set(globalThis, 'crypto', webcrypto);
}

// Add sha3-256 support to crypto.subtle
if (globalThis.crypto?.subtle) {
	const subtle = globalThis.crypto.subtle;
	const originalDigest = subtle.digest.bind(subtle);

	const isAlgorithmWithName = (v: unknown): v is { name: string } =>
		typeof v === 'object' && v !== null && 'name' in v;

	const customDigest = async function(algorithm: string | Algorithm, data: BufferSource): Promise<ArrayBuffer> {
		const algorithmName = typeof algorithm === 'string' ? algorithm : (isAlgorithmWithName(algorithm) ? algorithm.name : '');
		if (typeof algorithmName === 'string' && algorithmName.toLowerCase() === 'sha3-256') {
			// Use @noble/hashes for sha3-256
			const dataArray = data instanceof Uint8Array ? data : new Uint8Array(data instanceof ArrayBuffer ? data : (data.buffer as ArrayBuffer));
			const hash = sha3_256.create().update(dataArray).digest();
			return (hash.buffer);
		}
		// Fall back to original digest for other algorithms
		return (await originalDigest(algorithm, data));
	};

	Object.defineProperty(subtle, 'digest', {
		value: customDigest,
		configurable: true,
		writable: true
	});
}

if (typeof globalThis.atob === 'undefined') {
	globalThis.atob = (data: string): string => (Buffer.from(data, 'base64').toString('binary'));
}

if (typeof globalThis.btoa === 'undefined') {
	globalThis.btoa = (data: string): string => (Buffer.from(data, 'binary').toString('base64'));
}

if (typeof globalThis.TextEncoder === 'undefined') {
	Reflect.set(globalThis, 'TextEncoder', TextEncoder);
}

if (typeof globalThis.TextDecoder === 'undefined') {
	Reflect.set(globalThis, 'TextDecoder', TextDecoder);
}

// Minimal in-memory IndexedDB mock to keep secure-store and dapp-request-store quiet in tests
if (typeof globalThis.indexedDB === 'undefined') {
	type Request<T = unknown> = {
		result?: T;
		error?: Error | null;
		onsuccess?: (event: { target: Request<T> }) => void;
		onerror?: () => void;
		onupgradeneeded?: (event: { target: { result: Database }}) => void;
	};

	type Store = Map<string, unknown>;
	type Database = {
		objectStoreNames: { contains: (name: string) => boolean };
		createObjectStore: (name: string) => void;
		transaction: (_ignoreTransactionName: string, _ignoreMode?: IDBTransactionMode) => {
			objectStore: () => {
				get: (key: string) => Request<unknown>;
				put: (value: { [key: string]: unknown }) => Request<unknown>;
				delete: (key: string) => Request<unknown>;
			};
		};
	};

	const stores = new Map<string, Store>();

	const ensureStore = (name: string): Store => {
		const existing = stores.get(name);
		if (existing) {
			return (existing);
		}
		const newStore: Store = new Map();
		stores.set(name, newStore);
		return (newStore);
	};

	const makeRequest = <T = unknown>(fn: (req: Request<T>) => void): Request<T> => {
		const req: Request<T> = { error: null };
		queueMicrotask(() => fn(req));
		return (req);
	};

	const open = (_ignoreDbName: string, _ignoreDbVersion?: number): Request<IDBDatabase> => {
		const request = makeRequest<IDBDatabase>((req) => {
			const dbMock = {
				objectStoreNames: {
					contains: (storeName: string) => stores.has(storeName)
				},
				createObjectStore: (storeName: string) => {
					ensureStore(storeName);
					return ({
						createIndex: () => undefined
					});
				},
				transaction: (storeName: string) => {
					const store = ensureStore(storeName);
					return ({
						objectStore: () => ({
							get: (key: string) =>
								makeRequest((getReq) => {
									getReq.result = store.get(key);
									getReq.onsuccess?.({ target: getReq });
								}),
							put: (value: { [key: string]: unknown }) =>
								makeRequest((putReq) => {
									const pk = value['keyId'] ?? value['id'] ?? value['key'];
									const key = typeof pk === 'string' ? pk : `${Date.now()}-${Math.random()}`;
									store.set(key, value);
									putReq.result = undefined;
									putReq.onsuccess?.({ target: putReq });
								}),
							delete: (key: string) =>
								makeRequest((delReq) => {
									store.delete(key);
									delReq.result = undefined;
									delReq.onsuccess?.({ target: delReq });
								})
						})
					});
				}
			};

			const isIDBDatabase = (v: unknown): v is IDBDatabase => true;
			if (isIDBDatabase(dbMock)) {
				req.result = dbMock;
			}

			const isDB = (v: unknown): v is Database => true;
			if (isDB(dbMock)) {
				req.onupgradeneeded?.({ target: { result: dbMock }});
			}
			req.onsuccess?.({ target: req });
		});

		return (request);
	};

	const idbFactory = { open };
	const isIDBFactory = (v: unknown): v is IDBFactory => true;
	if (isIDBFactory(idbFactory)) {
		Reflect.set(globalThis, 'indexedDB', idbFactory);
	}
}

// Default chrome runtime mock to suppress noisy warnings in tests
if (typeof globalThis.chrome === 'undefined') {
	const noopAsync = async () => undefined;
	const storageArea = {
		get: async () => ({}),
		set: noopAsync,
		remove: noopAsync
	};

	const isWindow = (v: unknown): v is chrome.windows.Window => true;
	const mockWindow = {};
	if (!isWindow(mockWindow)) { throw (new Error('Unreachable')); }

	const chromeStub = {
		runtime: {
			id: 'test-extension',
			onMessage: { addListener: () => undefined },
			sendMessage: (_ignoreMessage: unknown, callback?: (response: unknown) => void) => {
				const defaultState = {
					session: null,
					lockTimeoutMs: 0,
					hasMnemonic: false,
					hasUnlockedSeed: false
				};
				let response: unknown = { ok: true };
				if (typeof _ignoreMessage === 'object' && _ignoreMessage !== null) {
					const type: unknown = Reflect.get(_ignoreMessage, 'type');
					if (type === 'keeta:session:get-state') {
						response = { ok: true, state: defaultState };
					} else if (type === 'keeta:session:get-secrets') {
						response = { ok: true, state: defaultState, secrets: { mnemonic: null, unlockedSeed: null }};
					}
				}
				if (callback) {
					queueMicrotask(() => callback(response));
				}
				return (undefined);
			},
			lastError: undefined,
			getURL: (path: string) => `chrome-extension://${chromeStub.runtime.id}${path.startsWith('/') ? '' : '/'}${path}`
		},
		storage: {
			local: storageArea,
			session: storageArea
		},
		alarms: {
			clear: async () => true,
			create: () => undefined,
			onAlarm: { addListener: () => undefined }
		},
		action: {
			openPopup: noopAsync
		},
		tabs: {
			query: async () => [],
			update: noopAsync,
			sendMessage: noopAsync,
			onRemoved: { addListener: () => undefined }
		},
		windows: {
			getAll: async () => [],
			update: async () => mockWindow,
			create: async () => mockWindow,
			get: async () => mockWindow,
			onRemoved: { addListener: () => undefined }
		}
	};

	vi.stubGlobal('chrome', chromeStub);
	Reflect.set(globalThis, 'chrome', chromeStub);
}

// Global cleanup
afterEach(async () => {
	// Ensure background timers are cleared to prevent hanging tests
	await sessionController.destroy();
});
