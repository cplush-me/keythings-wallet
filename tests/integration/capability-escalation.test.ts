/**
 * An origin the user approved must not be able to widen what it is allowed to
 * do just by asking.
 *
 * 'read' is implied by connecting — the user agreed the site could see the
 * wallet — so re-prompting to read is noise. 'transact' is not implied: it was
 * previously auto-granted the first time an approved origin asked for it, which
 * meant a site approved for a narrower set could pick up transaction capability
 * with no prompt at all.
 *
 * These tests drive the real approval flow rather than asserting on internals:
 * the request is started, the pending approval is read back over the same
 * extension-control surface the popup uses, and a decision is delivered.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionStateSnapshot } from '../../apps/extension/src/lib/session-types';

/**
 * The real secure store derives an Argon2id key and persists through IndexedDB,
 * neither of which resolves under jsdom. What is under test here is which
 * capabilities require the user's consent, not how the resulting token is
 * encrypted at rest, so an in-memory stand-in keeps the flow moving without
 * weakening what is being asserted.
 */
const secretStore = new Map<string, unknown>();

vi.mock('../../apps/extension/src/lib/secure-store', () => ({
	runSecureStoreEffect: async (effect: () => unknown) => (await effect()),
	secureStoreSetEffect: (key: string, value: unknown) => () => {
		secretStore.set(key, value);
		return (undefined);
	},
	secureStoreGetEffect: (key: string) => () => (secretStore.get(key) ?? null),
	secureStoreRemoveEffect: (key: string) => () => {
		secretStore.delete(key);
		return (undefined);
	}
}));

const ORIGIN = 'http://localhost:3000';
const PAGE_URL = `${ORIGIN}/`;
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

type PendingApproval = { id: string; origin: string; requestedCapabilities?: string[] };

type Handler = {
	ensureCapabilities(
		origin: string,
		pageUrl: string | null,
		capabilities: ('read' | 'sign' | 'transact' | 'network')[],
	): Promise<void>;
	handleRuntimeMessage(
		message: unknown,
		sender: chrome.runtime.MessageSender,
		sendResponse: (response?: unknown) => void,
	): Promise<void>;
};

const deleteChromeGlobal = () => {
	Reflect.deleteProperty(globalThis, 'chrome');
};

/** An extension page, which is what the approval UI is. */
const extensionSender = (): chrome.runtime.MessageSender => {
	const origin = `chrome-extension://${chrome.runtime.id}`;
	const sender = { id: chrome.runtime.id, origin, url: `${origin}/popup.html` };
	const isSender = (_ignoreValue: unknown): _ignoreValue is chrome.runtime.MessageSender => true;
	if (!isSender(sender)) { throw (new Error('Invalid sender mock')); }
	return (sender);
};

describe('capability escalation', () => {
	let handler: Handler;
	let localStore: Map<string, unknown>;

	const sendExtensionMessage = async (message: unknown): Promise<unknown> =>
		(await new Promise((resolve) => {
			void handler
				.handleRuntimeMessage(message, extensionSender(), (response?: unknown) => resolve(response))
				.catch((error: unknown) => resolve(error));
		}));

	const listPendingApprovals = async (): Promise<PendingApproval[]> => {
		const response = await sendExtensionMessage({ type: 'keeta:getPendingApprovals' });
		if (response && typeof response === 'object' && 'approvals' in response) {
			const approvals = Reflect.get(response, 'approvals');
			return (Array.isArray(approvals) ? (approvals as PendingApproval[]) : []);
		}
		return ([]);
	};

	/** Waits for the approval flow to surface a prompt, then answers it. */
	const answerNextApproval = async (decision: 'approve' | 'reject'): Promise<PendingApproval | null> => {
		for (let attempt = 0; attempt < 60; attempt += 1) {
			const approvals = await listPendingApprovals();
			const pending = approvals.find((approval) => (approval.origin === ORIGIN));
			if (pending) {
				await sendExtensionMessage({
					type: 'keeta:respondPendingApproval',
					approvalId: pending.id,
					decision
				});
				return (pending);
			}
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
		return (null);
	};

	const seedApprovedOrigin = (capabilities: { [key: string]: unknown }) => {
		const now = Date.now();
		localStore.set(ORIGIN_PERMISSIONS_KEY, {
			[ORIGIN]: { approved: true, approvedAt: now, lastUsed: now, capabilities }
		});
	};

	beforeEach(async () => {
		vi.resetModules();
		deleteChromeGlobal();
		localStore = new Map();

		const storageLocal = {
			get: vi.fn(async (keys?: string[] | { [key: string]: unknown }) => {
				if (!keys) { return (Object.fromEntries(localStore)); }
				if (Array.isArray(keys)) {
					const result: { [key: string]: unknown } = {};
					for (const key of keys) { result[key] = localStore.get(key); }
					return (result);
				}
				return ({});
			}),
			set: vi.fn(async (items: { [key: string]: unknown }) => {
				for (const [key, value] of Object.entries(items)) { localStore.set(key, value); }
			}),
			remove: vi.fn(async (keys: string | string[]) => {
				for (const key of (Array.isArray(keys) ? keys : [keys])) { localStore.delete(key); }
			})
		};

		const mockWindow = { id: 1 };
		const mockTab = { id: 1 };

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
					if (callback) { queueMicrotask(() => callback(response)); }
					return (undefined);
				}),
				lastError: undefined,
				getURL: (url: string) => `chrome-extension://test-extension-id/${url}`
			},
			storage: { local: storageLocal, session: storageLocal },
			windows: {
				onRemoved: { addListener: vi.fn() },
				getAll: vi.fn(async () => []),
				getLastFocused: vi.fn(async () => mockWindow),
				update: vi.fn(async () => mockWindow),
				create: vi.fn(async () => mockWindow),
				get: vi.fn(async () => mockWindow)
			},
			tabs: {
				onRemoved: { addListener: vi.fn() },
				query: vi.fn(async () => []),
				update: vi.fn(async () => mockTab),
				sendMessage: vi.fn(async () => undefined)
			},
			action: { openPopup: vi.fn(async () => undefined) },
			sidePanel: { open: vi.fn(async () => undefined) }
		});

		const mod = await import('../../apps/extension/src/background/wallet-provider-handler');
		const isHandler = (_ignoreValue: unknown): _ignoreValue is Handler => true;
		if (isHandler(mod.walletProviderHandler)) {
			handler = mod.walletProviderHandler;
		}
	});

	afterEach(() => {
		deleteChromeGlobal();
		vi.restoreAllMocks();
	});

	it('does not grant transact to an approved origin without asking the user', async () => {
		// Approved, but only ever granted read.
		seedApprovedOrigin({
			read: { tokenHash: 'deadbeef', grantedAt: Date.now(), expiresAt: null }
		});

		const pending = handler.ensureCapabilities(ORIGIN, PAGE_URL, ['transact']);
		const settled = pending.then(() => 'resolved' as const).catch(() => 'rejected' as const);

		const prompt = await answerNextApproval('reject');

		// The prompt is the point: silently auto-granting would produce none.
		expect(prompt).not.toBeNull();
		expect(prompt?.requestedCapabilities).toContain('transact');
		await expect(settled).resolves.toBe('rejected');

		// And the refusal must not have been persisted as a grant.
		const permissions = localStore.get(ORIGIN_PERMISSIONS_KEY);
		const record = permissions && typeof permissions === 'object'
			? Reflect.get(permissions, ORIGIN)
			: null;
		const capabilities = record && typeof record === 'object'
			? Reflect.get(record, 'capabilities')
			: null;
		const transactGrant = capabilities && typeof capabilities === 'object'
			? Reflect.get(capabilities, 'transact')
			: undefined;
		expect(transactGrant).toBeUndefined();
	});

	it('still grants read to an approved origin without a prompt', async () => {
		// Connecting already means "this site may see my wallet", so re-asking
		// for read would be noise. This guards against over-correcting.
		seedApprovedOrigin({});

		await expect(handler.ensureCapabilities(ORIGIN, PAGE_URL, ['read'])).resolves.toBeUndefined();

		const approvals = await listPendingApprovals();
		expect(approvals.filter((approval) => (approval.origin === ORIGIN))).toHaveLength(0);
	});
});
