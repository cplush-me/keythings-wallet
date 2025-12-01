import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KEYTHINGS_CONTENT_BRIDGE_TARGET } from '~/lib/wallet-provider';
import type { SessionStateSnapshot } from '~/lib/session-types';

type RpcErrorResponse = { id: number; error: { code: number; message: string } };

type Handler = {
  handleRuntimeMessage(
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ): Promise<void>;
};

const ORIGIN_DEV = 'http://localhost:3000';

const defaultSessionState: SessionStateSnapshot = {
  session: {
    account: { publicKeyString: 'keeta_account' },
    network: 'test',
    isLocked: false,
    failedAttempts: 0,
    lockoutUntil: null,
    nextAttemptAllowedAt: null,
    walletId: null,
  },
  lockTimeoutMs: 5 * 60 * 1000,
  hasMnemonic: false,
  hasUnlockedSeed: false,
};

const deleteChromeGlobal = () => {
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete (globalThis as Record<string, unknown>).chrome;
};

const setupChrome = () => {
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
      getURL: (url: string) => `chrome-extension://test-extension-id/${url}`,
    },
    storage: {
      local: {
        get: vi.fn(async () => ({})),
        set: vi.fn(async () => undefined),
        remove: vi.fn(async () => undefined),
      },
    },
    windows: {
      onRemoved: { addListener: vi.fn() },
      getAll: vi.fn(async () => []),
      update: vi.fn(async () => ({} as chrome.windows.Window)),
      create: vi.fn(async () => ({ id: 1 } as chrome.windows.Window)),
      get: vi.fn(async () => ({ id: 1 } as chrome.windows.Window)),
    },
    tabs: {
      onRemoved: { addListener: vi.fn() },
      query: vi.fn(async () => []),
      update: vi.fn(async () => ({} as chrome.tabs.Tab)),
      sendMessage: vi.fn(async () => undefined),
    },
    action: {
      openPopup: vi.fn(async () => undefined),
    },
  } as unknown as typeof chrome);
};

const makeSender = (origin: string, url: string): chrome.runtime.MessageSender => ({
  id: (globalThis.chrome as typeof chrome).runtime.id,
  origin,
  url,
  tab: {
    id: 1,
    url,
    active: true,
    highlighted: true,
    index: 0,
    pinned: false,
    incognito: false,
    selected: true,
    discarded: false,
    autoDiscardable: true,
    groupId: -1,
    windowId: 1,
  },
} as chrome.runtime.MessageSender);

const invokeRpc = async (
  handler: Handler,
  method: string,
  origin: string,
  url: string,
): Promise<RpcErrorResponse> => {
  const message = {
    source: KEYTHINGS_CONTENT_BRIDGE_TARGET,
    type: 'keeta:rpc-request',
    id: Date.now(),
    method,
    params: [],
    origin,
    pageUrl: url,
  } as const;

  const sender = makeSender(origin, url);

  return new Promise<RpcErrorResponse>((resolve) => {
    void handler
      .handleRuntimeMessage(message, sender, (response?: unknown) => {
        resolve(response as RpcErrorResponse);
      })
      .catch((error: unknown) => {
        // In practice handleRuntimeMessage normalises errors and calls sendResponse
        resolve({ id: 0, error: { code: -1, message: String(error) } });
      });
  });
};

describe('WalletProviderHandler origin allowlist enforcement', () => {
  let handler: Handler;

  beforeEach(async () => {
    vi.resetModules();
    deleteChromeGlobal();
    setupChrome();

    const mod = await import('~/background/wallet-provider-handler');
    handler = mod.walletProviderHandler as unknown as Handler;
  });

  afterEach(() => {
    deleteChromeGlobal();
    vi.restoreAllMocks();
  });

  it('does not fail origin allowlist for arbitrary HTTPS origin', async () => {
    const res = await invokeRpc(
      handler,
      'keeta_getAccounts',
      'https://evil.example.com',
      'https://evil.example.com/',
    );
    if (res && typeof res === 'object' && 'error' in res && res.error) {
      expect(res.error.message).not.toMatch(/Origin is not allowlisted/i);
    }
  });

  it('rejects RPC requests from HTTP origin not in DEV_ORIGINS', async () => {
    const res = await invokeRpc(
      handler,
      'keeta_getAccounts',
      'http://malicious.local:1234',
      'http://malicious.local:1234/',
    );
    expect(res.error.message).toMatch(/HTTP origin not in development whitelist|UNAUTHORIZED/i);
  });

  it('allows localhost:3000 development origin to reach business logic (no allowlist failure)', async () => {
    const res = await invokeRpc(handler, 'keeta_getAccounts', ORIGIN_DEV, `${ORIGIN_DEV}/`);
    // Should not fail due to allowlist. If an error is present, it must not be an allowlist failure.
    if (res && typeof res === 'object' && 'error' in res && res.error) {
      expect(res.error.message).not.toMatch(/Origin is not allowlisted/);
    }
  });
});
