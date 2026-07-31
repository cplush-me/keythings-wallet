import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionStateSnapshot } from '../../apps/extension/src/lib/session-types';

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

type Handler = {
	handleRuntimeMessage(
		message: unknown,
		sender: chrome.runtime.MessageSender,
		sendResponse: (response?: unknown) => void,
	): Promise<void>;
};

const makeExtensionSender = (): chrome.runtime.MessageSender => {
	const isSender = (_ignoreValue: unknown): _ignoreValue is chrome.runtime.MessageSender => true;
	const sender = {
		id: chrome.runtime.id,
		origin: `chrome-extension://${chrome.runtime.id}`
	};
	if (!isSender(sender)) { throw (new Error('Invalid extension sender mock')); }
	return (sender);
};

const makeDappSender = (origin: string): chrome.runtime.MessageSender => {
	const isSender = (_ignoreValue: unknown): _ignoreValue is chrome.runtime.MessageSender => true;
	const sender = {
		id: 'other-extension-id',
		origin
	};
	if (!isSender(sender)) { throw (new Error('Invalid dapp sender mock')); }
	return (sender);
};

/**
 * A content script injected by *this* extension into an ordinary website. It
 * reports our own runtime id, so any check based on sender.id alone accepts it.
 * What distinguishes it from a real extension page is its web origin.
 */
const makeContentScriptSender = (origin: string): chrome.runtime.MessageSender => {
	const isSender = (_ignoreValue: unknown): _ignoreValue is chrome.runtime.MessageSender => true;
	const sender = {
		id: chrome.runtime.id,
		origin,
		url: `${origin}/index.html`,
		tab: { id: 7, url: `${origin}/index.html` },
		frameId: 0
	};
	if (!isSender(sender)) { throw (new Error('Invalid content script sender mock')); }
	return (sender);
};

/**
 * The approval UI as it actually runs: openStandalonePopupWindow uses
 * chrome.windows.create({type:'popup'}), and a page in such a window reports a
 * tab. This sender must be ACCEPTED — gating on sender.tab once broke every
 * approve/reject issued from that window.
 */
const makeExtensionWindowSender = (): chrome.runtime.MessageSender => {
	const isSender = (_ignoreValue: unknown): _ignoreValue is chrome.runtime.MessageSender => true;
	const extensionOrigin = `chrome-extension://${chrome.runtime.id}`;
	const sender = {
		id: chrome.runtime.id,
		origin: extensionOrigin,
		url: `${extensionOrigin}/popup.html`,
		tab: { id: 11, url: `${extensionOrigin}/popup.html` },
		frameId: 0
	};
	if (!isSender(sender)) { throw (new Error('Invalid extension window sender mock')); }
	return (sender);
};

const sendExtensionControl = async (
	handler: Handler,
	message: unknown,
	sender: chrome.runtime.MessageSender
): Promise<unknown> => {
	return (await new Promise((resolve) => {
		void handler
			.handleRuntimeMessage(message, sender, (response?: unknown) => resolve(response))
			.catch((error: unknown) => resolve(error));
	}));
};

describe('WalletProviderHandler extension control security', () => {
	let handler: Handler;

	beforeEach(async () => {
		vi.resetModules();
		deleteChromeGlobal();

		// Minimal chrome runtime for tests
		const mockChrome = {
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
				lastError: undefined
			},
			storage: {
				local: {
					get: async () => ({}),
					set: async () => undefined,
					remove: async () => undefined
				}
			}
		};

		const isChrome = (_ignoreValue: unknown): _ignoreValue is typeof chrome => true;
		if (isChrome(mockChrome)) {
			vi.stubGlobal('chrome', mockChrome);
		}

		const mod = await import('~/background/wallet-provider-handler');
		const isHandler = (_ignoreValue: unknown): _ignoreValue is Handler => true;
		if (isHandler(mod.walletProviderHandler)) {
			handler = mod.walletProviderHandler;
		}
	});

	afterEach(() => {
		deleteChromeGlobal();
		vi.restoreAllMocks();
	});

	it('rejects extension control messages from non-extension senders', async () => {
		const message = { type: 'keeta:getPendingApprovals' } as const;

		const response = await sendExtensionControl(handler, message, makeDappSender('https://evil.example'));

		if (response && typeof response === 'object' && 'error' in response) {
			const errorRecord = response['error'];
			const messageText = (typeof errorRecord === 'object' && errorRecord !== null && 'message' in errorRecord && typeof errorRecord.message === 'string')
				? errorRecord.message
				: '';
			expect(messageText).toMatch(/Untrusted sender|UNAUTHORIZED/i);
		} else if (response instanceof Error) {
			expect(response.message).toMatch(/Untrusted sender|UNAUTHORIZED/i);
		} else {
			throw (new Error('Expected error for untrusted extension sender'));
		}
	});

	it.each([
		'keeta:getPendingApprovals',
		'keeta:respondPendingApproval',
		'keeta:respondPendingRequest',
		'keeta:disconnectOrigin'
	])('rejects %s from a content script carrying our own extension id', async (type) => {
		// The previous check compared sender.id only, which a content script on
		// any website satisfies, so these approval-granting messages were not in
		// fact restricted to extension pages.
		const message = { type, approvalId: 'a', requestId: 'r', decision: 'approve', origin: 'https://evil.example' };

		const response = await sendExtensionControl(
			handler,
			message,
			makeContentScriptSender('https://evil.example')
		);

		const messageText = (() => {
			if (response instanceof Error) {
				return (response.message);
			}
			if (response && typeof response === 'object' && 'error' in response) {
				const errorRecord = response['error'];
				if (typeof errorRecord === 'object' && errorRecord !== null && 'message' in errorRecord && typeof errorRecord.message === 'string') {
					return (errorRecord.message);
				}
			}
			return ('');
		})();

		expect(messageText).toMatch(/Untrusted sender|UNAUTHORIZED/i);
	});

	it('accepts extension control messages from the approval window, which reports a tab', async () => {
		const message = { type: 'keeta:getPendingApprovals' } as const;

		const response = await sendExtensionControl(handler, message, makeExtensionWindowSender());

		expect(response).toMatchObject({ type: 'keeta:pending-approvals' });
	});

	it('accepts extension control messages from the extension itself', async () => {
		const message = { type: 'keeta:getPendingApprovals' } as const;

		const response = await sendExtensionControl(handler, message, makeExtensionSender());

		expect(response).toMatchObject({ type: 'keeta:pending-approvals' });
	});

	it('rejects respondPendingApproval with invalid payload', async () => {
		const message = {
			type: 'keeta:respondPendingApproval',
			approvalId: '   ',
			decision: 'approve'
		} as const;

		const response = await sendExtensionControl(handler, message, makeExtensionSender());

		if (response && typeof response === 'object' && 'error' in response) {
			const errorRecord = response['error'];
			const messageText = (typeof errorRecord === 'object' && errorRecord !== null && 'message' in errorRecord && typeof errorRecord.message === 'string')
				? errorRecord.message
				: '';
			expect(messageText).toMatch(
				/Invalid approval response payload/
			);
		} else if (response instanceof Error) {
			expect(response.message).toMatch(/Invalid approval response payload/);
		} else {
			throw (new Error('Expected error for invalid approval payload'));
		}
	});
});
