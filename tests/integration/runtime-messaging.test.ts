import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createChromeRuntimeHarness,
  deleteChromeGlobal,
} from './helpers/runtime-test-utils';

declare global {
  interface Window {
    chrome: typeof chrome;
  }
}

describe('runtime messaging integration', () => {
  let harness: ReturnType<typeof createChromeRuntimeHarness>;

  beforeEach(async () => {
    vi.resetModules();
    deleteChromeGlobal();
    harness = createChromeRuntimeHarness();
  });

  afterEach(() => {
    harness?.teardown();
  });

  it('resolves with the response when messaging succeeds', async () => {
    harness.install();
    harness.queueResponse({ ok: true });

    const { sendRuntimeMessage } = await import('~/lib/runtime-messaging');
    const response = await sendRuntimeMessage<{ ok: boolean }>({ type: 'PING' });

    expect(response).toEqual({ ok: true });
    expect(harness.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('rejects when chrome runtime returns an error', async () => {
    harness.install();
    harness.queueRuntimeError('network down');

    const { sendRuntimeMessage } = await import('~/lib/runtime-messaging');

    await expect(sendRuntimeMessage('ping')).rejects.toThrow('network down');
    expect(harness.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('rejects with RuntimeMessagingUnavailableError when API is missing', async () => {
    const module = await import('~/lib/runtime-messaging');
    await expect(module.sendRuntimeMessage('ping')).rejects.toBeInstanceOf(module.RuntimeMessagingUnavailableError);
  });

  it('rejects when the runtime response times out', async () => {
    harness.install();
    harness.queueResponse(() => {
      // Intentionally never resolve to trigger the timeout.
    });

    const { sendRuntimeMessage } = await import('~/lib/runtime-messaging');

    await expect(
      sendRuntimeMessage('ping', { timeoutMs: 25 }),
    ).rejects.toThrow('Timed out waiting for chrome.runtime.sendMessage');
  });

  it('rejects when the provided AbortSignal is triggered', async () => {
    harness.install();
    harness.queueResponse((callback: (response: unknown) => void) => {
      // Store the callback but never resolve to allow abort to trigger first.
      setTimeout(() => callback({ ok: false }), 100);
    });

    const { sendRuntimeMessage } = await import('~/lib/runtime-messaging');
    const controller = new AbortController();
    const promise = sendRuntimeMessage('ping', { signal: controller.signal });
    controller.abort(new Error('aborted by test'));

    await expect(promise).rejects.toThrow('aborted by test');
    expect(harness.sendMessage).toHaveBeenCalledTimes(1);
  });
});
