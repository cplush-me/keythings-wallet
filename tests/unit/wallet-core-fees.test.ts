import { describe, it, expect, vi } from 'vitest';

vi.mock('@keetanetwork/keetanet-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@keetanetwork/keetanet-client')>();
  return {
    ...actual,
    lib: {
      ...actual.lib,
      Account: {
        ...actual.lib.Account,
        fromPublicKeyString: vi.fn((key: string) => ({
          publicKeyString: key,
          assertAccount: () => ({})
        })),
        isInstance: vi.fn(() => true)
      }
    }
  };
});

import type { UserClient } from '@keetanetwork/keetanet-client';
import { quoteOperationFee, type TokenAddress } from '@keetanetwork/wallet-core';

interface StubBuilder {
  blocks: unknown[];
  computeBlocks: () => Promise<{ blocks: unknown[] }>;
  updateAccounts: (options: { account?: unknown; signer?: unknown }) => void;
  modifyTokenSupply: (value: bigint, options?: { account?: unknown; signer?: unknown }) => void;
  setInfo: (info: unknown, options?: { account?: unknown; signer?: unknown }) => void;
  updatePermissions: (
    principal: unknown,
    permissions: unknown,
    target?: unknown,
    method?: unknown,
    options?: { account?: unknown; signer?: unknown }
  ) => void;
  send: (recipient: unknown, value: bigint, token: unknown) => void;
  generateIdentifier: (type: unknown, options?: { account?: unknown; signer?: unknown }) => { account: unknown };
}

const makeStubBuilder = (): StubBuilder & { spies: Record<string, ReturnType<typeof vi.fn>> } => {
  const spies = {
    computeBlocks: vi.fn(async () => ({ blocks: ['stub-block'] })),
    updateAccounts: vi.fn(),
    modifyTokenSupply: vi.fn(),
    setInfo: vi.fn(),
    updatePermissions: vi.fn(),
    send: vi.fn(),
    generateIdentifier: vi.fn(() => ({ account: 'pending-token-account' }))
  };

  const builder: StubBuilder & { spies: typeof spies } = {
    blocks: ['stub-block'],
    computeBlocks: spies.computeBlocks,
    updateAccounts: spies.updateAccounts,
    modifyTokenSupply: spies.modifyTokenSupply,
    setInfo: spies.setInfo,
    updatePermissions: spies.updatePermissions,
    send: spies.send,
    generateIdentifier: spies.generateIdentifier,
    spies
  };

  return builder;
};

const makeStubClient = (builder: StubBuilder, feeAmount: bigint, baseTokenAddress?: TokenAddress): UserClient => {
  const client = {
    initBuilder() {
      return builder;
    },
    async getQuotes(_blocks: unknown[]) {
      return [
        { fee: { amount: feeAmount.toString() } }
      ];
    },
    account: {
      assertAccount: () => ({})
    },
    baseToken: baseTokenAddress || 'base-token' as unknown as TokenAddress
  } as unknown as UserClient;

  return client;
};

describe('@keetanetwork/wallet-core fee helpers', () => {
  it('quotes mint operation fees via quoteOperationFee', async () => {
    const builder = makeStubBuilder();
    const client = makeStubClient(builder, 100n);

    const fee = await quoteOperationFee({
      client,
      operation: 'mint',
      token: 'token-address' as unknown as TokenAddress,
      amount: 10n
    });

    expect(fee).toBe(100n);
    expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
    expect(builder.spies.modifyTokenSupply).toHaveBeenCalledWith(10n, {
      account: 'token-address',
      signer: expect.anything()
    });
    expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(1);
  });

  it('quotes send operation fees via quoteOperationFee with base token fallback', async () => {
    const builder = makeStubBuilder();
    const baseTokenAddress = 'keeta_aabw22dlstqgzqrep3vhwbvm7zl3rhlswwkpnq4cwlu73dwvfq2whspbvuewnbi' as unknown as TokenAddress;
    const recipient = 'keeta_recipient_address_string';
    const client = makeStubClient(builder, 250n, baseTokenAddress);

    const fee = await quoteOperationFee({
      client,
      operation: 'send',
      amount: 5n,
      recipient
    });

    expect(fee).toBe(250n);
    expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
    expect(builder.spies.send).toHaveBeenCalledWith(expect.anything(), 5n, baseTokenAddress);
    expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(1);
  });

  it('quotes burn operation fees via quoteOperationFee', async () => {
    const builder = makeStubBuilder();
    const client = makeStubClient(builder, 200n);

    const fee = await quoteOperationFee({
      client,
      operation: 'burn',
      token: 'token-address' as unknown as TokenAddress,
      amount: 5n
    });

    expect(fee).toBe(200n);
    expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
    expect(builder.spies.modifyTokenSupply).toHaveBeenCalledWith(-5n, {
      account: 'token-address',
      signer: expect.anything()
    });
    expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(1);
  });

  it('quotes distribute operation fees via quoteOperationFee', async () => {
    const builder = makeStubBuilder();
    const client = makeStubClient(builder, 150n);

    const fee = await quoteOperationFee({
      client,
      operation: 'distribute',
      token: 'token-address' as unknown as TokenAddress,
      amount: 7n,
      recipient: 'keeta_recipient_address_string'
    });

    expect(fee).toBe(150n);
    expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
    expect(builder.spies.send).toHaveBeenCalledWith(expect.anything(), 7n, 'token-address');
    expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(1);
  });

  it('quotes setInfo operation fees via quoteOperationFee', async () => {
    const builder = makeStubBuilder();
    const client = makeStubClient(builder, 300n);

    const fee = await quoteOperationFee({
      client,
      operation: 'setInfo',
      token: 'token-address' as unknown as TokenAddress,
      accessMode: 'public'
    });

    expect(fee).toBe(300n);
    expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
    expect(builder.spies.setInfo).toHaveBeenCalledTimes(1);
    expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(1);
  });

  it('quotes updatePermissions operation fees via quoteOperationFee', async () => {
    const builder = makeStubBuilder();
    const client = makeStubClient(builder, 400n);

    const fee = await quoteOperationFee({
      client,
      operation: 'updatePermissions',
      token: 'token-address' as unknown as TokenAddress,
      targetAccount: 'keeta_permissions_target_address'
    });

    expect(fee).toBe(400n);
    expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
    expect(builder.spies.updatePermissions).toHaveBeenCalledTimes(1);
    expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(1);
  });

  it('quotes createToken operation fees via quoteOperationFee', async () => {
    const builder = makeStubBuilder();
    const client = makeStubClient(builder, 500n);

    const fee = await quoteOperationFee({
      client,
      operation: 'createToken',
      amount: 42n,
      accessMode: 'public'
    });

    expect(fee).toBe(500n);
    expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
    expect(builder.spies.generateIdentifier).toHaveBeenCalledTimes(1);
    expect(builder.spies.setInfo).toHaveBeenCalledTimes(1);
    expect(builder.spies.modifyTokenSupply).toHaveBeenCalledWith(42n, {
      account: 'pending-token-account',
      signer: expect.anything()
    });
    expect(builder.spies.updatePermissions).toHaveBeenCalledTimes(1);
    // computeBlocks is called once in createToken path and once inside quoteBuilderFee
    expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(2);
  });
});
