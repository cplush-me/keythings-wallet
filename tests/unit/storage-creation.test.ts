/* eslint-disable */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createStorageAccount, estimateCreateStorageFee } from '~/lib/storage-creation';
import * as KeetaNet from '@keetanetwork/keetanet-client';

// Reuse similar mocks
vi.mock('@keetanetwork/keetanet-client', () => {
	// Defines a mock class for Permissions using functionality that behaves like a constructor
	const MockPermissions = class {
		permissions: string[];
		constructor(perms: string[]) {
			this.permissions = perms;
		}
	};

	return {
		UserClient: {},
		lib: {
			Account: {
				AccountKeyAlgorithm: { STORAGE: 'STORAGE' },
				toPublicKeyString: vi.fn(),
				fromPublicKeyString: vi.fn((str) => ({ publicKey: { toString: () => str } })),
			},
			Permissions: MockPermissions,
		}
	};
});

// Mock dependencies
vi.mock('~/lib/public-key-utils', () => ({
	normalizeAccountPublicKey: vi.fn((acc) => 'storage_addr_123')
}));
vi.mock('~/lib/secure-logger', () => ({
	secureLogger: { error: vi.fn(), warn: vi.fn() }
}));

describe('Storage Creation Service', () => {
	let mockClient: any;
	let mockBuilder: any;

	beforeEach(() => {
		vi.clearAllMocks();

		mockBuilder = {
			updateAccounts: vi.fn(),
			generateIdentifier: vi.fn().mockReturnValue({ account: { publicKey: 'pending_storage' } }),
			computeBlocks: vi.fn(),
			setInfo: vi.fn(),
			transaction: { fee: '500' }
		};

		mockClient = {
			account: {
				publicKey: { toString: () => 'owner' },
				isIdentifier: vi.fn(() => false),
				assertAccount: vi.fn(function (this: any) { return this; })
			},
			initBuilder: vi.fn(() => mockBuilder),
			publishBuilder: vi.fn().mockResolvedValue({ hash: 'tx_hash' })
		};
	});

	describe('createStorageAccount', () => {
		it('normalizes storage name correctly', async () => {
			await createStorageAccount({
				client: mockClient,
				name: '  My Storage_123  ',
				description: 'desc',
				metadata: '',
				permissions: []
			});

			// Normalization strips numbers regex: /[^A-Z_]/g
			// My Storage_123 -> MY_STORAGE
			expect(mockBuilder.setInfo).toHaveBeenCalledWith(
				expect.objectContaining({
					name: 'MY_STORAGE'
				}),
				expect.anything()
			);
		});

		it('defaults name if empty', async () => {
			await createStorageAccount({
				client: mockClient,
				name: '',
				description: 'desc',
				metadata: '',
				permissions: []
			});

			expect(mockBuilder.setInfo).toHaveBeenCalledWith(
				expect.objectContaining({
					name: 'STORAGE_ACCOUNT'
				}),
				expect.anything()
			);
		});

		it('executes publish logic logic', async () => {
			const result = await createStorageAccount({
				client: mockClient,
				name: 'TEST',
				description: 'desc',
				metadata: '',
				permissions: []
			});

			expect(result).toBe('storage_addr_123');
			expect(mockClient.publishBuilder).toHaveBeenCalled();
		});

		it('throws error if client is missing', async () => {
			await expect(createStorageAccount({
				client: null as any,
				name: 'TEST',
				description: '',
				metadata: '',
				permissions: []
			})).rejects.toThrow(/wallet is required/);
		});
	});

	describe('estimateCreateStorageFee', () => {
		it('returns 0 if client is missing', async () => {
			const fee = await estimateCreateStorageFee({
				client: null as any,
				name: 'TEST',
				description: '',
				metadata: '',
				permissions: []
			});
			expect(fee).toBe('0');
		});

		it('returns estimated fee from builder', async () => {
			const fee = await estimateCreateStorageFee({
				client: mockClient,
				name: 'TEST',
				description: '',
				metadata: '',
				permissions: []
			});

			expect(fee).toBe('500');
			expect(mockBuilder.computeBlocks).toHaveBeenCalled();
		});
	});
});
