import { Schema, Either } from 'effect';

import {
	Account,
	toPermissionFlagNames,
	type PermissionFlagNames
} from '../keeta-sdk.js';

import type { BuilderPlan } from './builder-plan.js';

export type UpdatePermissionsMethod = 'ADD' | 'SUBTRACT' | 'SET';

export type UpdatePermissionsIntent = {
	kind: 'updatePermissions';
	principalAddress: string;
	permissions: PermissionFlagNames;
	method: UpdatePermissionsMethod;
	accountRef: 'account' | 'target';
	includeTarget: boolean;
	targetAddress?: string;
};

const MethodSchema = Schema.Union(Schema.Literal('ADD'), Schema.Literal('SUBTRACT'), Schema.Literal('SET'));

export type BuildUpdatePermissionsInput = {
	principalAddress: string;
	permissions: readonly string[];
	method?: UpdatePermissionsMethod;
	accountRef: 'account' | 'target';
	targetAddress?: string;
};

export function buildUpdatePermissionsBundle(input: BuildUpdatePermissionsInput): {
	intent: UpdatePermissionsIntent;
	plan: BuilderPlan;
} {
	const principalAddress = input.principalAddress.trim();
	if (!principalAddress) {
		throw (new Error('Principal address is required'));
	}

	try {
		Account.fromPublicKeyString(principalAddress);
	} catch {
		throw (new Error('Principal address is invalid'));
	}

	const permissionArray = Array.from(input.permissions);
	const emptyPermissions: PermissionFlagNames = [];
	const normalizedPermissions = permissionArray.length ? toPermissionFlagNames(permissionArray) : emptyPermissions;

	if (permissionArray.length > 0 && !normalizedPermissions) {
		throw (new Error('Invalid permissions supplied'));
	}

	const permissions = normalizedPermissions ?? emptyPermissions;
	const methodResult = Schema.decodeUnknownEither(MethodSchema)(input.method ?? 'ADD');
	if (Either.isLeft(methodResult)) {
		throw (new Error('Invalid permission adjust method'));
	}

	const method = methodResult.right;
	const includeTarget = Boolean(input.targetAddress && input.targetAddress.trim().length > 0);

	const intent: UpdatePermissionsIntent = {
		kind: 'updatePermissions',
		principalAddress,
		permissions,
		method,
		accountRef: input.accountRef,
		includeTarget,
		targetAddress: includeTarget ? input.targetAddress?.trim() : undefined
	};

	const plan: BuilderPlan = {
		v: 1,
		ops: [
			{ op: 'updateAccounts', accountRef: 'account', signerRef: 'signer' },
			{
				op: 'updatePermissions',
				principalAddress: intent.principalAddress,
				permissions: Array.from(intent.permissions),
				method: intent.method,
				accountRef: intent.accountRef,
				includeTarget: intent.includeTarget,
				targetAddress: intent.targetAddress
			}
		]
	};

	return ({ intent, plan });
}
