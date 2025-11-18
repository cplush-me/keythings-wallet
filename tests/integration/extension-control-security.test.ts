import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const deleteChromeGlobal = () => {
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete (globalThis as Record<string, unknown>).chrome;
};

type Handler = {
  handleRuntimeMessage(
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void,
  ): Promise<void>;
};

const makeExtensionSender = (): chrome.runtime.MessageSender => ({
  id: (globalThis.chrome as typeof chrome).runtime.id,
  origin: `chrome-extension://${(globalThis.chrome as typeof chrome).runtime.id}`,
} as chrome.runtime.MessageSender);

const makeDappSender = (origin: string): chrome.runtime.MessageSender => ({
  id: 'other-extension-id',
  origin,
} as chrome.runtime.MessageSender);

const sendExtensionControl = async (
  handler: Handler,
  message: unknown,
  sender: chrome.runtime.MessageSender,
): Promise<unknown> => {
  return new Promise((resolve) => {
    void handler
      .handleRuntimeMessage(message as never, sender, (response?: unknown) => resolve(response))
      .catch((error: unknown) => resolve(error));
  });
};

describe('WalletProviderHandler extension control security', () => {
  let handler: Handler;

  beforeEach(async () => {
    vi.resetModules();
    deleteChromeGlobal();

    // Minimal chrome runtime for tests
    vi.stubGlobal('chrome', {
      runtime: {
        id: 'test-extension-id',
        onMessage: { addListener: vi.fn() },
      },
      storage: {
        local: {
          get: async () => ({}),
          set: async () => undefined,
          remove: async () => undefined,
        },
      },
    } as unknown as typeof chrome);

    const mod = await import('~/background/wallet-provider-handler');
    handler = mod.walletProviderHandler as unknown as Handler;
  });

  afterEach(() => {
    deleteChromeGlobal();
    vi.restoreAllMocks();
  });

  it('rejects extension control messages from non-extension senders', async () => {
    const message = { type: 'keeta:getPendingApprovals' } as const;

    const response = await sendExtensionControl(handler, message, makeDappSender('https://evil.example'));

    if (response && typeof response === 'object' && 'error' in response) {
      expect((response as { error: { message: string } }).error.message).toMatch(/Untrusted sender|UNAUTHORIZED/i);
    } else if (response instanceof Error) {
      expect(response.message).toMatch(/Untrusted sender|UNAUTHORIZED/i);
    } else {
      throw new Error('Expected error for untrusted extension sender');
    }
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
      decision: 'approve',
    } as const;

    const response = await sendExtensionControl(handler, message, makeExtensionSender());

    if (response && typeof response === 'object' && 'error' in response) {
      expect((response as { error: { message: string } }).error.message).toMatch(
        /Invalid approval response payload/,
      );
    } else if (response instanceof Error) {
      expect(response.message).toMatch(/Invalid approval response payload/);
    } else {
      throw new Error('Expected error for invalid approval payload');
    }
  });
});
