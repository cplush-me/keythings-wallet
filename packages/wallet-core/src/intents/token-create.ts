import { Schema, Either } from 'effect';

import { Account, toPermissionFlagNames, type PermissionFlagNames } from '../keeta-sdk.js';
import { METADATA_CHAR_LIMIT } from '../token/metadata-budget.js';
import { encodeBase64 } from '../utils/base64.js';

import type { BuilderPlan } from './builder-plan.js';

export type TokenCreateAccessMode = 'private' | 'public';

export type TokenCreateIcon =
	| { type: 'svg'; svgData: string }
	| { type: 'image'; imageData: string; iconType?: string };

export type TokenCreateMetadataV2 = {
	v: '2';
	ticker: string;
	decimalPlaces: number;
	accessMode: TokenCreateAccessMode;
	name?: string;
	iconSvg?: string;
	icon?: string;
	iconType?: string;
};

export type TokenCreateIntent = {
	kind: 'tokenCreate';
	name: string;
	ticker: string;
	decimalPlaces: number;
	accessMode: TokenCreateAccessMode;
	initialSupply: string;
	adminAddress?: string;
	metadata: TokenCreateMetadataV2;
	metadataBase64: string;
	metadataSize: number;
	metadataLimit: number;
	defaultPermissionInput: PermissionFlagNames;
	adminPermissions: PermissionFlagNames;
};

export type BuildTokenCreateInput = {
	name: string;
	initialSupply: bigint;
	ticker?: string;
	decimalPlaces?: number;
	accessMode?: TokenCreateAccessMode;
	adminAddress?: string;
	icon?: TokenCreateIcon;
};

const AccessModeSchema = Schema.Union(Schema.Literal('private'), Schema.Literal('public'));

const DecimalPlacesSchema = Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(0), Schema.lessThanOrEqualTo(100));

const AmountStringSchema = Schema.String.pipe(
	Schema.pattern(/^\d+$/, { message: () => 'Amount must be a base-10 integer string' })
);

const parseDataUrl = (value: string): { base64: string; mimeType: string } | null => {
	if (!value.startsWith('data:')) {
		return (null);
	}

	const parts = value.split(',', 2);
	if (parts.length !== 2) {
		return (null);
	}

	const header = parts[0] ?? '';
	const base64 = parts[1] ?? '';
	if (!base64) {
		return (null);
	}

	const mimePrefix = header.split(';', 1)[0] ?? '';
	const mimeType = mimePrefix.startsWith('data:') ? (mimePrefix.slice('data:'.length) || 'image/webp') : 'image/webp';

	return ({ base64, mimeType });
};

const buildTokenMetadata = (params: {
	name: string;
	ticker: string;
	decimalPlaces: number;
	accessMode: TokenCreateAccessMode;
	icon?: TokenCreateIcon;
}): { metadata: TokenCreateMetadataV2; metadataBase64: string; metadataSize: number } => {
	const metadata: TokenCreateMetadataV2 = {
		v: '2',
		ticker: params.ticker,
		decimalPlaces: params.decimalPlaces,
		accessMode: params.accessMode,
		name: params.name
	};

	if (params.icon?.type === 'svg' && params.icon.svgData.trim().length > 0) {
		metadata.iconSvg = params.icon.svgData;
	} else if (params.icon?.type === 'image' && params.icon.imageData.trim().length > 0) {
		const parsed = parseDataUrl(params.icon.imageData);
		if (parsed) {
			metadata.icon = parsed.base64;
			metadata.iconType = parsed.mimeType;
		} else {
			metadata.icon = params.icon.imageData;
			metadata.iconType = params.icon.iconType ?? 'image/webp';
		}
	}

	const metadataJson = JSON.stringify(metadata);
	const metadataBase64 = encodeBase64(metadataJson);
	const metadataSize = metadataBase64.length;

	if (metadataSize > METADATA_CHAR_LIMIT) {
		throw (new Error(`Metadata too large (${metadataSize} chars), exceeds Keeta limit of ${METADATA_CHAR_LIMIT}`));
	}

	return ({ metadata, metadataBase64, metadataSize });
};

export function buildTokenCreateBundle(input: BuildTokenCreateInput): {
	intent: TokenCreateIntent;
	plan: BuilderPlan;
} {
	const name = input.name.trim();
	if (!name) {
		throw (new Error('Token name is required'));
	}

	const tickerRaw = (input.ticker ?? name).trim();
	if (!tickerRaw) {
		throw (new Error('Token ticker is required'));
	}

	const decimalPlacesResult = Schema.decodeUnknownEither(DecimalPlacesSchema)(input.decimalPlaces ?? 9);
	if (Either.isLeft(decimalPlacesResult)) {
		throw (new Error('Invalid decimal places'));
	}

	const accessModeResult = Schema.decodeUnknownEither(AccessModeSchema)(input.accessMode ?? 'public');
	if (Either.isLeft(accessModeResult)) {
		throw (new Error('Invalid access mode'));
	}

	if (input.initialSupply < 0n) {
		throw (new Error('Initial supply must be non-negative'));
	}

	const initialSupply = input.initialSupply.toString();
	const amountResult = Schema.decodeUnknownEither(AmountStringSchema)(initialSupply);
	if (Either.isLeft(amountResult)) {
		throw (new Error('Initial supply is invalid'));
	}

	const rawAdminAddress = input.adminAddress?.trim();
	const adminAddress = rawAdminAddress && rawAdminAddress.length > 0 ? rawAdminAddress : undefined;
	if (adminAddress) {
		try {
			Account.fromPublicKeyString(adminAddress);
		} catch {
			throw (new Error('Admin address is invalid'));
		}
	}

	const { metadata, metadataBase64, metadataSize } = buildTokenMetadata({
		name,
		ticker: tickerRaw,
		decimalPlaces: decimalPlacesResult.right,
		accessMode: accessModeResult.right,
		icon: input.icon
	});

	const emptyPermissions: PermissionFlagNames = [];
	const accessPermissions: PermissionFlagNames = ['ACCESS'];

	const defaultPermissionInput: PermissionFlagNames = accessModeResult.right === 'private'
		? emptyPermissions
		: (toPermissionFlagNames(['ACCESS']) ?? accessPermissions);

	const adminPermissionsList: PermissionFlagNames = [
		'ADMIN',
		'UPDATE_INFO',
		'TOKEN_ADMIN_MODIFY_BALANCE',
		'TOKEN_ADMIN_SUPPLY'
	];
	const adminPermissions = toPermissionFlagNames(adminPermissionsList) ?? adminPermissionsList;

	const signerOwnerPermissionsList: PermissionFlagNames = [
		'OWNER',
		...adminPermissions
	];
	const signerOwnerPermissions = toPermissionFlagNames(signerOwnerPermissionsList) ?? signerOwnerPermissionsList;

	const intent: TokenCreateIntent = {
		kind: 'tokenCreate',
		name,
		ticker: tickerRaw,
		decimalPlaces: decimalPlacesResult.right,
		accessMode: accessModeResult.right,
		initialSupply,
		adminAddress,
		metadata,
		metadataBase64,
		metadataSize,
		metadataLimit: METADATA_CHAR_LIMIT,
		defaultPermissionInput,
		adminPermissions
	};

	const adminOp: BuilderPlan['ops'][number] = intent.adminAddress
		? {
			op: 'updatePermissions',
			principalAddress: intent.adminAddress,
			permissions: Array.from(intent.adminPermissions),
			method: 'SET',
			accountRef: 'target',
			includeTarget: false
		}
		: {
			op: 'updatePermissions',
			principalRef: 'signer',
			permissions: Array.from(signerOwnerPermissions),
			method: 'SET',
			accountRef: 'target',
			includeTarget: false
		};

	const plan: BuilderPlan = {
		v: 1,
		ops: [
			{ op: 'updateAccounts', accountRef: 'account', signerRef: 'signer' },
			{ op: 'generateIdentifier', algorithm: 'TOKEN' },
			{ op: 'computeBlocks' },
			{
				op: 'setInfo',
				accountRef: 'target',
				signerRef: 'signer',
				info: {
					name: intent.ticker,
					description: intent.name,
					metadata: intent.metadataBase64,
					defaultPermissionInput: Array.from(intent.defaultPermissionInput)
				}
			},
			{ op: 'modifyTokenSupply', amount: intent.initialSupply, accountRef: 'target' },
			adminOp
		]
	};

	return ({ intent, plan });
}
