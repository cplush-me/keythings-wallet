import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
	clearMessagingCacheKey,
	encryptMessagingCachePayload,
	isMessagingCacheEnvelope,
	readMessagingCachePayload
} from '~/features/messaging/model/messaging-cache-crypto';

type StorageMap = Map<string, unknown>;

type StorageArea = {
	get: (keys: string[] | string) => Promise<{ [key: string]: unknown }>;
	set: (items: { [key: string]: unknown }) => Promise<void>;
	remove: (keys: string[] | string) => Promise<void>;
};

const normalizeKeys = (keys: string[] | string): string[] =>
	Array.isArray(keys) ? keys : [keys];

const makeStorageArea = (store: StorageMap): StorageArea => ({
	get: async (keys: string[] | string) => {
		const result: { [key: string]: unknown } = {};
		for (const key of normalizeKeys(keys)) {
			if (store.has(key)) {
				result[key] = store.get(key);
			}
		}
		return (result);
	},
	set: async (items: { [key: string]: unknown }) => {
		for (const [key, value] of Object.entries(items)) {
			store.set(key, value);
		}
	},
	remove: async (keys: string[] | string) => {
		for (const key of normalizeKeys(keys)) {
			store.delete(key);
		}
	}
});

describe('messaging-cache-crypto', () => {
	let sessionStore: StorageMap;

	beforeEach(async () => {
		sessionStore = new Map<string, unknown>();
		const storageAreaMock = makeStorageArea(sessionStore);

		const mockChrome = {
			storage: {
				session: storageAreaMock,
				local: storageAreaMock
			}
		};

		const isChrome = (_ignoreValue: unknown): _ignoreValue is typeof chrome => true;
		if (isChrome(mockChrome)) {
			Object.defineProperty(globalThis, 'chrome', { value: mockChrome, writable: true, configurable: true });
		}

		await clearMessagingCacheKey();
	});

	afterEach(async () => {
		await clearMessagingCacheKey();
		// Globals cleaned up automatically
	});

	it('encrypts and decrypts payloads', async () => {
		const payload = 'hello cache';
		const encrypted = await encryptMessagingCachePayload(payload);

		expect(encrypted).toBeTruthy();
		if (!encrypted) {
			throw (new Error('Expected encrypted payload'));
		}

		expect(isMessagingCacheEnvelope(encrypted)).toBe(true);

		const roundTrip = await readMessagingCachePayload(encrypted);
		expect(roundTrip.status).toBe('encrypted');
		expect(roundTrip.plaintext).toBe(payload);
		expect(roundTrip.encrypted).toBe(encrypted);
	});

	it('uses a fresh IV per encryption', async () => {
		const payload = 'repeat payload';

		const first = await encryptMessagingCachePayload(payload);
		const second = await encryptMessagingCachePayload(payload);

		expect(first).toBeTruthy();
		expect(second).toBeTruthy();
		if (!first || !second) {
			throw (new Error('Expected encrypted payloads'));
		}

		expect(first).not.toBe(second);
	});

	it('migrates legacy plaintext to encrypted payloads', async () => {
		const legacy = 'legacy plaintext';

		const migrated = await readMessagingCachePayload(legacy);

		expect(migrated.status).toBe('legacy');
		expect(migrated.plaintext).toBe(legacy);
		expect(migrated.encrypted).toBeTruthy();
		if (!migrated.encrypted) {
			throw (new Error('Expected encrypted payload'));
		}
		expect(isMessagingCacheEnvelope(migrated.encrypted)).toBe(true);

		const roundTrip = await readMessagingCachePayload(migrated.encrypted);
		expect(roundTrip.status).toBe('encrypted');
		expect(roundTrip.plaintext).toBe(legacy);
	});

	it('rejects malformed encrypted payloads', async () => {
		const malformed = 'mcache_v1:only-two-parts';
		const result = await readMessagingCachePayload(malformed);

		expect(result.status).toBe('invalid');
		expect(result.plaintext).toBeNull();
		expect(result.encrypted).toBeNull();
	});

	it('rejects invalid base64 components', async () => {
		const malformed = 'mcache_v1:key:***:###';
		const result = await readMessagingCachePayload(malformed);

		expect(result.status).toBe('invalid');
		expect(result.plaintext).toBeNull();
		expect(result.encrypted).toBeNull();
	});

	it('rejects payloads when the cache key is cleared', async () => {
		const encrypted = await encryptMessagingCachePayload('payload');
		expect(encrypted).toBeTruthy();
		if (!encrypted) {
			throw (new Error('Expected encrypted payload'));
		}

		await clearMessagingCacheKey();

		const result = await readMessagingCachePayload(encrypted);
		expect(result.status).toBe('invalid');
		expect(result.plaintext).toBeNull();
		expect(result.encrypted).toBeNull();
	});
});

describe('messaging-cache-crypto without session storage', () => {
	beforeEach(async () => {
		const storageAreaMock = makeStorageArea(new Map<string, unknown>());
		const mockChrome = {
			storage: {
				local: storageAreaMock
			}
		};

		const isChrome = (_ignoreValue: unknown): _ignoreValue is typeof chrome => true;
		if (isChrome(mockChrome)) {
			Object.defineProperty(globalThis, 'chrome', { value: mockChrome, writable: true, configurable: true });
		}
		await clearMessagingCacheKey();
	});

	afterEach(async () => {
		await clearMessagingCacheKey();
		// Globals cleaned up automatically
	});

	it('encrypts and decrypts using in-memory keys', async () => {
		const payload = 'in-memory';

		const encrypted = await encryptMessagingCachePayload(payload);
		expect(encrypted).toBeTruthy();
		if (!encrypted) {
			throw (new Error('Expected encrypted payload'));
		}

		const roundTrip = await readMessagingCachePayload(encrypted);
		expect(roundTrip.status).toBe('encrypted');
		expect(roundTrip.plaintext).toBe(payload);
	});
});
