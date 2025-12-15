/* eslint-disable */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createStorageAccount, estimateCreateStorageFee } from '~/lib/storage-creation';
import * as KeetaNet from '@keetanetwork/keetanet-client';

// Reuse similar mocks
vi.mock('@keetanetwork/keetanet-client', () => {
	const isMockAccount = (value: unknown): boolean =>
		typeof value === 'object' && value !== null && '__isMockAccount' in value;

	// Defines a mock class for Permissions using functionality that behaves like a constructor
	const MockPermissions = class {
		public base: { flags: string[] };
		constructor(flags: string[] = []) {
			this.base = { flags };
		}
		static FromAcceptedTypes(value: unknown): InstanceType<typeof MockPermissions> {
			if (value instanceof MockPermissions) {
				return(value);
			}
			if (Array.isArray(value) && value.every((flag) => typeof flag === 'string')) {
				return(new MockPermissions(value));
			}
			if (Array.isArray(value) && Array.isArray(value[0])) {
				return(new MockPermissions((value[0] as unknown[]).filter((flag): flag is string => typeof flag === 'string')));
			}
			return(new MockPermissions([]));
		}
		static BaseSet = {
			Create: (flags: string[]) => flags
		};
	};

	return {
		UserClient: {},
		lib: {
			Block: {
				AdjustMethod: {
					ADD: 'ADD',
					SUBTRACT: 'SUBTRACT',
					SET: 'SET'
				}
			},
			Account: {
				AccountKeyAlgorithm: {
					STORAGE: 'STORAGE',
					TOKEN: 'TOKEN',
					NETWORK: 'NETWORK',
					MULTISIG: 'MULTISIG',
					ECDSA_SECP256K1: 'ECDSA_SECP256K1',
					ED25519: 'ED25519',
					ECDSA_SECP256R1: 'ECDSA_SECP256R1'
				},
				isInstance: vi.fn((value: unknown) => isMockAccount(value)),
				toPublicKeyString: vi.fn((value: unknown) => {
					if (typeof value === 'string') {
						return(value);
					}
					if (
						value &&
						typeof value === 'object' &&
						'publicKeyString' in value &&
						typeof (value as { publicKeyString?: { get?: () => string } }).publicKeyString?.get === 'function'
					) {
						return((value as { publicKeyString: { get: () => string } }).publicKeyString.get());
					}
					return('storage_addr_123');
				}),
				fromPublicKeyString: vi.fn((str) => ({
					__isMockAccount: true,
					publicKeyString: { get: () => str },
					publicKey: { toString: () => str },
					keyType: 'STORAGE'
				})),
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
	secureLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() }
}));

describe('Storage Creation Service', () => {
	let mockClient: any;
	let mockBuilder: any;

	beforeEach(() => {
		vi.clearAllMocks();

		const mockStorageAccount = {
			__isMockAccount: true,
			publicKeyString: { get: () => 'storage_addr_123' },
			publicKey: { toString: () => 'storage_addr_123' }
		};

		mockBuilder = {
			updateAccounts: vi.fn(),
			generateIdentifier: vi.fn().mockReturnValue({ account: mockStorageAccount }),
			computeBlocks: vi.fn(),
			setInfo: vi.fn(),
			transaction: { fee: '500' }
		};

		mockClient = {
			account: {
				__isMockAccount: true,
				publicKeyString: { get: () => 'owner' },
				publicKey: { toString: () => 'owner' },
				isIdentifier: vi.fn(() => false),
				hasPrivateKey: true,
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

		it('rejects empty name', async () => {
			await expect(createStorageAccount({
				client: mockClient,
				name: '',
				description: 'desc',
				metadata: '',
				permissions: []
			})).rejects.toThrow(/Storage name is required/);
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
