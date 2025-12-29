/* eslint-disable @typescript-eslint/no-unsafe-assignment */
import { describe, expect, it, vi } from 'vitest';

type KeetaNetClientModule = {
	lib: {
		Account: { [key: string]: unknown };
		[key: string]: unknown;
	};
	[key: string]: unknown;
};

vi.mock('@keetanetwork/keetanet-client', async (importOriginal: () => Promise<KeetaNetClientModule>) => {
	const actual = await importOriginal();
	const mockedModule: KeetaNetClientModule = {
		...actual,
		lib: {
			...actual.lib,
			Account: {
				...actual.lib.Account,
				fromPublicKeyString: vi.fn((key: string) => ({
					publicKeyString: key,

					assertAccount(): unknown {
						return (this);
					}
				})),
				isInstance: vi.fn((val: unknown) => !!val && typeof val === 'object' && 'assertAccount' in val)
			}
		}
	};

	return (mockedModule);
});

import type { UserClient } from '@keetanetwork/keetanet-client';
import {
	quoteOperationFee as quoteOperationFeeBase,
	type TokenAddress
} from '@keetanetwork/wallet-core';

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

const makeStubBuilder = (): StubBuilder & { spies: { [key: string]: ReturnType<typeof vi.fn> }} => {
	const spies = {
		computeBlocks: vi.fn(async () => ({ blocks: ['stub-block'] })),
		updateAccounts: vi.fn(),
		modifyTokenSupply: vi.fn(),
		setInfo: vi.fn(),
		updatePermissions: vi.fn(),
		send: vi.fn(),
		generateIdentifier: vi.fn(() => ({
			account: {
				publicKeyString: 'pending-token-account',
				assertAccount: function() { return (this); }
			}
		}))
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

	return (builder);
};

const makeStubClient = (builder: StubBuilder, feeAmount: bigint, baseTokenAddress?: TokenAddress): UserClient => {
	// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
	const client = {
		initBuilder() {
			return (builder);
		},
		async getQuotes(_ignoreBlocks: unknown[]) {
			return ([
				{ fee: { amount: feeAmount.toString() }}
			]);
		},
		account: {
			assertAccount: function() { return (this); },
			isIdentifier: () => false
		},
		baseToken: baseTokenAddress ?? 'base-token'
	} as unknown as UserClient;

	return (client);
};

interface LocalQuoteOperationFeeOptions {
	client: UserClient;
	operation: string;
	token?: TokenAddress;
	amount?: bigint;
	recipient?: string;
	accessMode?: 'public' | 'private';
	targetAccount?: string;
}

type QuoteOperationFee = (options: LocalQuoteOperationFeeOptions) => Promise<bigint>;
// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
const quoteOperationFee = quoteOperationFeeBase as unknown as QuoteOperationFee;

function toTokenAddress(val: string): TokenAddress {
	// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
	return (val as unknown as TokenAddress);
}

describe('@keetanetwork/wallet-core fee helpers', () => {
	it('quotes mint operation fees via quoteOperationFee', async () => {
		const builder = makeStubBuilder();
		const client = makeStubClient(builder, 100n);

		const fee = await quoteOperationFee({
			client,
			operation: 'mint',
			token: toTokenAddress('token-address'),
			amount: 10n
		});
		expect(typeof fee).toBe('bigint');

		expect(fee).toBe(100n);
		expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
		expect(builder.spies.modifyTokenSupply).toHaveBeenCalledWith(
			10n,
			expect.objectContaining({ account: 'token-address' })
		);
		expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(1);
	});

	it('quotes send operation fees via quoteOperationFee with base token fallback', async () => {
		const builder = makeStubBuilder();
		const baseTokenAddress = toTokenAddress('keeta_aabw22dlstqgzqrep3vhwbvm7zl3rhlswwkpnq4cwlu73dwvfq2whspbvuewnbi');
		const recipient = 'keeta_recipient_address_string';
		const client = makeStubClient(builder, 250n, baseTokenAddress);

		const fee = await quoteOperationFee({
			client,
			operation: 'send',
			amount: 5n,
			recipient
		});
		expect(typeof fee).toBe('bigint');

		expect(fee).toBe(250n);
		expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
		const anyRecipient: unknown = expect.anything();
		expect(builder.spies.send).toHaveBeenCalledWith(anyRecipient, 5n, baseTokenAddress);
		expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(1);
	});

	it('quotes burn operation fees via quoteOperationFee', async () => {
		const builder = makeStubBuilder();
		const client = makeStubClient(builder, 200n);

		const fee = await quoteOperationFee({
			client,
			operation: 'burn',
			token: toTokenAddress('token-address'),
			amount: 5n
		});
		expect(typeof fee).toBe('bigint');

		expect(fee).toBe(200n);
		expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
		expect(builder.spies.modifyTokenSupply).toHaveBeenCalledWith(
			-5n,
			expect.objectContaining({ account: 'token-address' })
		);
		expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(1);
	});

	it('quotes distribute operation fees via quoteOperationFee', async () => {
		const builder = makeStubBuilder();
		const client = makeStubClient(builder, 150n);

		const fee = await quoteOperationFee({
			client,
			operation: 'distribute',
			token: toTokenAddress('token-address'),
			amount: 7n,
			recipient: 'keeta_recipient_address_string'
		});
		expect(typeof fee).toBe('bigint');

		expect(fee).toBe(150n);
		expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
		const distributeRecipient: unknown = expect.anything();
		expect(builder.spies.send).toHaveBeenCalledWith(distributeRecipient, 7n, 'token-address');
		expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(1);
	});

	it('quotes setInfo operation fees via quoteOperationFee', async () => {
		const builder = makeStubBuilder();
		const client = makeStubClient(builder, 300n);

		const fee = await quoteOperationFee({
			client,
			operation: 'setInfo',
			token: toTokenAddress('token-address'),
			accessMode: 'public'
		});
		expect(typeof fee).toBe('bigint');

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
			token: toTokenAddress('token-address'),
			targetAccount: 'keeta_permissions_target_address'
		});
		expect(typeof fee).toBe('bigint');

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
		expect(typeof fee).toBe('bigint');

		expect(fee).toBe(500n);
		expect(builder.spies.updateAccounts).toHaveBeenCalledTimes(1);
		expect(builder.spies.generateIdentifier).toHaveBeenCalledTimes(1);
		expect(builder.spies.setInfo).toHaveBeenCalledTimes(1);
		expect(builder.spies.modifyTokenSupply).toHaveBeenCalledWith(
			42n,
			expect.objectContaining({
				account: expect.objectContaining({ publicKeyString: 'pending-token-account' })
			})
		);
		expect(builder.spies.updatePermissions).toHaveBeenCalledTimes(1);
		// computeBlocks is called once in createToken path and once inside quoteBuilderFee
		expect(builder.spies.computeBlocks).toHaveBeenCalledTimes(2);
	});
});
