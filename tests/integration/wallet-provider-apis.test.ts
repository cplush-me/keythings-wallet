import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { KeetaCapability, CapabilityToken, KeetaNetwork, KeetaNetworkName } from '~/lib/wallet-provider';

const JsonRpcSuccessSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.number(),
  result: z.unknown(),
});

const JsonRpcErrorSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.number(),
  error: z.object({
    code: z.number(),
    message: z.string(),
    data: z.unknown().optional(),
  }),
});

type JsonRpcResponse = z.infer<typeof JsonRpcSuccessSchema> | z.infer<typeof JsonRpcErrorSchema>;

declare global {
  interface Window {
    chrome: typeof chrome;
  }
}

const deleteChromeGlobal = () => {
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete (globalThis as Record<string, unknown>).chrome;
};

const parseJsonRpc = (response: unknown): JsonRpcResponse => {
  const success = JsonRpcSuccessSchema.safeParse(response);
  if (success.success && Object.prototype.hasOwnProperty.call(success.data, 'result')) {
    return success.data;
  }

  const failure = JsonRpcErrorSchema.safeParse(response);
  if (failure.success && Object.prototype.hasOwnProperty.call(failure.data, 'error')) {
    return failure.data;
  }

  throw new Error('Invalid JSON-RPC response: missing result and error properties');
};

describe('Wallet Provider API Integration Tests', () => {
  let sendMessageMock: ReturnType<typeof vi.fn>;
  let queuedResponses: Array<
    unknown | ((callback: (response?: unknown) => void) => void)
  >;
  let sentMessages: unknown[];

  const queueResponse = (response: unknown) => {
    queuedResponses.push(response);
  };

  const queueRuntimeError = (message: string) => {
    queuedResponses.push((callback: (response?: unknown) => void) => {
      const runtime = globalThis.chrome.runtime as unknown as { lastError?: chrome.runtime.LastError };
      runtime.lastError = { message } as chrome.runtime.LastError;
      callback(undefined);
      runtime.lastError = undefined;
    });
  };

  const expectLastRequest = (method: string) => {
    expect(sentMessages.length).toBeGreaterThan(0);
    const last = sentMessages[sentMessages.length - 1] as { method?: string } | undefined;
    expect(last).toBeTruthy();
    expect(last?.method).toBe(method);
    return last;
  };

  const invokeRuntimeMessage = async (
    method: string,
    params?: unknown[],
  ): Promise<{ payload: { jsonrpc: '2.0'; id: number; method: string; params?: unknown[] }; response: unknown }> => {
    const { sendRuntimeMessage } = await import('~/lib/runtime-messaging');
    const payload = { jsonrpc: '2.0' as const, id: Date.now(), method, params };
    const response = await sendRuntimeMessage(payload);
    return { payload, response };
  };

  beforeEach(() => {
    vi.resetModules();
    deleteChromeGlobal();

    queuedResponses = [];
    sentMessages = [];

    sendMessageMock = vi.fn((message: unknown, callback: (response?: unknown) => void) => {
      sentMessages.push(message);
      const next = queuedResponses.shift();
      if (typeof next === 'function') {
        (next as (fn: (response?: unknown) => void) => void)(callback);
        return;
      }
      callback(next);
    });

    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: sendMessageMock,
        lastError: undefined,
      },
    });
  });

  afterEach(() => {
    deleteChromeGlobal();
    vi.restoreAllMocks();
  });

  describe('Account Management APIs', () => {
    it('requests accounts and validates JSON-RPC envelope', async () => {
      queueResponse({
        jsonrpc: '2.0',
        id: 1,
        result: ['keeta_account_1', 'keeta_account_2'],
      });

      const { response } = await invokeRuntimeMessage('keeta_requestAccounts', []);
      const parsed = parseJsonRpc(response);

      if (!('result' in parsed)) {
        throw new Error('Expected JSON-RPC result payload');
      }
      expect(Array.isArray(parsed.result)).toBe(true);
      expect(parsed.result).toEqual(['keeta_account_1', 'keeta_account_2']);
      expectLastRequest('keeta_requestAccounts');
      expect(sendMessageMock).toHaveBeenCalledTimes(1);
    });

    it('propagates runtime errors when chrome.runtime.lastError is set', async () => {
      queueRuntimeError('network down');

      await expect(invokeRuntimeMessage('keeta_getAccounts')).rejects.toThrow('network down');
      expect(sendMessageMock).toHaveBeenCalledTimes(1);
    });

    it('throws when API response is malformed', async () => {
      queueResponse({ jsonrpc: '2.0', id: 99 });

      const { response } = await invokeRuntimeMessage('keeta_getAccount');
      expect(() => parseJsonRpc(response)).toThrow('Invalid JSON-RPC response');
      expectLastRequest('keeta_getAccount');
    });

    it('handles error payloads from the background handler', async () => {
      queueResponse({
        jsonrpc: '2.0',
        id: 42,
        error: { code: 4001, message: 'User rejected request' },
      });

      const { response } = await invokeRuntimeMessage('keeta_requestAccounts');
      const parsed = parseJsonRpc(response);
      if (!('error' in parsed)) {
        throw new Error('Expected JSON-RPC error payload');
      }
      expect(parsed.error.code).toBe(4001);
      expect(parsed.error.message).toBe('User rejected request');
    });
  });

  describe('Capability and network APIs', () => {
    it('requests capability tokens and returns normalised data', async () => {
      const tokens: CapabilityToken[] = [
        {
          capability: 'sign',
          token: 'token-1',
          grantedAt: Date.now(),
          expiresAt: null,
        },
      ];

      queueResponse({ jsonrpc: '2.0', id: 7, result: tokens });

      const { response } = await invokeRuntimeMessage('keeta_requestCapabilities', [['sign'] satisfies KeetaCapability[]]);
      const parsed = parseJsonRpc(response);

      if (!('result' in parsed)) {
        throw new Error('Expected JSON-RPC result payload');
      }
      expect(Array.isArray(parsed.result)).toBe(true);
      expect(parsed.result).toEqual(tokens);
      expectLastRequest('keeta_requestCapabilities');
    });

    it('returns network metadata for keeta_getNetwork', async () => {
      const network: KeetaNetwork = {
        chainId: '0x1',
        name: 'testnet',
        rpcUrl: 'https://rpc.test',
        blockExplorerUrl: 'https://explorer.test',
      };

      queueResponse({ jsonrpc: '2.0', id: 8, result: network });

      const { response } = await invokeRuntimeMessage('keeta_getNetwork');
      const parsed = parseJsonRpc(response);

      if (!('result' in parsed)) {
        throw new Error('Expected JSON-RPC result payload');
      }
      expect(parsed.result).toEqual(network);
      expectLastRequest('keeta_getNetwork');
    });

    it('switches network and confirms acknowledgement', async () => {
      queueResponse({ jsonrpc: '2.0', id: 9, result: { ok: true } });

      const { response } = await invokeRuntimeMessage('keeta_switchNetwork', ['main' satisfies KeetaNetworkName]);
      const parsed = parseJsonRpc(response);

      if (!('result' in parsed)) {
        throw new Error('Expected JSON-RPC result payload');
      }
      expect(parsed.result).toEqual({ ok: true });
      expectLastRequest('keeta_switchNetwork');
    });
  });

  it('throws RuntimeMessagingUnavailableError when API is missing', async () => {
    deleteChromeGlobal();
    vi.resetModules();

    const { sendRuntimeMessage, RuntimeMessagingUnavailableError } = await import('~/lib/runtime-messaging');

    await expect(sendRuntimeMessage({ method: 'keeta_getAccounts' })).rejects.toBeInstanceOf(
      RuntimeMessagingUnavailableError,
    );
  });
});
