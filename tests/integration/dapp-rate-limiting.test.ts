/**
 * Rate limiting on the dApp RPC surface.
 *
 * Before this existed, a page could call the background as fast as it liked.
 * The read path merely wasted work, but the approval path was a denial of
 * service against the wallet's own UI: keeta_signMessage in a loop enqueued
 * prompts faster than a user could dismiss them, and a user staring at an
 * endless stack of dialogs is a user who eventually approves one to stop it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KEYTHINGS_CONTENT_BRIDGE_TARGET } from '../../apps/extension/src/lib/wallet-provider';
import { KETA_ERROR_CODES } from '../../apps/extension/src/lib/wallet-provider';
import type { SessionStateSnapshot } from '../../apps/extension/src/lib/session-types';

type RpcResponse = { id: number; error?: { code: number; message: string }; result?: unknown };

type Handler = {
	handleRuntimeMessage(
		message: unknown,
		sender: chrome.runtime.MessageSender,
		sendResponse: (response?: unknown) => void,
	): Promise<void>;
};

const ORIGIN = 'http://localhost:3000';
const PAGE_URL = `${ORIGIN}/`;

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

const deleteChromeGlobal = () => {
	Reflect.deleteProperty(globalThis, 'chrome');
};

const setupChrome = () => {
	const mockWindow = { id: 1 };
	const mockTab = { id: 1 };
	const isWindow = (_ignoreValue: unknown): _ignoreValue is chrome.windows.Window => true;
	const isTab = (_ignoreValue: unknown): _ignoreValue is chrome.tabs.Tab => true;
	if (!isWindow(mockWindow) || !isTab(mockTab)) { throw (new Error('Unreachable')); }

	vi.stubGlobal('chrome', {
		runtime: {
			id: 'test-extension-id',
			onMessage: { addListener: vi.fn() },
			sendMessage: vi.fn((_message: unknown, callback?: (response: unknown) => void) => {
				let response: unknown = { ok: true };
				if (_message && typeof _message === 'object') {
					const type: unknown = Reflect.get(_message, 'type');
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
			lastError: undefined,
			getURL: (url: string) => `chrome-extension://test-extension-id/${url}`
		},
		storage: {
			local: {
				get: vi.fn(async () => ({})),
				set: vi.fn(async () => undefined),
				remove: vi.fn(async () => undefined)
			}
		},
		windows: {
			onRemoved: { addListener: vi.fn() },
			getAll: vi.fn(async () => []),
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
		action: {
			openPopup: vi.fn(async () => undefined)
		}
	});
};

const makeSender = (origin: string, url: string): chrome.runtime.MessageSender => {
	const sender = {
		id: chrome.runtime.id,
		origin,
		url,
		tab: { id: 1, url, active: true, windowId: 1, index: 0, pinned: false, highlighted: true, incognito: false, selected: true, discarded: false, autoDiscardable: false, groupId: -1, frozen: false },
		frameId: 0
	};
	const isSender = (_ignoreValue: unknown): _ignoreValue is chrome.runtime.MessageSender => true;
	if (!isSender(sender)) { throw (new Error('Invalid sender mock')); }
	return (sender);
};

let requestId = 0;

const invokeRpc = async (handler: Handler, method: string, origin = ORIGIN): Promise<RpcResponse> => {
	requestId += 1;
	const message = {
		source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
		type: 'keeta:rpc-request',
		id: requestId,
		method,
		params: [],
		origin,
		pageUrl: PAGE_URL
	} as const;

	return (await new Promise<RpcResponse>((resolve) => {
		void handler
			.handleRuntimeMessage(message, makeSender(origin, PAGE_URL), (response?: unknown) => {
				const isResponse = (v: unknown): v is RpcResponse => typeof v === 'object' && v !== null;
				resolve(isResponse(response) ? response : { id: requestId });
			})
			.catch(() => resolve({ id: requestId }));
	}));
};

const isRateLimited = (response: RpcResponse): boolean =>
	response.error?.code === KETA_ERROR_CODES.RATE_LIMITED;

describe('dApp RPC rate limiting', () => {
	let handler: Handler;

	beforeEach(async () => {
		vi.resetModules();
		deleteChromeGlobal();
		setupChrome();
		requestId = 0;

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

	it('eventually rate-limits a flood of read calls from one origin', async () => {
		let limited = false;

		// Comfortably past the 240/min read budget.
		for (let i = 0; i < 300; i += 1) {
			const response = await invokeRpc(handler, 'keeta_getAccounts');
			if (isRateLimited(response)) {
				limited = true;
				break;
			}
		}

		expect(limited).toBe(true);
	});

	it('rate-limits approval-triggering methods far sooner than reads', async () => {
		let signLimitedAt: number | null = null;

		for (let i = 1; i <= 60; i += 1) {
			const response = await invokeRpc(handler, 'keeta_signMessage');
			if (isRateLimited(response)) {
				signLimitedAt = i;
				break;
			}
		}

		expect(signLimitedAt).not.toBeNull();
		// The approval budget is a small fraction of the read budget; if these
		// ever converge, a page can spam prompts again.
		expect(signLimitedAt ?? Number.MAX_SAFE_INTEGER).toBeLessThan(40);
	});

	it('tracks budgets per origin, so one page cannot starve another', async () => {
		for (let i = 0; i < 40; i += 1) {
			await invokeRpc(handler, 'keeta_signMessage', ORIGIN);
		}

		// A different origin starts with a fresh budget.
		const other = await invokeRpc(handler, 'keeta_getAccounts', 'http://localhost:3001');
		expect(isRateLimited(other)).toBe(false);
	});
});
