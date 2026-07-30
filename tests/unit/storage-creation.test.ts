import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createStorageAccount, estimateCreateStorageFee } from '~/lib/storage-creation';
import type { UserClient } from '@keetanetwork/keetanet-client';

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
				return (value);
			}
			if (Array.isArray(value) && value.every((flag) => typeof flag === 'string')) {
				return (new MockPermissions(value));
			}
			if (Array.isArray(value) && Array.isArray(value[0])) {
				const flags = value[0];
				const isStringArray = (v: unknown[]): v is string[] => v.every(item => typeof item === 'string');
				if (isStringArray(flags)) {
					return (new MockPermissions(flags));
				}
			}
			return (new MockPermissions([]));
		}

		static BaseSet = {
			Create: (flags: string[]) => flags
		};
	};

	return ({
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
						return (value);
					}
					interface ValWithPK { publicKeyString: { get: () => string }}
					const isValWithPK = (v: unknown): v is ValWithPK =>
						!!v && typeof v === 'object' && 'publicKeyString' in v;
					if (isValWithPK(value)) {
						return (value.publicKeyString.get());
					}
					return ('storage_addr_123');
				}),
				fromPublicKeyString: vi.fn((str: string) => ({
					__isMockAccount: true,
					publicKeyString: { get: () => str },
					publicKey: { toString: () => str },
					keyType: 'STORAGE'
				}))
			},
			Permissions: MockPermissions
		}
	});
});

// Mock dependencies
vi.mock('~/lib/public-key-utils', () => ({
	normalizeAccountPublicKey: vi.fn((_ignore: unknown) => 'storage_addr_123')
}));
vi.mock('~/lib/secure-logger', () => ({
	secureLogger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() }
}));

describe('Storage Creation Service', () => {
	let mockClient: UserClient;
	let mockBuilder: ReturnType<UserClient['initBuilder']>;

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
			updatePermissions: vi.fn(),
			blocks: []
		} as any;

		mockClient = {
			account: {
				__isMockAccount: true,
				publicKeyString: { get: () => 'owner' } as any,
				publicKey: { toString: () => 'owner' } as any,
				isIdentifier: vi.fn(() => false) as any,
				hasPrivateKey: true,
				assertAccount: vi.fn(function(this: unknown) { return (this); })
			},
			initBuilder: vi.fn(() => mockBuilder),
			publishBuilder: vi.fn().mockResolvedValue({ hash: 'tx_hash' }),
			// The fee comes from what representatives quote, not from an
			// undocumented field on the builder.
			getQuotes: vi.fn().mockResolvedValue([{ fee: { amount: 500n }}])
		} as any;
	});

	describe('createStorageAccount', () => {
		it('normalizes storage name correctly', async () => {
			const setInfoSpy = vi.spyOn(mockBuilder, 'setInfo');
			await createStorageAccount({
				client: mockClient,
				name: '  My Storage_123  ',
				description: 'desc',
				metadata: '',
				permissions: []
			});

			// Normalization strips numbers regex: /[^A-Z_]/g
			// My Storage_123 -> MY_STORAGE
			expect(setInfoSpy).toHaveBeenCalledWith(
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
			const publishSpy = vi.spyOn(mockClient, 'publishBuilder');
			const result = await createStorageAccount({
				client: mockClient,
				name: 'TEST',
				description: 'desc',
				metadata: '',
				permissions: []
			});

			expect(result).toBe('storage_addr_123');
			expect(publishSpy).toHaveBeenCalled();
		});

		it('throws error if client is missing', async () => {
			await expect(createStorageAccount({
				// @ts-expect-error - Testing invalid input
				client: null,
				name: 'TEST',
				description: '',
				metadata: '',
				permissions: []
			})).rejects.toThrow(/wallet is required/);
		});
	});

	describe('estimateCreateStorageFee', () => {
		// '' means "could not determine", and callers must render it differently
		// from a real zero. Reporting '0' told users storage creation was free,
		// so the balance failure at publish looked unprovoked.
		it('reports an unknown fee, not zero, when the client is missing', async () => {
			const fee = await estimateCreateStorageFee({
				// @ts-expect-error - Testing invalid input
				client: null,
				name: 'TEST',
				description: '',
				metadata: '',
				permissions: []
			});
			expect(fee).toBe('');
		});

		it('returns the fee quoted by the representatives', async () => {
			const computeSpy = vi.spyOn(mockBuilder, 'computeBlocks');
			const fee = await estimateCreateStorageFee({
				client: mockClient,
				name: 'TEST',
				description: '',
				metadata: '',
				permissions: []
			});

			expect(fee).toBe('500');
			expect(computeSpy).toHaveBeenCalled();
		});

		it('reports an unknown fee, not zero, when quoting fails', async () => {
			vi.spyOn(mockClient, 'getQuotes').mockRejectedValue(new Error('network down'));

			const fee = await estimateCreateStorageFee({
				client: mockClient,
				name: 'TEST',
				description: '',
				metadata: '',
				permissions: []
			});

			expect(fee).toBe('');
		});
	});
});
