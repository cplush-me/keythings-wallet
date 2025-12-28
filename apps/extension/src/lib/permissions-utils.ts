import type { PermissionsInstance, PermissionsInput } from '@keetanetwork/wallet-core';
import {
	Permissions,
	ensurePermissions,
	fetchAccountDefaultPermissions,
	permissionsFromAcceptedTypes
} from '@keetanetwork/wallet-core';

export type BaseFlagName =
	| 'ACCESS'
	| 'OWNER'
	| 'ADMIN'
	| 'UPDATE_INFO'
	| 'SEND_ON_BEHALF'
	| 'TOKEN_ADMIN_CREATE'
	| 'TOKEN_ADMIN_SUPPLY'
	| 'TOKEN_ADMIN_MODIFY_BALANCE'
	| 'STORAGE_CREATE'
	| 'STORAGE_CAN_HOLD'
	| 'STORAGE_DEPOSIT'
	| 'PERMISSION_DELEGATE_ADD'
	| 'PERMISSION_DELEGATE_REMOVE'
	| 'MANAGE_CERTIFICATE'
	| 'MULTISIG_SIGNER';

export type BaseFlagNames = BaseFlagName[];

const KNOWN_BASE_FLAGS: readonly BaseFlagName[] = [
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

const BASE_FLAG_SET = new Set<string>(KNOWN_BASE_FLAGS);

const isBaseFlagName = (value: unknown): value is BaseFlagName =>
	typeof value === 'string' && BASE_FLAG_SET.has(value);

const normaliseOffsets = (offsets: unknown): number[] =>
	Array.isArray(offsets) ? offsets.filter((value): value is number => typeof value === 'number') : [];

export const toBaseFlagNames = (flags?: readonly string[] | null): BaseFlagNames => {
	if (!flags?.length) {
		return ([]);
	}

	const filtered = flags.filter(isBaseFlagName);
	return (filtered);
};

export const toOptionalBaseFlagNames = (
	flags?: readonly string[] | null
): BaseFlagNames | undefined => {
	const normalised = toBaseFlagNames(flags);
	return (normalised.length ? normalised : undefined);
};

const coercePermissionsInput = (value: unknown): PermissionsInput | undefined => {
	if (value === undefined || value === null) {
		return (undefined);
	}

	if (value === false) {
		return (false);
	}

	if (value instanceof Permissions) {
		return (value);
	}

	if (Array.isArray(value)) {
		if (value.length === 2 && Array.isArray(value[0]) && Array.isArray(value[1])) {
			const baseFlags = value[0];
			const offsets = value[1];

			if (baseFlags.every((flag) => typeof flag === 'string')) {
				const normalisedFlags = toBaseFlagNames(baseFlags);
				return ([normalisedFlags, normaliseOffsets(offsets)]);
			}

			// Return undefined since we can't validate the structure further
			return (undefined);
		}

		if (value.every((flag) => typeof flag === 'string')) {
			return (toBaseFlagNames(value));
		}
	}

	// If we can't validate the structure further, treat as undefined so callers
	// fall back to default permission handling rather than trusting an unknown
	// shape as a valid PermissionsInput.
	return (undefined);
};

export function normalizeDefaultPermission(value?: unknown): PermissionsInstance | undefined {
	const normalised = coercePermissionsInput(value);
	return (permissionsFromAcceptedTypes(normalised));
}

export function ensureDefaultPermission(value?: unknown): PermissionsInstance {
	const normalised = coercePermissionsInput(value);
	return (ensurePermissions(normalised));
}

export { fetchAccountDefaultPermissions };
