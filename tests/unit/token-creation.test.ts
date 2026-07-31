import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTokenWithMetadata } from '~/features/tokens/model/token-creation';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { UserClient } from '@keetanetwork/keetanet-client';

// Mock the KeetaNet client and library
vi.mock('@keetanetwork/keetanet-client', () => {
	const isMockAccount = (value: unknown): boolean =>
		typeof value === 'object' && value !== null && '__isMockAccount' in value;

	const MockPermissions = class {
		permissions: string[];
		constructor(perms: string[]) {
			this.permissions = perms;
		}
	};

	return ({
		UserClient: {},
		lib: {
			Account: {
				AccountKeyAlgorithm: { TOKEN: 'TOKEN' },
				isInstance: vi.fn((value: unknown) => isMockAccount(value)),
				toPublicKeyString: vi.fn((_ignore: unknown) => 'token_address'),
				fromPublicKeyString: vi.fn((str: string) => ({
					__isMockAccount: true,
					publicKeyString: { get: () => str },
					publicKey: { toString: () => str }
				})),
				generate: vi.fn()
			},
			Permissions: MockPermissions,
			Block: { AdjustMethod: { ADD: 'ADD' }},
			Utils: {
				Buffer: {
					EncodeBase64: vi.fn(() => 'base64_encoded_metadata')
				}
			}
		}
	});
});

describe('Token Creation Service', () => {
	let mockClient: UserClient;
	let mockBuilder: ReturnType<UserClient['initBuilder']>;

	beforeEach(() => {
		vi.clearAllMocks();

		const mockTokenAccount = {
			__isMockAccount: true,
			publicKeyString: { get: () => 'token_address' },
			publicKey: { toString: () => 'token_address' }
		};

		// Setup mock builder methods
		mockBuilder = {
			updateAccounts: vi.fn(),
			generateIdentifier: vi.fn().mockReturnValue({ account: mockTokenAccount }),
			computeBlocks: vi.fn(),
			setInfo: vi.fn(),
			modifyTokenSupply: vi.fn(),
			updatePermissions: vi.fn(),
			transaction: { fee: '1000' }
		} as any;

		mockClient = {
			account: {
				__isMockAccount: true,
				publicKeyString: { get: () => 'owner_address' } as any,
				publicKey: { toString: () => 'owner_address' } as any,
				isIdentifier: vi.fn(() => false) as any,
				hasPrivateKey: true,
				assertAccount: vi.fn(function(this: unknown) { return (this); })
			},
			initBuilder: vi.fn(() => mockBuilder),
			publishBuilder: vi.fn().mockResolvedValue({ hash: 'tx_hash' })
		} as any;
	});

	it('successfully creates a token with public access', async () => {

		const builder = mockBuilder as any;
		const genSpy = vi.spyOn(builder, 'generateIdentifier');
		const setInfoSpy = vi.spyOn(builder, 'setInfo');
		const supplySpy = vi.spyOn(builder, 'modifyTokenSupply');
		const permsSpy = vi.spyOn(builder, 'updatePermissions');

		const result = await createTokenWithMetadata({
			client: mockClient,
			name: 'Test Token',
			ticker: 'TST',
			initialSupply: 1000n,
			decimalPlaces: 8,
			accessMode: 'public'
		});

		expect(result).toHaveProperty('tokenAddress', 'token_address');
		expect(result).toHaveProperty('transactionHash');

		expect(genSpy).toHaveBeenCalled();
		expect(setInfoSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				name: 'TST',
				description: 'Test Token',
				metadata: expect.any(String)
			}),
			expect.anything()
		);
		expect(supplySpy).toHaveBeenCalledWith(1000n, expect.anything());
		expect(permsSpy).toHaveBeenCalled();
	});

	it('creates a token with valid icon data (SVG)', async () => {

		const setInfoSpy = vi.spyOn(mockBuilder as any, 'setInfo');
		await createTokenWithMetadata({
			client: mockClient,
			name: 'SVG Token',
			initialSupply: 100n,
			icon: {
				type: 'svg',
				svgData: '<svg>...</svg>'
			}
		});

		expect(setInfoSpy).toHaveBeenCalled();
	});

	it('throws error if adminAddress is invalid', async () => {

		vi.spyOn((KeetaNet.lib as any).Account, 'fromPublicKeyString').mockImplementationOnce(() => {
			throw (new Error('Invalid address'));
		});

		await expect(createTokenWithMetadata({
			client: mockClient,
			name: 'Bad Admin',
			initialSupply: 100n,
			adminAddress: 'invalid_address'
		})).rejects.toThrow(/Admin address is invalid/);
	});

	it('handles private access mode correctly', async () => {

		const setInfoSpy = vi.spyOn(mockBuilder as any, 'setInfo');
		await createTokenWithMetadata({
			client: mockClient,
			name: 'Private Token',
			initialSupply: 100n,
			accessMode: 'private'
		});

		// Inspect arguments passed to setInfo to verify permissions were created empty
		// @ts-expect-error - mock argument access
		const setInfoCall: { defaultPermission: { permissions: unknown[] }} = setInfoSpy.mock.calls[0][0];
		expect(setInfoCall.defaultPermission.permissions).toEqual([]);
	});
});
