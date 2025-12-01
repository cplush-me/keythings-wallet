import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KEYTHINGS_CONTENT_BRIDGE_TARGET } from '~/lib/wallet-provider';
import type {
  BuilderNetworkFeeSummary,
  BuilderSummaryWarning,
  PendingBuilderPublishRequest,
  PendingDappRequest
} from '~/types/dapp-requests';
import type { SessionStateSnapshot } from '~/lib/session-types';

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

type Handler = {
  handleRuntimeMessage(
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void
  ): Promise<void>;
  listPendingDappRequests(): Promise<PendingDappRequest[]>;
};

const deleteChromeGlobal = () => {
  Reflect.deleteProperty(globalThis as Record<string, unknown>, 'chrome');
};

const setupChromeForBuilder = () => {
    vi.stubGlobal('chrome', {
      runtime: {
        id: 'test-extension-id',
        onMessage: { addListener: vi.fn() },
        sendMessage: vi.fn((_message: unknown, callback?: (response: unknown) => void) => {
          let response: unknown = { ok: true };

          if (_message && typeof _message === 'object' && 'type' in _message) {
            const type = (_message as { type?: string }).type;
            if (type === 'keeta:session:get-state') {
              response = { ok: true, state: defaultSessionState };
            } else if (type === 'keeta:session:get-secrets') {
              response = { ok: true, state: defaultSessionState, secrets: { mnemonic: null, unlockedSeed: null } };
            }
          }

          if (callback) {
            queueMicrotask(() => callback(response));
          }

          return undefined;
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
      update: vi.fn(async () => ({} as chrome.windows.Window)),
      create: vi.fn(async () => ({ id: 1 } as chrome.windows.Window)),
      get: vi.fn(async () => ({ id: 1 } as chrome.windows.Window))
    },
    tabs: {
      onRemoved: { addListener: vi.fn() },
      query: vi.fn(async () => []),
      update: vi.fn(async () => ({} as chrome.tabs.Tab)),
      sendMessage: vi.fn(async () => undefined)
    },
    action: {
      openPopup: vi.fn(async () => undefined)
    }
  } as unknown as typeof chrome);
};

const makeSender = (): chrome.runtime.MessageSender => ({
  id: (globalThis.chrome as typeof chrome).runtime.id,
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
    groupId: -1,
    windowId: 1
  }
} as chrome.runtime.MessageSender);

describe('WalletProviderHandler builder publish integration', () => {
  let handler: Handler;
  let inMemoryRequests: PendingDappRequest[];

  beforeEach(async () => {
    vi.resetModules();
    deleteChromeGlobal();
    setupChromeForBuilder();

    // Stub dappRequestStore to avoid IndexedDB and use in-memory storage instead
    const dappStoreModule = await import('~/lib/dapp-request-store');
    const dappStore = dappStoreModule.dappRequestStore as unknown as {
      initialize: () => Promise<void>;
      addRequest: (request: PendingDappRequest) => Promise<void>;
      getAllRequests: () => Promise<PendingDappRequest[]>;
      removeRequest: (id: string) => Promise<void>;
      clearAll: () => Promise<void>;
    };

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

    const mod = await import('~/background/wallet-provider-handler');
    handler = mod.walletProviderHandler as unknown as Handler;

    const handlerAny = handler as unknown as {
      assertOriginApproved: (origin: string) => Promise<void>;
      ensureCapabilities: (origin: string, pageUrl: string | null, caps: string[]) => Promise<void>;
      touchOrigin: (origin: string) => Promise<void>;
      getWalletLockedState: () => Promise<boolean | null | undefined>;
      openWalletWindow: (forceCreate: boolean) => Promise<void>;
      waitForRequestCompletion: (id: string) => Promise<string>;
      estimateBuilderNetworkFee: (
        operations: { [key: string]: unknown }[],
        warnings: BuilderSummaryWarning[]
      ) => Promise<BuilderNetworkFeeSummary | null>;
      prepareBuilderExecution: (
        operations: { [key: string]: unknown }[],
        options?: { computeBlocksAfterGenerateIdentifier?: boolean }
      ) => Promise<{
        client: { publishBuilder: (builder: unknown) => Promise<unknown>; baseToken?: unknown };
        builder: unknown;
        generatedAccount: unknown;
      }>;
      getKeetaTokenMetadata: (token: unknown) => Promise<unknown>;
    };

    vi.spyOn(handlerAny, 'assertOriginApproved').mockResolvedValue(undefined);
    vi.spyOn(handlerAny, 'ensureCapabilities').mockResolvedValue(undefined);
    vi.spyOn(handlerAny, 'touchOrigin').mockResolvedValue(undefined);
    vi.spyOn(handlerAny, 'getWalletLockedState').mockResolvedValue(false);
    vi.spyOn(handlerAny, 'openWalletWindow').mockResolvedValue(undefined);
    vi.spyOn(handlerAny, 'waitForRequestCompletion').mockResolvedValue('test-request-id');

    const networkFee: BuilderNetworkFeeSummary = {
      amount: '1000',
      formatted: '0.000001000 KTA',
      token: 'keeta_token',
      decimalPlaces: 9,
      fieldType: 'decimalPlaces',
      ticker: 'KTA'
    };

    vi.spyOn(handlerAny, 'estimateBuilderNetworkFee').mockResolvedValue(networkFee);
    vi.spyOn(handlerAny, 'prepareBuilderExecution').mockResolvedValue({
      client: {
        baseToken: 'keeta_token',
        publishBuilder: vi.fn().mockResolvedValue({ hash: '0xdeadbeef' })
      },
      builder: {},
      generatedAccount: null
    });
    vi.spyOn(handlerAny, 'getKeetaTokenMetadata').mockResolvedValue(null);
  });

  afterEach(() => {
    deleteChromeGlobal();
    vi.restoreAllMocks();
  });

  it('queues a builderPublish pending request with normalized summary and network fee', async () => {
    const operations: Array<Record<string, unknown>> = [
      {
        type: 'send',
        to: { publicKeyString: 'keeta_recipient' },
        amount: '1.25',
        token: { publicKeyString: 'keeta_token' }
      },
      {
        type: 'receive',
        from: { publicKeyString: 'keeta_sender' },
        amount: '5',
        token: { publicKeyString: 'keeta_token' }
      }
    ];

    const message = {
      source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
      type: 'keeta:rpc-request',
      id: Date.now(),
      method: 'keeta_builder_publish',
      params: [operations],
      origin: ORIGIN,
      pageUrl: PAGE_URL
    } as const;

    const sender = makeSender();

    await handler.handleRuntimeMessage(message, sender, () => {});

    const allRequests = await handler.listPendingDappRequests();
    const builderRequests = allRequests.filter(
      (req): req is PendingBuilderPublishRequest => req.requestType === 'builderPublish'
    );

    expect(builderRequests).toHaveLength(1);
    const pending = builderRequests[0];

    expect(pending.origin).toBe(ORIGIN);
    expect(pending.pageUrl).toBe(PAGE_URL);

    const { summary } = pending;

    expect(summary.hasSendOperations).toBe(true);
    expect(summary.hasReceiveOperations).toBe(true);
    expect(summary.totalOperations).toBe(2);
    expect(summary.sendOperations).toHaveLength(1);
    expect(summary.receiveOperations).toHaveLength(1);
    expect(summary.transfers).toHaveLength(2);

    expect(summary.sendOperations[0]).toMatchObject({
      to: 'keeta_recipient',
      amount: '1.25',
      token: 'keeta_token'
    });

    expect(summary.receiveOperations[0]).toMatchObject({
      from: 'keeta_sender',
      amount: '5',
      token: 'keeta_token'
    });

    expect(summary.networkFee).toEqual(
      expect.objectContaining({
        amount: '1000',
        decimalPlaces: 9,
        fieldType: 'decimalPlaces',
        ticker: 'KTA'
      })
    );
  });
});
