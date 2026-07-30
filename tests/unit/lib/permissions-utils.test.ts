import { describe, it, expect, vi } from 'vitest';
import {
	toBaseFlagNames,
	toOptionalBaseFlagNames,
	normalizeDefaultPermission,
	ensureDefaultPermission,
	fetchAccountDefaultPermissions,
	type BaseFlagName
} from '~/lib/permissions-utils';
import { Permissions } from '@keetanetwork/wallet-core';

interface MockPermissionsInstance {
	flags: string[];
	hasFlag(flag: string): boolean;
}

// Mock wallet-core module
vi.mock('@keetanetwork/wallet-core', async () => {
	const actual = await vi.importActual('@keetanetwork/wallet-core');

	const MockPermissionsCtor = function(this: MockPermissionsInstance, flags?: string[]) {
		this.flags = flags ?? [];
		this.hasFlag = (flag: string) => this.flags.includes(flag);
	};

	return ({
		...actual,
		Permissions: vi.fn().mockImplementation(function(this: MockPermissionsInstance, flags?: string[]) {
			MockPermissionsCtor.call(this, flags);
			return (this);
		}),
		ensurePermissions: vi.fn((input: unknown) => {
			if (input === false) {
				const isCtor = (_ignoreValue: unknown): _ignoreValue is new (f: string[]) => MockPermissionsInstance => true;
				if (isCtor(Permissions)) {
					return (new Permissions([]));
				}
			}
			if (input instanceof Permissions) {
				return (input);
			}
			if (Array.isArray(input)) {
				const isCtor = (_ignoreValue: unknown): _ignoreValue is new (f: string[]) => MockPermissionsInstance => true;
				if (isCtor(Permissions)) {
					const isStringArray = (v: unknown[]): v is string[] =>
						v.every(item => typeof item === 'string');

					if (input.length === 2 && Array.isArray(input[0]) && Array.isArray(input[1])) {
						const flags = input[0];
						if (isStringArray(flags)) {
							return (new Permissions(flags));
						}
					}
					if (isStringArray(input)) {
						return (new Permissions(input));
					}
				}
			}
			const isCtor = (_ignoreValue: unknown): _ignoreValue is new (f: string[]) => MockPermissionsInstance => true;
			if (isCtor(Permissions)) {
				return (new Permissions(['ACCESS']));
			}
			return (null);
		}),
		permissionsFromAcceptedTypes: vi.fn((input: unknown) => {
			if (input === undefined || input === null) {
				return (undefined);
			}
			if (input === false) {
				const isCtor = (_ignoreValue: unknown): _ignoreValue is new (f: string[]) => MockPermissionsInstance => true;
				if (isCtor(Permissions)) {
					return (new Permissions([]));
				}
			}
			if (input instanceof Permissions) {
				return (input);
			}
			if (Array.isArray(input)) {
				const isCtor = (_ignoreValue: unknown): _ignoreValue is new (f: string[]) => MockPermissionsInstance => true;
				if (isCtor(Permissions)) {
					const isStringArray = (v: unknown[]): v is string[] =>
						v.every(item => typeof item === 'string');

					if (input.length === 2 && Array.isArray(input[0]) && Array.isArray(input[1])) {
						const flags = input[0];
						if (isStringArray(flags)) {
							return (new Permissions(flags));
						}
					}
					if (isStringArray(input)) {
						return (new Permissions(input));
					}
				}
			}
			return (undefined);
		}),
		fetchAccountDefaultPermissions: vi.fn()
	});
});

describe('Permissions Utils', () => {
	describe('toBaseFlagNames', () => {
		it('should return empty array for null', () => {
			const result = toBaseFlagNames(null);
			expect(result).toEqual([]);
		});

		it('should return empty array for undefined', () => {
			const result = toBaseFlagNames(undefined);
			expect(result).toEqual([]);
		});

		it('should return empty array for empty array', () => {
			const result = toBaseFlagNames([]);
			expect(result).toEqual([]);
		});

		it('should filter valid base flags', () => {
			const result = toBaseFlagNames(['ACCESS', 'OWNER', 'ADMIN']);
			expect(result).toEqual(['ACCESS', 'OWNER', 'ADMIN']);
		});

		it('should filter out invalid flags', () => {
			const result = toBaseFlagNames(['ACCESS', 'INVALID_FLAG', 'OWNER']);
			expect(result).toEqual(['ACCESS', 'OWNER']);
		});

		it('should handle all known base flags', () => {
			const knownFlags: BaseFlagName[] = [
				'ACCESS',
				'OWNER',
				'ADMIN',
				'UPDATE_INFO',
				'SEND_ON_BEHALF',
				'TOKEN_ADMIN_CREATE',
				'TOKEN_ADMIN_SUPPLY',
				'TOKEN_ADMIN_MODIFY_BALANCE',
				'STORAGE_CREATE',
				'STORAGE_CAN_HOLD',
				'STORAGE_DEPOSIT',
				'PERMISSION_DELEGATE_ADD',
				'PERMISSION_DELEGATE_REMOVE',
				'MANAGE_CERTIFICATE',
				'MULTISIG_SIGNER'
			];

			const result = toBaseFlagNames(knownFlags);
			expect(result).toEqual(knownFlags);
		});

		it('should handle mixed valid and invalid flags', () => {
			const result = toBaseFlagNames([
				'ACCESS',
				'UNKNOWN',
				'OWNER',
				'INVALID',
				'ADMIN'
			]);
			expect(result).toEqual(['ACCESS', 'OWNER', 'ADMIN']);
		});
	});

	describe('toOptionalBaseFlagNames', () => {
		it('should return undefined for empty array', () => {
			const result = toOptionalBaseFlagNames([]);
			expect(result).toBeUndefined();
		});

		it('should return undefined for null', () => {
			const result = toOptionalBaseFlagNames(null);
			expect(result).toBeUndefined();
		});

		it('should return undefined for undefined', () => {
			const result = toOptionalBaseFlagNames(undefined);
			expect(result).toBeUndefined();
		});

		it('should return array for valid flags', () => {
			const result = toOptionalBaseFlagNames(['ACCESS', 'OWNER']);
			expect(result).toEqual(['ACCESS', 'OWNER']);
		});

		it('should return undefined when all flags are invalid', () => {
			const result = toOptionalBaseFlagNames(['INVALID', 'UNKNOWN']);
			expect(result).toBeUndefined();
		});

		it('should return filtered array when some flags are valid', () => {
			const result = toOptionalBaseFlagNames(['ACCESS', 'INVALID', 'OWNER']);
			expect(result).toEqual(['ACCESS', 'OWNER']);
		});
	});

	describe('normalizeDefaultPermission', () => {
		it('should return undefined for undefined input', () => {
			const result = normalizeDefaultPermission(undefined);
			expect(result).toBeUndefined();
		});

		it('should return undefined for null input', () => {
			const result = normalizeDefaultPermission(null);
			expect(result).toBeUndefined();
		});

		it('should handle false input', () => {
			const result = normalizeDefaultPermission(false);
			expect(result).toBeDefined();
			expect(result).toBeInstanceOf(Permissions);
		});

		it('should handle Permissions instance', () => {
			const isCtor = (_ignoreValue: unknown): _ignoreValue is new (f: string[]) => MockPermissionsInstance => true;
			if (isCtor(Permissions)) {
				const perm = new Permissions(['ACCESS']);
				const result = normalizeDefaultPermission(perm);
				expect(result).toBe(perm);
			}
		});

		it('should handle array of flags', () => {
			const result = normalizeDefaultPermission(['ACCESS', 'OWNER']);
			expect(result).toBeDefined();
			expect(result).toBeInstanceOf(Permissions);
		});

		it('should handle tuple format [flags, offsets]', () => {
			const result = normalizeDefaultPermission([
				['ACCESS', 'OWNER'],
				[1, 2, 3]
			]);
			expect(result).toBeDefined();
			expect(result).toBeInstanceOf(Permissions);
		});

		it('should return undefined for invalid structure', () => {
			const result = normalizeDefaultPermission({ invalid: 'structure' });
			expect(result).toBeUndefined();
		});

		it('should return undefined for array with non-numeric values', () => {
			const input: unknown = [1, 2, 3];
			const isArray = (v: unknown): v is unknown[] => Array.isArray(v);
			if (isArray(input)) {
				const result = normalizeDefaultPermission(input);
				expect(result).toBeUndefined();
			}
		});

		it('should handle empty array', () => {
			const result = normalizeDefaultPermission([]);
			expect(result).toBeDefined();
			expect(result).toBeInstanceOf(Permissions);
		});
	});

	describe('ensureDefaultPermission', () => {
		it('should return default permissions for undefined', () => {
			const result = ensureDefaultPermission(undefined);
			expect(result).toBeDefined();
			expect(result).toBeInstanceOf(Permissions);
		});

		it('should return default permissions for null', () => {
			const result = ensureDefaultPermission(null);
			expect(result).toBeDefined();
			expect(result).toBeInstanceOf(Permissions);
		});

		it('should handle false input', () => {
			const result = ensureDefaultPermission(false);
			expect(result).toBeDefined();
			expect(result).toBeInstanceOf(Permissions);
		});

		it('should handle Permissions instance', () => {
			const isCtor = (_ignoreValue: unknown): _ignoreValue is new (f: string[]) => MockPermissionsInstance => true;
			if (isCtor(Permissions)) {
				const perm = new Permissions(['ACCESS']);
				const result = ensureDefaultPermission(perm);
				expect(result).toBe(perm);
			}
		});

		it('should handle array of flags', () => {
			const result = ensureDefaultPermission(['ACCESS', 'OWNER']);
			expect(result).toBeDefined();
			expect(result).toBeInstanceOf(Permissions);
		});

		it('should handle tuple format [flags, offsets]', () => {
			const result = ensureDefaultPermission([
				['ACCESS', 'OWNER'],
				[1, 2, 3]
			]);
			expect(result).toBeDefined();
			expect(result).toBeInstanceOf(Permissions);
		});

		it('should return default permissions for invalid structure', () => {
			const result = ensureDefaultPermission({ invalid: 'structure' });
			expect(result).toBeDefined();
			expect(result).toBeInstanceOf(Permissions);
		});

		it('should always return a Permissions instance', () => {
			const testCases = [
				undefined,
				null,
				false,
				['ACCESS'],
				[['ACCESS'], [1]],
				{ invalid: true },
				'invalid',
				123
			];

			testCases.forEach((testCase) => {
				const result = ensureDefaultPermission(testCase);
				expect(result).toBeDefined();
				expect(result).toBeInstanceOf(Permissions);
			});
		});
	});

	describe('fetchAccountDefaultPermissions', () => {
		it('should be exported from wallet-core', () => {
			expect(fetchAccountDefaultPermissions).toBeDefined();
			expect(typeof fetchAccountDefaultPermissions).toBe('function');
		});
	});

	describe('Edge cases and security', () => {
		it('should filter out unknown flags to prevent injection', () => {
			const maliciousFlags = [
				'ACCESS',
				'__proto__',
				'constructor',
				'OWNER',
				'prototype'
			];
			const result = toBaseFlagNames(maliciousFlags);
			expect(result).toEqual(['ACCESS', 'OWNER']);
		});

		it('should handle very large arrays', () => {
			const largeArray = Array(10000).fill('INVALID');
			largeArray[5000] = 'ACCESS';
			const result = toBaseFlagNames(largeArray);
			expect(result).toEqual(['ACCESS']);
		});

		it('should handle tuple with non-numeric offsets', () => {
			const input: unknown = [['ACCESS', 'OWNER'], ['invalid', null, undefined, 5]];
			const result = normalizeDefaultPermission(input);
			expect(result).toBeDefined();
		});

		it('should handle nested invalid structures', () => {
			const input: unknown = [[['nested'], 'ACCESS'], [1, 2]];
			const result = normalizeDefaultPermission(input);
			expect(result).toBeUndefined();
		});
	});
});
