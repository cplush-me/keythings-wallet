import { describe, it, expect } from 'vitest';

import type { UserClient } from '@keetanetwork/keetanet-client';
import {
	getNormalizedBalances,
	mapHistoryToNormalizedBalances,
	normaliseBalances,
	type HistoryRecord,
	type NormalizedBalance
} from '@keetanetwork/wallet-core';

describe('@keetanetwork/wallet-core balances helpers', () => {
	it('normaliseBalances supports array and map payloads', () => {
		const arrayPayload = [
			{ token: 'token-A', balance: '100', metadata: 'metaA' },
			{ token: 'token-B', balance: 200n }
		];

		const mapPayload: { [key: string]: unknown } = {
			'token-C': { balance: '300', metadata: 'metaC' }
		};

		const recordsFromArray = normaliseBalances(arrayPayload);
		const recordsFromMap = normaliseBalances(mapPayload);

		expect(recordsFromArray).toHaveLength(2);
		expect(recordsFromArray[0]).toMatchObject<Partial<HistoryRecord>>({ token: 'token-A', balance: 100n });
		expect(recordsFromArray[1]).toMatchObject<Partial<HistoryRecord>>({ token: 'token-B', balance: 200n });

		expect(recordsFromMap).toHaveLength(1);
		expect(recordsFromMap[0]).toMatchObject<Partial<HistoryRecord>>({ token: 'token-C', balance: 300n });
	});

	it('mapHistoryToNormalizedBalances filters invalid entries and preserves metadata/raw', () => {
		const records: HistoryRecord[] = [
			{ token: 'token-A', balance: 10n, metadata: 'metaA', raw: { foo: 'bar' }},
			{ token: 'token-B', balance: 0n, raw: {}},
			// Invalid entries that should be dropped
			{
				token: undefined,
				balance: 1n,
				raw: {}
			},
			{
				token: 'token-C',
				balance: 'not-bigint',
				raw: {}
			}
		];

		const normalized: NormalizedBalance[] = mapHistoryToNormalizedBalances(records);

		expect(normalized).toHaveLength(2);
		expect(normalized[0]).toMatchObject<Partial<NormalizedBalance>>({ token: 'token-A', balance: 10n, metadata: 'metaA' });
		expect(normalized[0].raw).toEqual({ foo: 'bar' });
		expect(normalized[1]).toMatchObject<Partial<NormalizedBalance>>({ token: 'token-B', balance: 0n });
	});

	it('getNormalizedBalances prefers client.allBalances when available', async () => {
		const calls: string[] = [];

		// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
		const client = {
			baseToken: 'base-token',
			async balance() {
				calls.push('balance');
				return (999n);
			},
			async allBalances() {
				calls.push('allBalances');
				return ([
					{ token: 'base-token', balance: '42', metadata: 'meta-base' }
				]);
			}
		} as unknown as UserClient;

		const result = await getNormalizedBalances(client);

		expect(result).toHaveLength(1);
		expect(result[0]).toMatchObject<Partial<NormalizedBalance>>({ token: 'base-token', balance: 42n, metadata: 'meta-base' });
		expect(calls).toContain('allBalances');
		expect(calls).not.toContain('balance');
	});

	it('getNormalizedBalances falls back to balance() when allBalances is missing', async () => {
		// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
		const client = {
			baseToken: 'base-token',
			async balance(token: unknown) {
				expect(token).toBe('base-token');
				return (123n);
			}
		} as unknown as UserClient;

		const result = await getNormalizedBalances(client);

		expect(result).toHaveLength(1);
		expect(result[0]).toMatchObject<Partial<NormalizedBalance>>({ token: 'base-token', balance: 123n });
	});

	it('getNormalizedBalances returns empty array when baseToken is missing', async () => {
		// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
		const client = {
			baseToken: undefined,
			async balance() {
				throw (new Error('balance() should not be called when baseToken is missing'));
			}
		} as unknown as UserClient;

		const result = await getNormalizedBalances(client);

		expect(result).toEqual([]);
	});
});
