import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

declare global {
  interface Window {
    chrome: typeof chrome;
  }
}

const deleteChromeGlobal = () => {
  // Vitest's stubGlobal marks the property configurable, allowing delete.
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete (globalThis as Record<string, unknown>).chrome;
};

describe('runtime messaging integration', () => {
  beforeEach(async () => {
    vi.resetModules();
    deleteChromeGlobal();
  });

  afterEach(() => {
    deleteChromeGlobal();
  });

  it('resolves with the response when messaging succeeds', async () => {
    const sendMessage = vi.fn((_message: unknown, callback: (response?: unknown) => void) => {
      callback({ ok: true });
    });

    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage,
        lastError: undefined,
      },
    });

    const { sendRuntimeMessage } = await import('~/lib/runtime-messaging');
    const response = await sendRuntimeMessage<{ ok: boolean }>({ type: 'PING' });

    expect(response).toEqual({ ok: true });
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it('rejects when chrome runtime returns an error', async () => {
    const sendMessage = vi.fn((_message: unknown, callback: (response?: unknown) => void) => {
    const runtime = globalThis.chrome.runtime as unknown as { lastError?: chrome.runtime.LastError };
    runtime.lastError = { message: 'network down' };
      callback(undefined);
    });

    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage,
        lastError: undefined,
      },
    });

    const { sendRuntimeMessage } = await import('~/lib/runtime-messaging');

    await expect(sendRuntimeMessage('ping')).rejects.toThrow('network down');
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it('rejects with RuntimeMessagingUnavailableError when API is missing', async () => {
    const module = await import('~/lib/runtime-messaging');
    await expect(module.sendRuntimeMessage('ping')).rejects.toBeInstanceOf(module.RuntimeMessagingUnavailableError);
  });
});
