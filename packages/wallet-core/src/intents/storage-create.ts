import { Schema, Either } from 'effect';

import { toPermissionFlagNames, type PermissionFlagNames } from '../keeta-sdk.js';

import type { BuilderPlan } from './builder-plan.js';

export type StorageCreateIntent = {
	kind: 'storageCreate';
	displayName: string;
	onChainName: string;
	description: string;
	metadata: string;
	permissions: PermissionFlagNames;
};

export type BuildStorageCreateInput = {
	name: string;
	description?: string;
	metadata?: string;
	permissions?: readonly string[];
};

const NameSchema = Schema.String.pipe(Schema.minLength(1));

const normaliseStorageName = (value: string): string => {
	const trimmed = (value ?? '').trim();
	if (!trimmed) {
		return ('STORAGE_ACCOUNT');
	}

	const upper = trimmed.toUpperCase();
	const cleaned = upper.replace(/[^A-Z_]/g, '_');
	const squashed = cleaned.replace(/_+/g, '_').replace(/^_+|_+$/g, '');
	const limited = squashed.slice(0, 50);

	return (limited.length > 0 ? limited : 'STORAGE_ACCOUNT');
};

export function buildStorageCreateBundle(input: BuildStorageCreateInput): {
	intent: StorageCreateIntent;
	plan: BuilderPlan;
} {
	const nameResult = Schema.decodeUnknownEither(NameSchema)(input.name);
	if (Either.isLeft(nameResult)) {
		throw (new Error('Storage name is required'));
	}

	const displayName = nameResult.right.trim();
	if (!displayName) {
		throw (new Error('Storage name is required'));
	}
	const onChainName = normaliseStorageName(displayName);
	const description = (input.description ?? '').trim() || displayName;
	const metadata = (input.metadata ?? '').trim();

	const permissionArray = Array.from(input.permissions ?? []);
	const emptyPermissions: PermissionFlagNames = [];
	const normalizedPermissions = permissionArray.length ? toPermissionFlagNames(permissionArray) : emptyPermissions;
	if (permissionArray.length > 0 && !normalizedPermissions) {
		throw (new Error('Invalid permissions supplied'));
	}
	const permissions = normalizedPermissions ?? emptyPermissions;

	const intent: StorageCreateIntent = {
		kind: 'storageCreate',
		displayName,
		onChainName,
		description,
		metadata,
		permissions
	};

	const CREATOR_FLAGS: PermissionFlagNames = ['SEND_ON_BEHALF', 'ACCESS'];

	try {
		globalThis.console?.log?.('[storage-create] intent built', {
			onChainName,
			permissions: Array.from(permissions)
		});
	} catch {
		// ignore logging failures
	}

	const plan: BuilderPlan = {
		v: 1,
		ops: [
			{ op: 'updateAccounts', accountRef: 'account', signerRef: 'signer' },
			{ op: 'generateIdentifier', algorithm: 'STORAGE' },
			{ op: 'computeBlocks' },
			{
				op: 'setInfo',
				accountRef: 'target',
				signerRef: 'signer',
				info: {
					name: intent.onChainName,
					description: intent.description,
					metadata: intent.metadata,
					defaultPermissionInput: Array.from(intent.permissions)
				}
			},
			{
				op: 'updatePermissions',
				accountRef: 'target',
				principalRef: 'signer',
				permissions: Array.from(CREATOR_FLAGS),
				method: 'ADD',
				includeTarget: false
			}
		]
	};

	try {
		globalThis.console?.log?.('[storage-create] plan built', {
			ops: plan.ops.map((op) => op.op),
			creatorFlags: Array.from(CREATOR_FLAGS),
			updatePermissions: {
				accountRef: 'target',
				principalRef: 'signer',
				method: 'ADD',
				includeTarget: false,
				permissions: Array.from(CREATOR_FLAGS)
			}
		});
	} catch {
		// ignore logging failures
	}

	return ({ intent, plan });
}
