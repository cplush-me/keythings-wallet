import type { BaseFlagName, BaseFlagNames } from '@keetanetwork/keetanet-client/lib/permissions';
import type { PermissionsInstance, PermissionsInput, PermissionFlagNames } from '@keetanetwork/wallet-core';
import {
  Permissions,
  ensurePermissions,
  fetchAccountDefaultPermissions,
  permissionsFromAcceptedTypes,
} from '@keetanetwork/wallet-core';

export type KeetaPermissions = PermissionsInstance;

const KNOWN_BASE_FLAGS = [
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
  'MULTISIG_SIGNER',
] as const satisfies ReadonlyArray<BaseFlagName>;

const BASE_FLAG_SET = new Set<BaseFlagName>(KNOWN_BASE_FLAGS);

const isBaseFlagName = (value: unknown): value is BaseFlagName =>
  typeof value === 'string' && BASE_FLAG_SET.has(value as BaseFlagName);

const normaliseOffsets = (offsets: unknown): number[] =>
  Array.isArray(offsets) ? offsets.filter((value): value is number => typeof value === 'number') : [];

export const toBaseFlagNames = (flags?: readonly string[] | null): BaseFlagNames => {
  if (!flags?.length) {
    return [] as BaseFlagNames;
  }

  const filtered = flags.filter(isBaseFlagName) as PermissionFlagNames;
  return [...filtered] as BaseFlagNames;
};

export const toOptionalBaseFlagNames = (
  flags?: readonly string[] | null,
): BaseFlagNames | undefined => {
  const normalised = toBaseFlagNames(flags);
  return normalised.length ? normalised : undefined;
};

const coercePermissionsInput = (value: unknown): PermissionsInput | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (value === false) {
    return false;
  }

  if (value instanceof Permissions) {
    return value;
  }

  if (Array.isArray(value)) {
    if (value.length === 2 && Array.isArray(value[0]) && Array.isArray(value[1])) {
      const baseFlags = value[0];
      const offsets = value[1];

      if (baseFlags.every((flag) => typeof flag === 'string')) {
        const normalisedFlags = toBaseFlagNames(baseFlags as string[]);
        return [normalisedFlags, normaliseOffsets(offsets)] as PermissionsInput;
      }

      return value as PermissionsInput;
    }

    if (value.every((flag) => typeof flag === 'string')) {
      return toBaseFlagNames(value as string[]);
    }
  }

  return value as PermissionsInput;
};

export function normalizeDefaultPermission(value?: unknown): KeetaPermissions | undefined {
  const normalised = coercePermissionsInput(value);
  return permissionsFromAcceptedTypes(normalised);
}

export function ensureDefaultPermission(value?: unknown): KeetaPermissions {
  const normalised = coercePermissionsInput(value);
  return ensurePermissions(normalised);
}

export { fetchAccountDefaultPermissions };
