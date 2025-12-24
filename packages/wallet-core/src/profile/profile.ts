import type { UserClient } from '@keetanetwork/keetanet-client';
import { z } from 'zod';

import { Account, type GenericAccount } from '../keeta-sdk';
import { METADATA_CHAR_LIMIT } from '../token/metadata-budget';
import { decodeBase64, encodeBase64 } from '../utils/base64';
import { safeParseJson, safeParseJsonSimple } from '../utils/safe-json';

export type ProfileAvatar = {
	format: 'svg' | 'webp';
	data: string;
};

export type ProfileMetadata = {
	v: '1';
	displayName: string;
	avatar?: ProfileAvatar;
	/** Base64-encoded X25519 public key for encrypted messaging */
	encryptionKey?: string;
};

const ProfileMetadataSchema = z.object({
	v: z.literal('1'),
	displayName: z.string(),
	avatar: z
		.object({
			format: z.enum(['svg', 'webp']),
			data: z.string()
		})
		.optional(),
	encryptionKey: z.string().optional()
});

export type ProfileInfo = {
	displayName: string;
	bio: string;
	avatar?: ProfileAvatar;
	/** Base64-encoded X25519 public key for encrypted messaging */
	encryptionKey?: string;
	rawMetadata?: string;
};

export type BuildProfileUpdateInput = {
	displayName: string;
	bio?: string;
	avatar?: ProfileAvatar;
	/** Base64-encoded X25519 public key for encrypted messaging */
	encryptionKey?: string;
};

export type ProfileSetInfoPayload = {
	name: string;
	description: string;
	metadata: string;
};

export type ProfileUpdateIntent = {
	kind: 'profileUpdate';
	account?: string;
	normalizedName: string;
	displayName: string;
	bio: string;
	avatar?: ProfileAvatar;
	metadata: ProfileMetadata;
	metadataBase64: string;
	metadataSize: number;
	metadataLimit: number;
	setInfo: ProfileSetInfoPayload;
};

export function normalizeProfileName(input: string): string {
	if (!input) {
		return ('PROFILE');
	}

	let result = input.replace(/([a-z])([A-Z])/g, '$1_$2');
	result = result.replace(/[-\s]+/g, '_');
	result = result.toUpperCase();
	result = result.replace(/[^A-Z_]/g, '');
	result = result.replace(/^_+|_+$/g, '').replace(/_+/g, '_');

	const limited = result.slice(0, 50);
	return (limited.length > 0 ? limited : 'PROFILE');
}

export function calculateProfileSize(metadata: ProfileMetadata): number {
	return (encodeBase64(JSON.stringify(metadata)).length);
}

export function calculateAvatarBudget(displayName: string): number {
	const baseMetadata: ProfileMetadata = {
		v: '1',
		displayName: displayName.trim(),
		avatar: { format: 'webp', data: '' }
	};

	const sizeWithEmptyAvatar = calculateProfileSize(baseMetadata);
	return (Math.max(0, METADATA_CHAR_LIMIT - sizeWithEmptyAvatar));
}

export function parseProfileMetadata(metadataStr?: string | null): ProfileMetadata | null {
	if (!metadataStr) {
		return (null);
	}

	let jsonStr = metadataStr;
	if (!metadataStr.trim().startsWith('{')) {
		try {
			jsonStr = decodeBase64(metadataStr);
		} catch {
			jsonStr = metadataStr;
		}
	}

	const parsed = safeParseJsonSimple(jsonStr);
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		return (null);
	}

	const strict = ProfileMetadataSchema.safeParse(parsed);
	if (strict.success) {
		return (strict.data);
	}

	const fallbackRecord = parsed as { displayName?: unknown; name?: unknown; avatar?: unknown };
	const displayName =
		typeof fallbackRecord.displayName === 'string'
			? fallbackRecord.displayName
			: typeof fallbackRecord.name === 'string'
				? fallbackRecord.name
				: null;

	if (displayName) {
		return ({
			v: '1',
			displayName,
			avatar: undefined
		});
	}

	return (null);
}

export async function getProfileInfo(client: UserClient): Promise<ProfileInfo> {
	const defaultProfile: ProfileInfo = {
		displayName: '',
		bio: '',
		avatar: undefined,
		rawMetadata: undefined
	};

	const account = (client as unknown as { account?: GenericAccount | null | undefined }).account;
	if (!account) {
		return (defaultProfile);
	}

	try {
		const state = (await client.state({ account })) as {
			info?: { name?: string; description?: string; metadata?: string };
		};

		const info = state.info ?? {};
		const bio = typeof info.description === 'string' ? info.description : '';
		const rawMetadata = typeof info.metadata === 'string' ? info.metadata : undefined;
		const profileMeta = parseProfileMetadata(rawMetadata);

		return ({
			displayName: profileMeta?.displayName ?? '',
			bio,
			avatar: profileMeta?.avatar,
			encryptionKey: profileMeta?.encryptionKey,
			rawMetadata
		});
	} catch {
		return (defaultProfile);
	}
}

export async function getProfileInfoForAddress(client: UserClient, address: string): Promise<ProfileInfo> {
	const defaultProfile: ProfileInfo = {
		displayName: '',
		bio: '',
		avatar: undefined,
		rawMetadata: undefined
	};

	if (!address) {
		return (defaultProfile);
	}

	let accountToQuery: GenericAccount;
	try {
		accountToQuery = Account.fromPublicKeyString(address) as GenericAccount;
	} catch {
		return (defaultProfile);
	}

	try {
		const state = (await client.state({ account: accountToQuery })) as {
			info?: { name?: string; description?: string; metadata?: string };
		};

		const info = state.info ?? {};
		const bio = typeof info.description === 'string' ? info.description : '';
		const rawMetadata = typeof info.metadata === 'string' ? info.metadata : undefined;
		const profileMeta = parseProfileMetadata(rawMetadata);

		return ({
			displayName: profileMeta?.displayName ?? '',
			bio,
			avatar: profileMeta?.avatar,
			encryptionKey: profileMeta?.encryptionKey,
			rawMetadata
		});
	} catch {
		return (defaultProfile);
	}
}

export function buildProfileUpdateIntent(input: BuildProfileUpdateInput & { account?: string }): ProfileUpdateIntent {
	const displayName = input.displayName.trim() || 'Anonymous';
	const bio = input.bio?.trim() ?? '';

	const metadata: ProfileMetadata = {
		v: '1',
		displayName
	};

	if (input.avatar) {
		metadata.avatar = input.avatar;
	}

	if (input.encryptionKey) {
		metadata.encryptionKey = input.encryptionKey;
	}

	const metadataSize = calculateProfileSize(metadata);
	if (metadataSize > METADATA_CHAR_LIMIT) {
		throw (new Error(`Profile metadata too large (${metadataSize} chars). Limit is ${METADATA_CHAR_LIMIT}.`));
	}

	const metadataBase64 = encodeBase64(JSON.stringify(metadata));
	const normalizedName = normalizeProfileName(displayName);

	const setInfo: ProfileSetInfoPayload = {
		name: normalizedName,
		description: bio,
		metadata: metadataBase64
	};

	return ({
		kind: 'profileUpdate',
		account: input.account,
		normalizedName,
		displayName,
		bio,
		avatar: input.avatar,
		metadata,
		metadataBase64,
		metadataSize,
		metadataLimit: METADATA_CHAR_LIMIT,
		setInfo
	});
}

const ProfileMetadataRecordSchema = z.record(z.string(), z.unknown());

export function parseProfileMetadataFromChain(metadataStr?: string | null): ProfileMetadata | null {
	if (!metadataStr) {
		return (null);
	}

	let jsonStr = metadataStr;
	if (!metadataStr.trim().startsWith('{')) {
		try {
			jsonStr = decodeBase64(metadataStr);
		} catch {
			jsonStr = metadataStr;
		}
	}

	const parsed = safeParseJson(jsonStr, ProfileMetadataRecordSchema, 'parseProfileMetadataFromChain');
	if (!parsed.success || !parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
		return (null);
	}

	const normalized = ProfileMetadataSchema.safeParse(parsed.data);
	return (normalized.success ? normalized.data : null);
}
