import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getActiveWalletName } from '~/lib/wallet-info';

type LocalStorageAreaLike = {
	get: (keys: string[]) => Promise<{ [key: string]: unknown }>;
};

describe('wallet-info', () => {
	beforeEach(() => {
		vi.unstubAllGlobals();
	});

	it('returns default when chrome storage is unavailable', async () => {
		vi.stubGlobal('chrome', undefined);
		await expect(getActiveWalletName()).resolves.toBe('Account 1');
	});

	it('returns default when wallets or active id are missing', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async () => ({}))
		};

		vi.stubGlobal('chrome', { storage: { local }});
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

		vi.stubGlobal('chrome', { storage: { local }});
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

		vi.stubGlobal('chrome', { storage: { local }});
		await expect(getActiveWalletName()).resolves.toBe('First');
	});

	it('returns default when storage throws', async () => {
		const local: LocalStorageAreaLike = {
			get: vi.fn(async () => {
				throw(new Error('boom'));
			})
		};

		vi.stubGlobal('chrome', { storage: { local }});
		await expect(getActiveWalletName()).resolves.toBe('Account 1');
	});
});
