import { describe, it, expect, beforeEach, vi, type MockInstance } from 'vitest';
import {
	setStorageAccess,
	getStorageAccess,
	extractPublishIdentifier
} from '~/features/storage/model/storage-access-control';
import type { StorageAccessMode, StorageAccessInfo } from '~/features/storage/model/storage-types';
import * as KeetaNet from '@keetanetwork/keetanet-client';

interface MockBuilder {
	updateAccounts: ReturnType<typeof vi.fn>;
	setInfo: ReturnType<typeof vi.fn>;
	computeBlocks: ReturnType<typeof vi.fn>;
}

interface MockUserClient {
	account: { publicKey: string };
	initBuilder: ReturnType<typeof vi.fn>;
	state: ReturnType<typeof vi.fn>;
	publishBuilder: ReturnType<typeof vi.fn>;
}

// Mock dependencies
vi.mock('~/lib/secure-logger', () => ({
	secureLogger: {
		info: vi.fn(),
		debug: vi.fn(),
		error: vi.fn(),
		warn: vi.fn()
	}
}));

vi.mock('~/lib/keeta-account-types', () => ({
	assertSignerAccount: vi.fn((account: unknown) => (account))
}));

vi.mock('~/lib/permissions-utils', () => ({
	toBaseFlagNames: vi.fn((flags: unknown) => {
		if (Array.isArray(flags)) {
			const isStringArray = (v: unknown[]): v is string[] =>
				v.every(item => typeof item === 'string');
			if (isStringArray(flags)) {
				return (flags);
			}
		}
		return ([]);
	})
}));

describe('Storage Access Control', () => {
	describe('extractPublishIdentifier', () => {
		it('should extract hash from voteStaple result', () => {
			const result = {
				voteStaple: {
					blocksHash: {
						toString: () => ('hash-from-vote-staple')
					}
				},
				publish: true,
				from: 'direct' as const
			};

			const castToParams = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof extractPublishIdentifier>[0] => true;
			if (castToParams(result)) {
				const identifier = extractPublishIdentifier(result);
				expect(identifier).toBe('hash-from-vote-staple');
			}
		});

		it('should extract hash from blocks result', () => {
			const result = {
				blocks: [
					{
						hash: {
							toString: () => ('hash-from-blocks')
						}
					}
				],
				publish: true,
				from: 'publish-aid' as const
			};

			const castToParams = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof extractPublishIdentifier>[0] => true;
			if (castToParams(result)) {
				const identifier = extractPublishIdentifier(result);
				expect(identifier).toBe('hash-from-blocks');
			}
		});

		it('should return "pending" when no hash available', () => {
			const result = {
				publish: true,
				from: 'direct' as const
			};
			const castToParams = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof extractPublishIdentifier>[0] => true;
			if (castToParams(result)) {
				const identifier = extractPublishIdentifier(result);
				expect(identifier).toBe('pending');
			}
		});

		it('should return "pending" when hash has no toString method', () => {
			const result = {
				voteStaple: {
					blocksHash: {  // Missing toString
					}
				},
				publish: true,
				from: 'direct' as const
			};

			const castToParams = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof extractPublishIdentifier>[0] => true;
			if (castToParams(result)) {
				const identifier = extractPublishIdentifier(result);
				expect(identifier).toBe('pending');
			}
		});

		it('should prefer voteStaple over blocks', () => {
			const result = {
				voteStaple: {
					blocksHash: {
						toString: () => ('vote-hash')
					}
				},
				blocks: [
					{
						hash: {
							toString: () => ('block-hash')
						}
					}
				],
				publish: true,
				from: 'direct' as const
			};

			const castToParams = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof extractPublishIdentifier>[0] => true;
			if (castToParams(result)) {
				const identifier = extractPublishIdentifier(result);
				expect(identifier).toBe('vote-hash');
			}
		});

		it('should handle empty blocks array', () => {
			const result = {
				blocks: [],
				publish: true,
				from: 'publish-aid' as const
			};

			const castToParams = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof extractPublishIdentifier>[0] => true;
			if (castToParams(result)) {
				const identifier = extractPublishIdentifier(result);
				expect(identifier).toBe('pending');
			}
		});
	});

	describe('setStorageAccess', () => {
		let mockUserClient: MockUserClient;
		let mockBuilder: MockBuilder;
		let mockAccount: { publicKey: string };
		let mockStorageAccount: { publicKey: string };

		beforeEach(() => {
			vi.clearAllMocks();

			mockAccount = {
				publicKey: 'user-public-key'
			};

			mockStorageAccount = {
				publicKey: 'storage-public-key'
			};

			mockBuilder = {
				updateAccounts: vi.fn(),
				setInfo: vi.fn(),
				computeBlocks: vi.fn().mockResolvedValue(undefined)
			};

			mockUserClient = {
				account: mockAccount,
				initBuilder: vi.fn().mockReturnValue(mockBuilder),
				state: vi.fn().mockResolvedValue({
					info: {
						name: 'Test Storage',
						description: 'Test Description',
						metadata: 'test-metadata',
						defaultPermission: null
					}
				}),
				publishBuilder: vi.fn().mockResolvedValue({
					voteStaple: {
						blocksHash: {
							toString: () => ('tx-hash-123')
						}
					}
				})
			};

			const isAccountCtor = (_ignoreValue: unknown): _ignoreValue is typeof KeetaNet.lib.Account => true;
			if (isAccountCtor(KeetaNet.lib.Account)) {
				const castToAccount = (_ignoreValue: unknown): _ignoreValue is ReturnType<typeof KeetaNet.lib.Account.fromPublicKeyString> => true;
				if (castToAccount(mockStorageAccount)) {
					vi.spyOn(KeetaNet.lib.Account, 'fromPublicKeyString').mockReturnValue(mockStorageAccount);
				}
			}

			const isPermissionsCtor = (_ignoreValue: unknown): _ignoreValue is typeof KeetaNet.lib.Permissions => true;
			if (isPermissionsCtor(KeetaNet.lib.Permissions)) {
				const MockPermissions = function(this: InstanceType<typeof KeetaNet.lib.Permissions>, ..._ignoreArgs: unknown[]) {
					return (this);
				};
				const castToCtor = (_ignoreValue: unknown): _ignoreValue is (new (...args: unknown[]) => InstanceType<typeof KeetaNet.lib.Permissions>) => true;
				if (castToCtor(MockPermissions)) {
					const isPermissionsCtorVal = (_ignoreValue: unknown): _ignoreValue is typeof KeetaNet.lib.Permissions => true;
					if (isPermissionsCtorVal(MockPermissions)) {
						vi.spyOn(KeetaNet.lib, 'Permissions').mockImplementation(MockPermissions);
					}
				}
			}
		});

		it('should set storage to public mode', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				const result = await setStorageAccess(
					mockUserClient,
					'storage-address',
					'public'
				);

				expect(result).toBe('tx-hash-123');
				expect(mockBuilder.updateAccounts).toHaveBeenCalled();
				expect(mockBuilder.setInfo).toHaveBeenCalledWith(
					expect.objectContaining({
						name: 'Test Storage',
						description: 'Test Description'
					}),
					{ account: mockStorageAccount }
				);
				expect(mockUserClient.publishBuilder).toHaveBeenCalledWith(mockBuilder);
			}
		});

		it('should set storage to private mode', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				const result = await setStorageAccess(
					mockUserClient,
					'storage-address',
					'private'
				);

				expect(result).toBe('tx-hash-123');
				expect(mockBuilder.setInfo).toHaveBeenCalled();
			}
		});

		it('should preserve storage name and description', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				mockUserClient.state.mockResolvedValue({
					info: {
						name: 'Custom Storage',
						description: 'Custom Description',
						metadata: 'custom-metadata'
					}
				});

				await setStorageAccess(mockUserClient, 'storage-address', 'public');

				expect(mockBuilder.setInfo).toHaveBeenCalledWith(
					expect.objectContaining({
						name: 'Custom Storage',
						description: 'Custom Description',
						metadata: 'custom-metadata'
					}),
					expect.any(Object)
				);
			}
		});

		it('should handle null metadata gracefully', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				mockUserClient.state.mockResolvedValue({
					info: {
						name: 'Storage',
						description: null,
						metadata: null
					}
				});

				await setStorageAccess(mockUserClient, 'storage-address', 'public');

				expect(mockBuilder.setInfo).toHaveBeenCalledWith(
					expect.objectContaining({
						description: '',
						metadata: ''
					}),
					expect.any(Object)
				);
			}
		});

		it('should throw error when state fetch fails', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				mockUserClient.state.mockRejectedValue(new Error('Network error'));

				await expect(
					setStorageAccess(mockUserClient, 'storage-address', 'public')
				).rejects.toThrow('Failed to set storage access to public');
			}
		});

		it('should throw error when publish fails', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				mockUserClient.publishBuilder.mockRejectedValue(new Error('Publish failed'));

				await expect(
					setStorageAccess(mockUserClient, 'storage-address', 'public')
				).rejects.toThrow('Failed to set storage access to public');
			}
		});

		it('should call computeBlocks before publishing', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				await setStorageAccess(mockUserClient, 'storage-address', 'public');

				expect(mockBuilder.computeBlocks).toHaveBeenCalled();
				const isMock = (_ignoreValue: unknown): _ignoreValue is MockInstance<() => Promise<void>> => true;
				if (isMock(mockBuilder.computeBlocks)) {
					expect(mockUserClient.publishBuilder).toHaveBeenCalledAfter(mockBuilder.computeBlocks);
				}
			}
		});

		it('should update accounts context with signer', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				await setStorageAccess(mockUserClient, 'storage-address', 'public');

				expect(mockBuilder.updateAccounts).toHaveBeenCalledWith({
					account: mockAccount,
					signer: mockAccount
				});
			}
		});
	});

	describe('getStorageAccess', () => {
		let mockUserClient: MockUserClient;
		let mockStorageAccount: { publicKey: string };

		beforeEach(() => {
			vi.clearAllMocks();

			mockStorageAccount = {
				publicKey: 'storage-public-key'
			};

			mockUserClient = {
				account: { publicKey: 'user-pk' },
				state: vi.fn(),
				initBuilder: vi.fn(),
				publishBuilder: vi.fn()
			};

			const isAccountCtor = (_ignoreValue: unknown): _ignoreValue is typeof KeetaNet.lib.Account => true;
			if (isAccountCtor(KeetaNet.lib.Account)) {
				const castToAccount = (_ignoreValue: unknown): _ignoreValue is ReturnType<typeof KeetaNet.lib.Account.fromPublicKeyString> => true;
				if (castToAccount(mockStorageAccount)) {
					vi.spyOn(KeetaNet.lib.Account, 'fromPublicKeyString').mockReturnValue(mockStorageAccount);
				}
			}
		});

		it('should return public mode when ACCESS flag present', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				mockUserClient.state.mockResolvedValue({
					info: {
						defaultPermission: {
							base: {
								flags: ['ACCESS', 'STORAGE_CAN_HOLD', 'STORAGE_DEPOSIT']
							}
						}
					}
				});

				const result = await getStorageAccess(mockUserClient, 'storage-address');

				expect(result.mode).toBe('public');
				expect(result.description).toContain('Public storage');
			}
		});

		it('should return private mode when ACCESS flag absent', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				mockUserClient.state.mockResolvedValue({
					info: {
						defaultPermission: {
							base: {
								flags: ['STORAGE_CAN_HOLD', 'STORAGE_DEPOSIT']
							}
						}
					}
				});

				const result = await getStorageAccess(mockUserClient, 'storage-address');

				expect(result.mode).toBe('private');
				expect(result.description).toContain('Private storage');
			}
		});

		it('should handle null defaultPermission', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				mockUserClient.state.mockResolvedValue({
					info: {
						defaultPermission: null
					}
				});

				const result = await getStorageAccess(mockUserClient, 'storage-address');

				expect(result.mode).toBe('private');
			}
		});

		it('should handle undefined flags', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				mockUserClient.state.mockResolvedValue({
					info: {
						defaultPermission: {
							base: {
								flags: undefined
							}
						}
					}
				});

				const result = await getStorageAccess(mockUserClient, 'storage-address');

				expect(result.mode).toBe('private');
			}
		});

		it('should handle empty flags array', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				mockUserClient.state.mockResolvedValue({
					info: {
						defaultPermission: {
							base: {
								flags: []
							}
						}
					}
				});

				const result = await getStorageAccess(mockUserClient, 'storage-address');

				expect(result.mode).toBe('private');
			}
		});

		it('should throw error when state fetch fails', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				mockUserClient.state.mockRejectedValue(new Error('Network error'));

				await expect(
					getStorageAccess(mockUserClient, 'storage-address')
				).rejects.toThrow('Failed to get storage access');
			}
		});

		it('should call state with correct account', async () => {
			const isClient = (_ignoreValue: unknown): _ignoreValue is KeetaNet.UserClient => true;
			if (isClient(mockUserClient)) {
				mockUserClient.state.mockResolvedValue({
					info: {
						defaultPermission: {
							base: {
								flags: ['ACCESS']
							}
						}
					}
				});

				await getStorageAccess(mockUserClient, 'storage-address');

				expect(mockUserClient.state).toHaveBeenCalledWith({
					account: mockStorageAccount
				});
			}
		});
	});

	describe('StorageAccessMode type safety', () => {
		it('should accept valid access modes', () => {
			const publicMode: StorageAccessMode = 'public';
			const privateMode: StorageAccessMode = 'private';

			expect(publicMode).toBe('public');
			expect(privateMode).toBe('private');
		});
	});

	describe('StorageAccessInfo type safety', () => {
		it('should have correct structure', () => {
			const info: StorageAccessInfo = {
				mode: 'public',
				description: 'Test description'
			};

			expect(info.mode).toBe('public');
			expect(info.description).toBe('Test description');
		});
	});
});
