/* eslint-disable */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createTokenWithMetadata } from '~/lib/token-creation';
import * as KeetaNet from '@keetanetwork/keetanet-client';

// Mock the KeetaNet client and library
vi.mock('@keetanetwork/keetanet-client', () => {
    const isMockAccount = (value: unknown): boolean =>
        typeof value === 'object' && value !== null && '__isMockAccount' in value;

    const mockBuilder = {
        updateAccounts: vi.fn(),
        generateIdentifier: vi.fn(),
        computeBlocks: vi.fn(),
        setInfo: vi.fn(),
        modifyTokenSupply: vi.fn(),
        updatePermissions: vi.fn(),
    };

    const mockClient = {
        account: {
            publicKey: { toString: () => 'owner_address' },
            sign: vi.fn()
        },
        initBuilder: vi.fn(() => mockBuilder),
        publishBuilder: vi.fn().mockResolvedValue({ hash: 'tx_hash' })
    };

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
                AccountKeyAlgorithm: { TOKEN: 'TOKEN' },
                isInstance: vi.fn((value: unknown) => isMockAccount(value)),
                toPublicKeyString: vi.fn((acc) => 'token_address'),
                fromPublicKeyString: vi.fn((str) => ({
                    __isMockAccount: true,
                    publicKeyString: { get: () => str },
                    publicKey: { toString: () => str }
                })),
                generate: vi.fn()
            },
            Permissions: MockPermissions,
            Block: { AdjustMethod: { ADD: 'ADD' } },
            Utils: {
                Buffer: {
                    EncodeBase64: vi.fn(() => 'base64_encoded_metadata')
                }
            }
        }
    };
});

describe('Token Creation Service', () => {
    let mockClient: any;
    let mockBuilder: any;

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
        };

        mockClient = {
            account: {
                __isMockAccount: true,
                publicKeyString: { get: () => 'owner_address' },
                publicKey: { toString: () => 'owner_address' },
                isIdentifier: vi.fn(() => false),
                hasPrivateKey: true,
                assertAccount: vi.fn(function (this: any) { return this; })
            },
            initBuilder: vi.fn(() => mockBuilder),
            publishBuilder: vi.fn().mockResolvedValue({ hash: 'tx_hash' })
        };
    });

    it('successfully creates a token with public access', async () => {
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

        expect(mockBuilder.generateIdentifier).toHaveBeenCalled();
        expect(mockBuilder.setInfo).toHaveBeenCalledWith(
            expect.objectContaining({
                name: 'TST',
                description: 'Test Token',
                metadata: expect.any(String)
            }),
            expect.anything()
        );
        expect(mockBuilder.modifyTokenSupply).toHaveBeenCalledWith(1000n, expect.anything());
        expect(mockBuilder.updatePermissions).toHaveBeenCalled();
    });

    it('creates a token with valid icon data (SVG)', async () => {
        await createTokenWithMetadata({
            client: mockClient,
            name: 'SVG Token',
            initialSupply: 100n,
            icon: {
                type: 'svg',
                svgData: '<svg>...</svg>'
            }
        });

        expect(mockBuilder.setInfo).toHaveBeenCalled();
    });

    it('throws error if adminAddress is invalid', async () => {
        const KeetaLib = KeetaNet.lib as any;
        KeetaLib.Account.fromPublicKeyString.mockImplementationOnce(() => {
            throw new Error('Invalid address');
        });

        await expect(createTokenWithMetadata({
            client: mockClient,
            name: 'Bad Admin',
            initialSupply: 100n,
            adminAddress: 'invalid_address'
        })).rejects.toThrow(/Admin address is invalid/);
    });

    it('handles private access mode correctly', async () => {
        await createTokenWithMetadata({
            client: mockClient,
            name: 'Private Token',
            initialSupply: 100n,
            accessMode: 'private'
        });

        // Inspect arguments passed to setInfo to verify permissions were created empty
        const setInfoCall = mockBuilder.setInfo.mock.calls[0][0];
        expect(setInfoCall.defaultPermission.permissions).toEqual([]);
    });
});
