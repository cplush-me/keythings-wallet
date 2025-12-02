import { describe, it, expect } from 'vitest';

import type { UserClient } from '@keetanetwork/keetanet-client';
import { fetchHistoryPage, type HistoryPageResult } from '@keetanetwork/wallet-core';

const makeStubClient = (
  historyResponse: unknown[],
  filteredMap: Record<string, Array<{ block: unknown; filteredOperations: unknown[] }>> | null
): UserClient => {
  const account = { publicKeyString: 'keeta_account' };

  const client = {
    account,
    async history(_query: unknown): Promise<unknown[]> {
      return historyResponse;
    },
    filterStapleOperations(voteStaples: unknown[], _options: { account: unknown }) {
      // When there is no filtered map (e.g. empty history), this should not be called.
      if (!filteredMap) {
        throw new Error('filterStapleOperations should not be called for empty history');
      }

      // Ensure we received the expected staples
      expect(Array.isArray(voteStaples)).toBe(true);
      return filteredMap;
    }
  } as unknown as UserClient;

  return client;
};

describe('@keetanetwork/wallet-core history helpers', () => {
  it('returns empty result when history API returns no entries', async () => {
    const client = makeStubClient([], null);

    const result: HistoryPageResult = await fetchHistoryPage(client, { depth: 5 });

    expect(result.records).toEqual([]);
    expect(result.cursor).toBeNull();
    expect(result.hasMore).toBe(false);
  });

  it('filters out fee-only blocks using Purpose metadata', async () => {
    const voteStaple = {
      blocksHash: { toString: () => 'staple-fee' },
      blocks: []
    };

    const historyResponse = [
      {
        voteStaple,
        effects: {}
      }
    ];

    const filteredMap = {
      'staple-fee': [
        {
          block: {
            date: new Date(1_000),
            hash: { toString: () => 'block-fee' },
            Purpose: 'FEE'
          },
          filteredOperations: [
            {
              type: 0,
              amount: '10',
              Purpose: 'FEE'
            }
          ]
        }
      ]
    } satisfies Record<string, Array<{ block: unknown; filteredOperations: unknown[] }>>;

    const client = makeStubClient(historyResponse, filteredMap);

    const result: HistoryPageResult = await fetchHistoryPage(client, { depth: 15 });

    expect(result.records).toEqual([]);
    expect(result.cursor).toBeNull();
    expect(result.hasMore).toBe(false);
  });

  it('maps non-fee operations into HistoryRecord with cursor and canonical operation type', async () => {
    const voteStaple = {
      blocksHash: { toString: () => 'staple-normal' },
      blocks: []
    };

    const historyResponse = [
      {
        voteStaple,
        effects: {}
      }
    ];

    const blockDate = new Date(2_000);

    const filteredMap = {
      'staple-normal': [
        {
          block: {
            date: blockDate,
            hash: { toString: () => 'block-normal' },
            Purpose: 'NORMAL'
          },
          filteredOperations: [
            {
              type: 0,
              amount: '1000',
              token: 'token-1'
            }
          ]
        }
      ]
    } satisfies Record<string, Array<{ block: unknown; filteredOperations: unknown[] }>>;

    const client = makeStubClient(historyResponse, filteredMap);

    const result: HistoryPageResult = await fetchHistoryPage(client, { depth: 1 });

    expect(result.records).toHaveLength(1);
    const [record] = result.records;

    expect(record.token).toBe('token-1');
    expect(record.amount).toBe('1000');
    expect(record.operationType).toBe('SEND');
    expect(record.timestamp).toBe(blockDate.getTime());

    expect(result.cursor).toBe('staple-normal');
    expect(result.hasMore).toBe(true);
  });
});
