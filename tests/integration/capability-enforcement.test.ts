import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionStateSnapshot } from '../../apps/extension/src/lib/session-types';

const ORIGIN = 'http://localhost:3000';
const ORIGIN_PERMISSIONS_KEY = 'keetaOriginPermissions';

const defaultSessionState: SessionStateSnapshot = {
	session: {
		account: { publicKeyString: 'keeta_account' },
		network: 'test',
		isLocked: false,
		failedAttempts: 0,
		lockoutUntil: null,
		nextAttemptAllowedAt: null,
		walletId: null
	},
	lockTimeoutMs: 5 * 60 * 1000,
	hasMnemonic: false,
	hasUnlockedSeed: false
};

type HandlerWithCapability = {
	requireCapabilityToken(
		origin: string,
		capability: 'read' | 'sign' | 'transact' | 'network',
		providedToken: string | null,
	): Promise<void>;
};

const deleteChromeGlobal = () => {
	Reflect.deleteProperty(globalThis, 'chrome');
};


describe('WalletProviderHandler capability enforcement', () => {
	let handler: HandlerWithCapability;
	let localStore: Map<string, unknown>;

	beforeEach(async () => {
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


		vi.stubGlobal('chrome', {
			runtime: {
				id: 'test-extension-id',
				onMessage: { addListener: vi.fn() },
				sendMessage: vi.fn((_message: unknown, callback?: (response: unknown) => void) => {
					let response: unknown = { ok: true };

					if (_message && typeof _message === 'object' && 'type' in _message) {
						const type = Reflect.get(_message, 'type');
						if (type === 'keeta:session:get-state') {
							response = { ok: true, state: defaultSessionState };
						} else if (type === 'keeta:session:get-secrets') {
							response = { ok: true, state: defaultSessionState, secrets: { mnemonic: null, unlockedSeed: null }};
						}
					}

					if (callback) {
						queueMicrotask(() => callback(response));
					}

					return (undefined);
				}),
				lastError: undefined
			},
			storage: {
				local: storageLocal
			}
		});

		const mod = await import('~/background/wallet-provider-handler');
		// @ts-expect-error - Checking generic handler without asserting
		handler = mod.walletProviderHandler;
	});

	afterEach(() => {
		deleteChromeGlobal();
		vi.restoreAllMocks();
	});

	it('rejects when capability grant is missing for the origin', async () => {
		localStore.set(ORIGIN_PERMISSIONS_KEY, {
			[ORIGIN]: {
				approved: true,
				approvedAt: Date.now(),
				lastUsed: Date.now(),
				capabilities: {}
			}
		});

		await expect(handler.requireCapabilityToken(ORIGIN, 'sign', 'some-token')).rejects.toThrow(
			/Missing sign capability|UNAUTHORIZED/i
		);
	});

	it('rejects when capability token is not provided', async () => {
		const now = Date.now();
		localStore.set(ORIGIN_PERMISSIONS_KEY, {
			[ORIGIN]: {
				approved: true,
				approvedAt: now,
				lastUsed: now,
				capabilities: {
					read: {
						tokenHash: 'deadbeef',
						grantedAt: now,
						expiresAt: now + 60_000
					}
				}
			}
		});

		await expect(handler.requireCapabilityToken(ORIGIN, 'read', null)).rejects.toThrow(
			/read capability token is required|UNAUTHORIZED/i
		);
	});

	it('rejects when capability token hash does not match stored grant', async () => {
		const now = Date.now();
		localStore.set(ORIGIN_PERMISSIONS_KEY, {
			[ORIGIN]: {
				approved: true,
				approvedAt: now,
				lastUsed: now,
				capabilities: {
					sign: {
						tokenHash: 'deadbeef',
						grantedAt: now,
						expiresAt: now + 60_000
					}
				}
			}
		});

		await expect(handler.requireCapabilityToken(ORIGIN, 'sign', 'invalid-token')).rejects.toThrow(
			/sign capability token is invalid|UNAUTHORIZED/i
		);
	});
});
