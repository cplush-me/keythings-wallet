import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { KeetaCapability, CapabilityToken, KeetaNetwork, KeetaNetworkName } from '~/lib/wallet-provider';
import {
  createChromeRuntimeHarness,
  deleteChromeGlobal,
  parseJsonRpcResponse,
} from './helpers/runtime-test-utils';

declare global {
  interface Window {
    chrome: typeof chrome;
  }
}

describe('Wallet Provider API Integration Tests', () => {
  let harness: ReturnType<typeof createChromeRuntimeHarness>;

  const expectLastRequest = (method: string) => {
    expect(harness.sentMessages.length).toBeGreaterThan(0);
    const last = harness.sentMessages[harness.sentMessages.length - 1] as { method?: string; params?: unknown[] } | undefined;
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
    harness = createChromeRuntimeHarness();
    harness.install();
  });

  afterEach(() => {
    harness.teardown();
  });

  describe('Account Management APIs', () => {
    it('requests accounts and validates JSON-RPC envelope', async () => {
      harness.queueResponse({
        jsonrpc: '2.0',
        id: 1,
        result: ['keeta_account_1', 'keeta_account_2'],
      });

      const { response } = await invokeRuntimeMessage('keeta_requestAccounts', []);
      const parsed = parseJsonRpcResponse(response);

      if (!('result' in parsed)) {
        throw new Error('Expected JSON-RPC result payload');
      }
      expect(Array.isArray(parsed.result)).toBe(true);
      expect(parsed.result).toEqual(['keeta_account_1', 'keeta_account_2']);
      expectLastRequest('keeta_requestAccounts');
      expect(harness.sendMessage).toHaveBeenCalledTimes(1);
    });

    it('propagates runtime errors when chrome.runtime.lastError is set', async () => {
      harness.queueRuntimeError('network down');

      await expect(invokeRuntimeMessage('keeta_getAccounts')).rejects.toThrow('network down');
      expect(harness.sendMessage).toHaveBeenCalledTimes(1);
    });

    it('throws when API response is malformed', async () => {
      harness.queueResponse({ jsonrpc: '2.0', id: 99 });

      const { response } = await invokeRuntimeMessage('keeta_getAccount');
      expect(() => parseJsonRpcResponse(response)).toThrow('Invalid JSON-RPC response');
      expectLastRequest('keeta_getAccount');
    });

    it('handles error payloads from the background handler', async () => {
      harness.queueResponse({
        jsonrpc: '2.0',
        id: 42,
        error: { code: 4001, message: 'User rejected request' },
      });

      const { response } = await invokeRuntimeMessage('keeta_requestAccounts');
      const parsed = parseJsonRpcResponse(response);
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

      harness.queueResponse({ jsonrpc: '2.0', id: 7, result: tokens });

      const { response } = await invokeRuntimeMessage('keeta_requestCapabilities', [['sign'] satisfies KeetaCapability[]]);
      const parsed = parseJsonRpcResponse(response);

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

      harness.queueResponse({ jsonrpc: '2.0', id: 8, result: network });

      const { response } = await invokeRuntimeMessage('keeta_getNetwork');
      const parsed = parseJsonRpcResponse(response);

      if (!('result' in parsed)) {
        throw new Error('Expected JSON-RPC result payload');
      }
      expect(parsed.result).toEqual(network);
      expectLastRequest('keeta_getNetwork');
    });

    it('switches network and confirms acknowledgement', async () => {
      harness.queueResponse({ jsonrpc: '2.0', id: 9, result: { ok: true } });

      const { response } = await invokeRuntimeMessage('keeta_switchNetwork', ['main' satisfies KeetaNetworkName]);
      const parsed = parseJsonRpcResponse(response);

      if (!('result' in parsed)) {
        throw new Error('Expected JSON-RPC result payload');
      }
      expect(parsed.result).toEqual({ ok: true });
      expectLastRequest('keeta_switchNetwork');
    });
  });

  describe('Signing and transaction APIs', () => {
    it('requests signatures for arbitrary messages', async () => {
      harness.queueResponse({ jsonrpc: '2.0', id: 11, result: '0xsigned' });

      const message = '0xabc123';
      const { response } = await invokeRuntimeMessage('keeta_signMessage', [message]);
      const parsed = parseJsonRpcResponse(response);

      if (!('result' in parsed)) {
        throw new Error('Expected JSON-RPC result payload');
      }

      expect(parsed.result).toBe('0xsigned');
      const request = expectLastRequest('keeta_signMessage');
      expect(request?.params).toEqual([message]);
    });

    it('submits transactions via keeta_sendTransaction', async () => {
      harness.queueResponse({ jsonrpc: '2.0', id: 12, result: { hash: '0xdeadbeef' } });

      const tx = { to: 'keeta_account', amount: '1.25', token: 'KTA' };
      const { response } = await invokeRuntimeMessage('keeta_sendTransaction', [tx]);
      const parsed = parseJsonRpcResponse(response);

      if (!('result' in parsed)) {
        throw new Error('Expected JSON-RPC result payload');
      }

      expect(parsed.result).toEqual({ hash: '0xdeadbeef' });
      const request = expectLastRequest('keeta_sendTransaction');
      expect(request?.params).toEqual([tx]);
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
