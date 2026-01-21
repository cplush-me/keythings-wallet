import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getActiveWalletName } from '~/lib/wallet-info';

type LocalStorageAreaLike = {
	get: (keys: string[]) => Promise<{ [key: string]: unknown }>;
};

describe('wallet-info', () => {
	beforeEach(() => {
		// vi.unstubAllGlobals() not available in this Vitest version
	});

	it('returns default when chrome storage is unavailable', async () => {
		Object.defineProperty(globalThis, 'chrome', { value: undefined, writable: true, configurable: true });
		await expect(getActiveWalletName()).resolves.toBe('Account 1');
	});

	it('returns default when wallets or active id are missing', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async () => ({}))
		};

		Object.defineProperty(globalThis, 'chrome', { value: { storage: { local }}, writable: true, configurable: true });
		await expect(getActiveWalletName()).resolves.toBe('Account 1');
	});

	it('returns active wallet name when storage data is valid', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async () => ({
				'keeta.wallets.v1': [
					{ id: 'w1', name: 'First', address: 'addr' },
					{ id: 'w2', name: 'Second', address: 'addr2' }
				],
				'keeta.wallet.activeId': 'w2'
			}))
		};

		Object.defineProperty(globalThis, 'chrome', { value: { storage: { local }}, writable: true, configurable: true });
		await expect(getActiveWalletName()).resolves.toBe('Second');
	});

	it('falls back to first wallet name when active id is unknown', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async () => ({
				'keeta.wallets.v1': [
					{ id: 'w1', name: 'First', address: 'addr' },
					{ id: 'w2', name: 'Second', address: 'addr2' }
				],
				'keeta.wallet.activeId': 'unknown'
			}))
		};

		Object.defineProperty(globalThis, 'chrome', { value: { storage: { local }}, writable: true, configurable: true });
		await expect(getActiveWalletName()).resolves.toBe('First');
	});

	it('returns default when storage throws', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async () => {
				throw(new Error('boom'));
			})
		};

		Object.defineProperty(globalThis, 'chrome', { value: { storage: { local }}, writable: true, configurable: true });
		await expect(getActiveWalletName()).resolves.toBe('Account 1');
	});
});
