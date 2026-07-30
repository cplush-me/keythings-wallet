import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.unmock('~/background/session-controller');
import { Effect } from 'effect';
import type { sessionController as SessionControllerValue } from '~/background/session-controller';

import { SESSION_STORAGE_KEY } from '~/lib/session-keys';

const mockDecryptSeedEffect = vi.fn(() =>
	Effect.fail(new Error('INVALID_PASSWORD'))
);
const mockMigrateStoredSecretEffect = vi.fn(() => Effect.succeed(undefined));
const mockSecureStoreGetEffect = vi.fn(() =>
	Effect.succeed({
		version: 1,
		saltB64: '',
		ivB64: '',
		dataB64: ''
	})
);

vi.mock('~/lib/secure-store', () => ({
	runSecureStoreEffect: <A>(effect: Effect.Effect<A, never, never>): Promise<A> => Effect.runPromise(effect),
	decryptSeedEffect: mockDecryptSeedEffect,
	migrateStoredSecretEffect: mockMigrateStoredSecretEffect,
	secureStoreGetEffect: mockSecureStoreGetEffect,
	secureStoreSetEffect: vi.fn(() => Effect.succeed(undefined)),
	secureStoreRemoveEffect: vi.fn(() => Effect.succeed(undefined))
}));

const LOCK_EXPIRY_STORAGE_KEY = 'keeta.session.lock-expiry';
const TEST_ACCOUNT = 'TEST_PUBLIC_KEY';
const WALLETS_KEY = 'keeta.wallets.v1';

type SessionControllerInstance = typeof SessionControllerValue;

const deleteChromeGlobal = () => {
	Reflect.deleteProperty(globalThis, 'chrome');
};

describe('session rate limiting behaviour', () => {
	let localStore: Map<string, unknown>;
	let sessionController: SessionControllerInstance;

	beforeEach(async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
		vi.resetModules();
		deleteChromeGlobal();

		localStore = new Map();

		const storageLocal = {
			get: vi.fn(async (keys?: string[] | { [key: string]: unknown }) => {
				if (!keys) {
					return (Object.fromEntries(localStore));
				}
				if (Array.isArray(keys)) {
					const result: { [key: string]: unknown } = {};
					for (const key of keys) {
						result[key] = localStore.get(key);
					}
					return (result);
				}
				return ({});
			}),
			set: vi.fn(async (items: { [key: string]: unknown }) => {
				for (const [key, value] of Object.entries(items)) {
					localStore.set(key, value);
				}
			}),
			remove: vi.fn(async (keys: string | string[]) => {
				const entries = Array.isArray(keys) ? keys : [keys];
				for (const key of entries) {
					localStore.delete(key);
				}
			})
		};

		const isStorageLocal = (_ignoreValue: unknown): _ignoreValue is typeof chrome.storage.local => true;
		if (!isStorageLocal(storageLocal)) { throw (new Error('Invalid storage mock')); }

		const mockChrome = {
			runtime: {
				id: 'test-extension',
				onMessage: { addListener: vi.fn() },
				sendMessage: (_message: unknown, callback?: (response: unknown) => void) => {
					const defaultState = {
						session: null,
						lockTimeoutMs: 0,
						hasMnemonic: false,
						hasUnlockedSeed: false
					};
					let response: unknown = { ok: true };
					if (typeof _message === 'object' && _message !== null) {
						const type: unknown = Reflect.get(_message, 'type');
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
				lastError: undefined
			},
			storage: {
				local: storageLocal
			},
			alarms: {
				clear: vi.fn(async () => true),
				create: vi.fn(),
				onAlarm: { addListener: vi.fn() }
			}
		};

		const isChrome = (_ignoreValue: unknown): _ignoreValue is typeof chrome => true;
		if (isChrome(mockChrome)) {
			vi.stubGlobal('chrome', mockChrome);
		}

		// Seed a locked session
		localStore.set(SESSION_STORAGE_KEY, {
			account: { publicKeyString: TEST_ACCOUNT },
			network: 'test',
			isLocked: true,
			failedAttempts: 0,
			lockoutUntil: null,
			nextAttemptAllowedAt: null,
			walletId: 'wallet-id'
		});

		localStore.set(LOCK_EXPIRY_STORAGE_KEY, null);

		// Seed wallet metadata so unlockSession can resolve the wallet before applying rate limiting
		localStore.set(WALLETS_KEY, [
			{ id: 'wallet-id', name: 'Primary Wallet', address: TEST_ACCOUNT }
		]);

		({ sessionController } = await import('~/background/session-controller'));
		await sessionController.ensureInitialised();
	});

	afterEach(() => {
		deleteChromeGlobal();
		vi.useRealTimers();
	});

	it('applies progressive delay after failed unlock attempts', async () => {
		const attempt = async () => {
			const { result } = await sessionController.unlockSession('wrong-password');
			return (result);
		};

		const first = await attempt();
		expect(first.success).toBe(false);
		expect(first.error).toMatch(/Incorrect password/);

		const second = await attempt();
		expect(second.success).toBe(false);
		expect(second.error).toMatch(/Wait \d+s before trying again|Please wait \d+ second/);
	});
});
