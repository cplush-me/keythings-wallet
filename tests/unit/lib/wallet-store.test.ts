import { describe, it, expect, beforeEach, vi } from 'vitest';
import { loadWallets, saveWallets, getActiveId, setActiveId } from '~/lib/wallet-store';

type LocalStorageAreaLike = {
	get: (key: string | string[]) => Promise<{ [key: string]: unknown }>;
	set: (items: { [key: string]: unknown }) => Promise<void>;
	remove: (key: string) => Promise<void>;
};

const LIST_KEY = 'keeta.wallets.v1';
const ACTIVE_KEY = 'keeta.wallet.activeId';

describe('wallet-store', () => {
	beforeEach(() => {
		// Each test sets up its own global mocks as needed
	});

	it('returns empty list when no storage is available', async () => {
		Object.defineProperty(globalThis, 'chrome', { value: undefined, writable: true, configurable: true });
		Object.defineProperty(globalThis, 'browser', { value: undefined, writable: true, configurable: true });
		await expect(loadWallets()).resolves.toEqual([]);
	});

	it('loads only valid wallet entries', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async (_ignoreKey: string | string[]) => ({
				[LIST_KEY]: [
					{ id: 'w1', name: 'One', address: 'addr1' },
					{ id: 'w2', name: '', address: 'addr2' },
					{ name: 'Missing', address: 'addr3' },
					{ id: 'w3', name: 'Three', address: 'addr3', network: ' test ' }
				]
			})),
			set: vi.fn(async () => undefined),
			remove: vi.fn(async () => undefined)
		};

		Object.defineProperty(globalThis, 'chrome', { value: { storage: { local }}, writable: true, configurable: true });

		const wallets = await loadWallets();
		expect(wallets).toEqual([
			{ id: 'w1', name: 'One', address: 'addr1' },
			{ id: 'w3', name: 'Three', address: 'addr3', network: 'test' }
		]);
	});

	it('returns empty list when storage throws', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async (_ignoreKey: string | string[]) => {
				throw (new Error('boom'));
			}),
			set: vi.fn(async () => undefined),
			remove: vi.fn(async () => undefined)
		};
		Object.defineProperty(globalThis, 'chrome', { value: { storage: { local }}, writable: true, configurable: true });
		await expect(loadWallets()).resolves.toEqual([]);
	});

	it('saves wallets when storage is available', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async () => ({})),
			set: vi.fn(async () => undefined),
			remove: vi.fn(async () => undefined)
		};
		Object.defineProperty(globalThis, 'chrome', { value: { storage: { local }}, writable: true, configurable: true });

		await expect(saveWallets([{ id: 'w1', name: 'One', address: 'addr1' }])).resolves.toBeUndefined();
		expect(local.set).toHaveBeenCalledTimes(1);
	});

	it('throws when saving without storage', async () => {
		Object.defineProperty(globalThis, 'chrome', { value: undefined, writable: true, configurable: true });
		Object.defineProperty(globalThis, 'browser', { value: undefined, writable: true, configurable: true });
		await expect(saveWallets([])).rejects.toThrow('Wallet storage is unavailable');
	});

	it('reads active id and normalizes whitespace', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async (_ignoreKey: string | string[]) => ({ [ACTIVE_KEY]: '  abc  ' })),
			set: vi.fn(async () => undefined),
			remove: vi.fn(async () => undefined)
		};
		Object.defineProperty(globalThis, 'chrome', { value: { storage: { local }}, writable: true, configurable: true });
		await expect(getActiveId()).resolves.toBe('abc');
	});

	it('returns null when active id missing or invalid', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async (_ignoreKey: string | string[]) => ({ [ACTIVE_KEY]: 123 })),
			set: vi.fn(async () => undefined),
			remove: vi.fn(async () => undefined)
		};
		Object.defineProperty(globalThis, 'chrome', { value: { storage: { local }}, writable: true, configurable: true });
		await expect(getActiveId()).resolves.toBeNull();
	});

	it('sets active id and can clear it', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async () => ({})),
			set: vi.fn(async () => undefined),
			remove: vi.fn(async () => undefined)
		};
		Object.defineProperty(globalThis, 'chrome', { value: { storage: { local }}, writable: true, configurable: true });

		await expect(setActiveId('id1')).resolves.toBeUndefined();
		expect(local.set).toHaveBeenCalledTimes(1);

		await expect(setActiveId(null)).resolves.toBeUndefined();
		expect(local.remove).toHaveBeenCalledTimes(1);
	});

	it('throws when setting active id without storage', async () => {
		Object.defineProperty(globalThis, 'chrome', { value: undefined, writable: true, configurable: true });
		Object.defineProperty(globalThis, 'browser', { value: undefined, writable: true, configurable: true });
		await expect(setActiveId('id')).rejects.toThrow('Wallet storage is unavailable');
	});
});
