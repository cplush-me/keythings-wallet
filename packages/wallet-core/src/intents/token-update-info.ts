import { z } from 'zod';

import { encodeBase64 } from '../utils/base64.js';
import type { MetadataRecord } from '../token/metadata.js';
import { parseTokenMetadata } from '../token/metadata.js';
import {
	PermissionsAcceptedInputSchema,
	toPermissionFlagNames,
	type PermissionFlagNames
} from '../keeta-sdk.js';

import type { BuilderPlan } from './builder-plan.js';

export type TokenUpdateInfoIntent = {
	kind: 'tokenUpdateInfo';
	tokenAddress: string;
	adminAddress?: string;
	name: string;
	ticker: string;
	previousMetadataBase64?: string;
	mergedMetadataBase64: string;
	setInfo: {
		name: string;
		description: string;
		metadata: string;
	};
	defaultPermissionInput?: PermissionFlagNames | z.infer<typeof PermissionsAcceptedInputSchema>;
};

const TokenMetadataV2Schema = z
	.object({
		v: z.literal('2').optional(),
		name: z.string().optional(),
		ticker: z.string().optional(),
		decimalPlaces: z.number().int().optional(),
		accessMode: z.enum(['private', 'public']).optional(),
		iconSvg: z.string().optional(),
		icon: z.string().optional(),
		iconType: z.string().optional()
	})
	.catchall(z.unknown());

export type TokenMetadataV2 = z.infer<typeof TokenMetadataV2Schema>;

const isMetadataRecord = (value: unknown): value is MetadataRecord => {
	return (typeof value === 'object' && value !== null && !Array.isArray(value));
};

const ensureRecord = (value: unknown): MetadataRecord | null => {
	if (isMetadataRecord(value)) {
		return (value);
	}
	return (null);
};

export type BuildTokenUpdateInfoInput = {
	tokenAddress: string;
	adminAddress?: string;
	name: string;
	ticker: string;
	previousMetadataBase64?: string | null;
	defaultPermissionInput?: unknown;
};

export function buildTokenUpdateInfoBundle(input: BuildTokenUpdateInfoInput): { intent: TokenUpdateInfoIntent; plan: BuilderPlan } {
	const name = input.name.trim();
	const ticker = input.ticker.trim();
	if (!name) {
		throw (new Error('Token name is required'));
	}
	if (!ticker) {
		throw (new Error('Token ticker is required'));
	}

	let metadata: { [key: string]: unknown } = {};
	const prev = input.previousMetadataBase64 ?? undefined;
	if (prev) {
		const parsed = parseTokenMetadata(prev);
		if (parsed) {
			metadata = parsed;
		}
	}

	const merged = {
		...metadata,
		v: '2',
		name,
		ticker
	};

	const mergedBase64 = encodeBase64(JSON.stringify(merged));

	type PermissionsTuple = z.infer<typeof PermissionsAcceptedInputSchema>;
	const fallbackPermissions: PermissionFlagNames = ['ACCESS'];

	const tupleParsed = PermissionsAcceptedInputSchema.safeParse(input.defaultPermissionInput);
	const flagsParsed = z.array(z.string()).safeParse(input.defaultPermissionInput);

	const defaultPermissionInput: PermissionFlagNames | PermissionsTuple = tupleParsed.success
		? tupleParsed.data
		: flagsParsed.success
			? toPermissionFlagNames(flagsParsed.data) ?? fallbackPermissions
			: fallbackPermissions;

	const intent: TokenUpdateInfoIntent = {
		kind: 'tokenUpdateInfo',
		tokenAddress: input.tokenAddress,
		adminAddress: input.adminAddress,
		name,
		ticker,
		previousMetadataBase64: prev,
		mergedMetadataBase64: mergedBase64,
		setInfo: {
			name: ticker,
			description: name,
			metadata: mergedBase64
		},
		defaultPermissionInput
	};

	const plan: BuilderPlan = {
		v: 1,
		ops: [
			{ op: 'updateAccounts', accountRef: 'account', signerRef: 'signer' },
			{
				op: 'setInfo',
				accountRef: 'target',
				signerRef: 'signer',
				info: {
					...intent.setInfo,
					defaultPermissionInput
				}
			}
		]
	};

	return ({ intent, plan });
}

export function parseTokenMetadataV2(metadataBase64?: string | null): TokenMetadataV2 | null {
	if (!metadataBase64) {
		return (null);
	}

	const raw = parseTokenMetadata(metadataBase64);
	const record = ensureRecord(raw);
	if (!record) {
		return (null);
	}

	const parsed = TokenMetadataV2Schema.safeParse(record);
	return (parsed.success ? parsed.data : null);
}
