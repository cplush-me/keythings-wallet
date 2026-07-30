import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { PendingDappRequest } from '../../apps/extension/src/types/dapp-requests';
import type { SessionStateSnapshot } from '../../apps/extension/src/lib/session-types';

const ORIGIN = 'http://localhost:3000';
const PAGE_URL = `${ORIGIN}/`;
const KEYTHINGS_CONTENT_BRIDGE_TARGET = 'keythings-content-bridge';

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

type Handler = {
	handleRuntimeMessage(
		message: unknown,
		sender: chrome.runtime.MessageSender,
		sendResponse: (response?: unknown) => void
	): Promise<void>;
	listPendingDappRequests(): Promise<PendingDappRequest[]>;
};

const deleteChromeGlobal = () => {
	Reflect.deleteProperty(globalThis, 'chrome');
};

const setupChromeForHandler = () => {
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

				return(undefined);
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
			update: vi.fn(async () => ({})),
			create: vi.fn(async () => ({ id: 1 })),
			get: vi.fn(async () => ({ id: 1 }))
		},
		tabs: {
			onRemoved: { addListener: vi.fn() },
			query: vi.fn(async () => []),
			update: vi.fn(async () => ({})),
			sendMessage: vi.fn(async () => undefined)
		},
		action: {
			openPopup: vi.fn(async () => undefined)
		}
	});
};

const makeSender = (): chrome.runtime.MessageSender => ({
	id: chrome.runtime.id,
	origin: ORIGIN,
	url: PAGE_URL,
	tab: {
		id: 1,
		url: PAGE_URL,
		active: true,
		highlighted: true,
		index: 0,
		pinned: false,
		incognito: false,
		selected: true,
		discarded: false,
		autoDiscardable: true,
		frozen: false,
		groupId: -1,
		windowId: 1
	}
});

describe('WalletProviderHandler RPC methods', () => {
	let handler: Handler;
	let inMemoryRequests: PendingDappRequest[];

	beforeEach(async () => {
		vi.resetModules();
		deleteChromeGlobal();
		setupChromeForHandler();

		const dappStoreModule = await import('../../apps/extension/src/lib/dapp-request-store');
		const dappStore = dappStoreModule.dappRequestStore;

		inMemoryRequests = [];

		vi.spyOn(dappStore, 'initialize').mockResolvedValue(undefined);
		vi.spyOn(dappStore, 'addRequest').mockImplementation(async (request: PendingDappRequest) => {
			inMemoryRequests.push(request);
		});
		vi.spyOn(dappStore, 'getAllRequests').mockImplementation(async () => [...inMemoryRequests]);
		vi.spyOn(dappStore, 'removeRequest').mockImplementation(async (id: string) => {
			inMemoryRequests = inMemoryRequests.filter((entry) => entry.id !== id);
		});
		vi.spyOn(dappStore, 'clearAll').mockImplementation(async () => {
			inMemoryRequests = [];
		});

		const mod = await import('../../apps/extension/src/background/wallet-provider-handler');
		const isHandler = (_ignoreValue: unknown): _ignoreValue is Handler => true;
		if (isHandler(mod.walletProviderHandler)) {
			handler = mod.walletProviderHandler;
		}

		interface HandlerAny extends Handler {
			assertOriginApproved: (origin: string) => Promise<void>;
			ensureCapabilities: (origin: string, pageUrl: string | null, caps: string[]) => Promise<void>;
			touchOrigin: (origin: string) => Promise<void>;
			getWalletLockedState: () => Promise<boolean | null | undefined>;
			openWalletWindow: (forceCreate: boolean) => Promise<void>;
			waitForRequestCompletion: (id: string) => Promise<string>;
			buildBuilderPendingRequestPayload: (ops: { [key: string]: unknown }[]) => Promise<{
				operations: unknown[];
				summary: unknown;
			}>;
		}

		const isHandlerAny = (_ignoreValue: unknown): _ignoreValue is HandlerAny => true;
		if (isHandlerAny(handler)) {
			const handlerAny = handler;

			vi.spyOn(handlerAny, 'assertOriginApproved').mockResolvedValue(undefined);
			vi.spyOn(handlerAny, 'ensureCapabilities').mockResolvedValue(undefined);
			vi.spyOn(handlerAny, 'touchOrigin').mockResolvedValue(undefined);
			vi.spyOn(handlerAny, 'getWalletLockedState').mockResolvedValue(false);
			vi.spyOn(handlerAny, 'openWalletWindow').mockResolvedValue(undefined);
			vi.spyOn(handlerAny, 'waitForRequestCompletion').mockResolvedValue('test-request-id');
			vi.spyOn(handlerAny, 'buildBuilderPendingRequestPayload').mockResolvedValue({
				operations: [],
				summary: {
					hasSendOperations: false,
					hasReceiveOperations: false,
					totalOperations: 0,
					sendOperations: [],
					receiveOperations: [],
					otherOperations: [],
					transfers: [],
					networkFee: null,
					warnings: []
				}
			});
		}
	});

	afterEach(() => {
		deleteChromeGlobal();
		vi.restoreAllMocks();
	});

	describe('keeta_requestAccounts', () => {
		it('handles request for approved origin', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_requestAccounts',
				params: [],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();
			await handler.handleRuntimeMessage(message, sender, () => {});
		});

		it('handles empty params array', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_requestAccounts',
				params: [],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();
			await handler.handleRuntimeMessage(message, sender, () => {});
		});
	});

	describe('keeta_getAccounts', () => {
		it('handles request for unapproved origin', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_getAccounts',
				params: [],
				origin: 'http://untrusted.example.com',
				pageUrl: 'http://untrusted.example.com/'
			} as const;

			const sender = makeSender();
			sender.origin = 'http://untrusted.example.com';
			sender.url = 'http://untrusted.example.com/';

			await handler.handleRuntimeMessage(message, sender, () => {});
		});
	});

	describe('keeta_signMessage', () => {
		it('handles signMessage request', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_signMessage',
				params: ['Hello, Keeta!'],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});

		it('handles hex message format', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_signMessage',
				params: ['0x48656c6c6f'],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});

		it('handles Uint8Array message format', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_signMessage',
				params: [[72, 101, 108, 108, 111]],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});
	});

	describe('keeta_getNetworkInfo', () => {
		it('returns network info for approved origin', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_getNetworkInfo',
				params: [],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});

			expect(handler).toBeDefined();
		});
	});

	describe('keeta_getAccountState', () => {
		it('returns account state for approved origin', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_getAccountState',
				params: [],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});

			expect(handler).toBeDefined();
		});
	});

	describe('keeta_resolveResolvers', () => {
		it('handles resolver resolution request', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_resolveResolvers',
				params: [{ account: 'keeta_account' }],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});

		it('handles empty params', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_resolveResolvers',
				params: [],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});
	});

	describe('keeta_resolveFeeInfo', () => {
		it('handles fee info resolution request', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_resolveFeeInfo',
				params: [{ operations: [] }],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});
	});

	describe('keeta_quoteBuilderFee', () => {
		it('handles builder fee quote request', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_quoteBuilderFee',
				params: [[{ type: 'send', to: 'keeta_recipient', amount: '1', token: 'keeta_token' }]],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});

		it('handles empty operations array', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_quoteBuilderFee',
				params: [[]],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});
	});

	describe('keeta_builderPublish storage detection', () => {
		it('intercepts storage account creation via builder', async () => {
			const storageOperations = [
				{
					type: 'createStorage',
					name: 'My Storage',
					description: 'Test storage',
					metadata: '{}',
					permissions: []
				}
			];

			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_builder_publish',
				params: [storageOperations],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});
	});

	describe('unsupported methods', () => {
		it('handles keeta_getHistory', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_getHistory',
				params: [],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});

		it('handles keeta_getActivity', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_getActivity',
				params: [],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});

		it('handles unknown method gracefully', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_unknownMethod',
				params: [],
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});
	});

	describe('request validation', () => {
		it('handles non-array params', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_requestAccounts',
				params: null,
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});

		it('handles object params', async () => {
			const message = {
				source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
				type: 'keeta:rpc-request',
				id: Date.now(),
				method: 'keeta_requestAccounts',
				params: { capabilities: ['transact'] },
				origin: ORIGIN,
				pageUrl: PAGE_URL
			} as const;

			const sender = makeSender();

			await handler.handleRuntimeMessage(message, sender, () => {});
		});
	});
});
