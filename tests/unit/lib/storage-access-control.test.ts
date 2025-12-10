/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/* eslint-disable @typescript-eslint/no-unsafe-member-access */
/* eslint-disable @typescript-eslint/no-unsafe-call */
/* eslint-disable @typescript-eslint/no-unsafe-return */
/* eslint-disable @typescript-eslint/no-unsafe-argument */



import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
	setStorageAccess,
	getStorageAccess,
	extractPublishIdentifier,
	type StorageAccessMode,
	type StorageAccessInfo
} from '~/lib/storage-access-control';
import * as KeetaNet from '@keetanetwork/keetanet-client';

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
	assertSignerAccount: vi.fn((account) => account)
}));

vi.mock('~/lib/permissions-utils', () => ({
	toBaseFlagNames: vi.fn((flags) => flags || [])
}));

describe('Storage Access Control', () => {
	describe('extractPublishIdentifier', () => {
		it('should extract hash from voteStaple result', () => {
			const result = {
				voteStaple: {
					blocksHash: {
						toString: () => 'hash-from-vote-staple'
					}
				}
			} as any;

			const identifier = extractPublishIdentifier(result);
			expect(identifier).toBe('hash-from-vote-staple');
		});

		it('should extract hash from blocks result', () => {
			const result = {
				blocks: [
					{
						hash: {
							toString: () => 'hash-from-blocks'
						}
					}
				]
			} as any;

			const identifier = extractPublishIdentifier(result);
			expect(identifier).toBe('hash-from-blocks');
		});

		it('should return "pending" when no hash available', () => {
			const result = {} as any;
			const identifier = extractPublishIdentifier(result);
			expect(identifier).toBe('pending');
		});

		it('should return "pending" when hash has no toString method', () => {
			const result = {
				voteStaple: {
					blocksHash: {  // Missing toString
					}
				}
			} as any;

			const identifier = extractPublishIdentifier(result);
			expect(identifier).toBe('pending');
		});

		it('should prefer voteStaple over blocks', () => {
			const result = {
				voteStaple: {
					blocksHash: {
						toString: () => 'vote-hash'
					}
				},
				blocks: [
					{
						hash: {
							toString: () => 'block-hash'
						}
					}
				]
			} as any;

			const identifier = extractPublishIdentifier(result);
			expect(identifier).toBe('vote-hash');
		});

		it('should handle empty blocks array', () => {
			const result = {
				blocks: []
			} as any;

			const identifier = extractPublishIdentifier(result);
			expect(identifier).toBe('pending');
		});
	});

	describe('setStorageAccess', () => {
		let mockUserClient: any;
		let mockBuilder: any;
		let mockAccount: any;
		let mockStorageAccount: any;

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
							toString: () => 'tx-hash-123'
						}
					}
				})
			};

			// Mock KeetaNet.lib.Account.fromPublicKeyString
			vi.spyOn(KeetaNet.lib.Account, 'fromPublicKeyString').mockReturnValue(mockStorageAccount);

			// Mock KeetaNet.lib.Permissions
			vi.spyOn(KeetaNet.lib, 'Permissions').mockImplementation(function(this: any, flags: string[]) {
				this.flags = flags;
				return (this);
			} as any);
		});

		it('should set storage to public mode', async () => {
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
		});

		it('should set storage to private mode', async () => {
			const result = await setStorageAccess(
				mockUserClient,
				'storage-address',
				'private'
			);

			expect(result).toBe('tx-hash-123');
			expect(mockBuilder.setInfo).toHaveBeenCalled();
		});

		it('should preserve storage name and description', async () => {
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
		});

		it('should handle null metadata gracefully', async () => {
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
		});

		it('should throw error when state fetch fails', async () => {
			mockUserClient.state.mockRejectedValue(new Error('Network error'));

			await expect(
				setStorageAccess(mockUserClient, 'storage-address', 'public')
			).rejects.toThrow('Failed to set storage access to public');
		});

		it('should throw error when publish fails', async () => {
			mockUserClient.publishBuilder.mockRejectedValue(new Error('Publish failed'));

			await expect(
				setStorageAccess(mockUserClient, 'storage-address', 'public')
			).rejects.toThrow('Failed to set storage access to public');
		});

		it('should call computeBlocks before publishing', async () => {
			await setStorageAccess(mockUserClient, 'storage-address', 'public');

			expect(mockBuilder.computeBlocks).toHaveBeenCalled();
			expect(mockUserClient.publishBuilder).toHaveBeenCalledAfter(mockBuilder.computeBlocks);
		});

		it('should update accounts context with signer', async () => {
			await setStorageAccess(mockUserClient, 'storage-address', 'public');

			expect(mockBuilder.updateAccounts).toHaveBeenCalledWith({
				account: mockAccount,
				signer: mockAccount
			});
		});
	});

	describe('getStorageAccess', () => {
		let mockUserClient: any;
		let mockStorageAccount: any;

		beforeEach(() => {
			vi.clearAllMocks();

			mockStorageAccount = {
				publicKey: 'storage-public-key'
			};

			mockUserClient = {
				state: vi.fn()
			};

			vi.spyOn(KeetaNet.lib.Account, 'fromPublicKeyString').mockReturnValue(mockStorageAccount);
		});

		it('should return public mode when ACCESS flag present', async () => {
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
		});

		it('should return private mode when ACCESS flag absent', async () => {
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
		});

		it('should handle null defaultPermission', async () => {
			mockUserClient.state.mockResolvedValue({
				info: {
					defaultPermission: null
				}
			});

			const result = await getStorageAccess(mockUserClient, 'storage-address');

			expect(result.mode).toBe('private');
		});

		it('should handle undefined flags', async () => {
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
		});

		it('should handle empty flags array', async () => {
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
		});

		it('should throw error when state fetch fails', async () => {
			mockUserClient.state.mockRejectedValue(new Error('Network error'));

			await expect(
				getStorageAccess(mockUserClient, 'storage-address')
			).rejects.toThrow('Failed to get storage access');
		});

		it('should call state with correct account', async () => {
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
