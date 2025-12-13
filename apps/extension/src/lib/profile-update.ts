/**
 * Profile Update Utilities
 *
 * Handles updating user account profile information using the Keeta SDK setInfo method.
 * Follows the same patterns as StorageUpdateMetadata.tsx and token-metadata.ts.
 */
import type * as KeetaNet from '@keetanetwork/keetanet-client';
import { assertSignerAccount } from './keeta-account-types';
import { secureLogger } from './secure-logger';
import { safeParseJsonSimple } from './safe-json';
import { z } from 'zod';
import { encodeBase64, decodeBase64 } from './base64';
import { METADATA_CHAR_LIMIT } from './metadata-budget';

/**
 * Profile metadata structure stored in the account's metadata field.
 * storage format: Base64 encoded string of this JSON structure.
 */
export interface ProfileMetadata {
	v: '1';
	displayName: string;
	avatar?: {
		format: 'svg' | 'webp';
		data: string;
	};
}

const ProfileMetadataSchema = z.object({
	v: z.literal('1'),
	displayName: z.string(),
	avatar: z.object({
		format: z.enum(['svg', 'webp']),
		data: z.string()
	}).optional()
});

/**
 * Parameters for updating user profile
 */
export interface UpdateProfileParams {
	client: KeetaNet.UserClient;
	displayName: string;
	bio?: string;
	avatar?: {
		format: 'svg' | 'webp';
		data: string;
	};
}

/**
 * Profile info returned from the chain
 */
export interface ProfileInfo {
	displayName: string;
	bio: string;
	avatar?: {
		format: 'svg' | 'webp';
		data: string;
	};
	rawMetadata?: string;
}

/**
 * Normalize a display name to UPPER_SNAKE_CASE for the SDK name field.
 * The mixed-case display name is preserved in metadata.
 */
const normalizeProfileName = (input: string): string => {
	if (!input) { return ('PROFILE'); }

	// Handle camelCase by inserting underscore before uppercase letters
	let result = input.replace(/([a-z])([A-Z])/g, '$1_$2');

	// Replace spaces, hyphens with underscore
	result = result.replace(/[-\s]+/g, '_');

	// Convert to uppercase
	result = result.toUpperCase();

	// Remove any characters that aren't A-Z or underscore
	result = result.replace(/[^A-Z_]/g, '');

	// Clean up underscores
	result = result.replace(/^_+|_+$/g, '').replace(/_+/g, '_');

	// Truncate to 50 chars (SDK limit)
	const limited = result.slice(0, 50);

	return (limited.length > 0 ? limited : 'PROFILE');
};

/**
 * Calculate the base64 length of a ProfileMetadata payload.
 */
export function calculateProfileSize(metadata: ProfileMetadata): number {
	const metadataJson = JSON.stringify(metadata);
	return (encodeBase64(metadataJson).length);
}

/**
 * Calculate the effective avatar budget (in characters) based on the current metadata fields.
 * Uses an empty avatar as the baseline to account for key overhead.
 */
export function calculateAvatarBudget(
	displayName: string
): number {
	const baseMetadata: ProfileMetadata = {
		v: '1',
		displayName: displayName.trim(),
		avatar: { format: 'webp', data: '' }
	};

	const sizeWithEmptyAvatar = calculateProfileSize(baseMetadata);
	return (Math.max(0, METADATA_CHAR_LIMIT - sizeWithEmptyAvatar));
}

/**
 * Parse profile metadata from a metadata string (JSON or Base64)
 */
export function parseProfileMetadata(metadataStr?: string | null): ProfileMetadata | null {
	if (!metadataStr) {
		return (null);
	}

	try {
		let jsonStr = metadataStr;

		// If string looks like Base64 (no braces), try decoding
		if (!metadataStr.trim().startsWith('{')) {
			try {
				jsonStr = decodeBase64(metadataStr);
			} catch {
				// Failed to decode, assume plain string or invalid
			}
		}

		const parsed = safeParseJsonSimple(jsonStr);
		if (!parsed || typeof parsed !== 'object') {
			return (null);
		}

		const result = ProfileMetadataSchema.safeParse(parsed);
		if (result.success) {
			return (result.data);
		}

		// Fallback: try to extract displayName from any object
		const obj = parsed as { displayName?: unknown; name?: unknown; avatar?: unknown };
		const displayName = typeof obj.displayName === 'string' ? obj.displayName :
			typeof obj.name === 'string' ? obj.name : null;

		if (displayName) {
			return ({
				v: '1',
				displayName,
				avatar: undefined
			});
		}

		return (null);
	} catch {
		return (null);
	}
}

/**
 * Get current profile info from the user's account
 */
export async function getProfileInfo(client: KeetaNet.UserClient): Promise<ProfileInfo> {
	const defaultProfile: ProfileInfo = {
		displayName: '',
		bio: '',
		avatar: undefined,
		rawMetadata: undefined
	};

	if (!client?.account) {
		return (defaultProfile);
	}

	try {
		const state = await client.state({ account: client.account }) as {
			info?: {
				name?: string;
				description?: string;
				metadata?: string;
			};
		};

		const info = state.info ?? {};
		const bio = typeof info.description === 'string' ? info.description : '';
		const rawMetadata = typeof info.metadata === 'string' ? info.metadata : undefined;

		// Parse metadata for display name and avatar
		const profileMeta = parseProfileMetadata(rawMetadata);

		return ({
			displayName: profileMeta?.displayName ?? '',
			bio,
			avatar: profileMeta?.avatar,
			rawMetadata
		});
	} catch (error) {
		secureLogger.warn('Failed to load profile info', error);
		return (defaultProfile);
	}
}

/**
 * Get profile info for any Keeta address
 */
export async function getProfileInfoForAddress(
	client: KeetaNet.UserClient,
	address: string
): Promise<ProfileInfo> {
	const defaultProfile: ProfileInfo = {
		displayName: '',
		bio: '',
		avatar: undefined,
		rawMetadata: undefined
	};

	if (!client || !address) {
		return (defaultProfile);
	}

	try {
		// Use the SDK to get account state for the given address
		const KeetaLib = await import('@keetanetwork/keetanet-client');
		const accountToQuery = KeetaLib.lib.Account.fromPublicKeyString(address);

		const state = await client.state({ account: accountToQuery }) as {
			info?: {
				name?: string;
				description?: string;
				metadata?: string;
			};
		};

		const info = state.info ?? {};
		const bio = typeof info.description === 'string' ? info.description : '';
		const rawMetadata = typeof info.metadata === 'string' ? info.metadata : undefined;

		// Parse metadata for display name and avatar
		const profileMeta = parseProfileMetadata(rawMetadata);

		return ({
			displayName: profileMeta?.displayName ?? '',
			bio,
			avatar: profileMeta?.avatar,
			rawMetadata
		});
	} catch (error) {
		secureLogger.warn('Failed to load profile info for address', error);
		return (defaultProfile);
	}
}

/**
 * Extract transaction hash from publish result
 */
function extractTransactionHash(result: unknown): string {
	if (!result || typeof result !== 'object') {
		return ('unknown');
	}

	const obj = result as { hash?: unknown; transactionHash?: unknown; id?: unknown };

	if (typeof obj.hash === 'string') {
		return (obj.hash);
	}
	if (typeof obj.transactionHash === 'string') {
		return (obj.transactionHash);
	}
	if (typeof obj.id === 'string') {
		return (obj.id);
	}

	return ('unknown');
}

/**
 * Update user profile information on-chain
 */
export async function updateProfile(params: UpdateProfileParams): Promise<string> {
	const { client, displayName, bio, avatar } = params;

	if (!client) {
		throw (new Error('A connected wallet is required to update profile.'));
	}

	const signerAccount = assertSignerAccount(client.account);

	try {
		const builder = client.initBuilder();

		// Update accounts context with signer for permission checks
		builder.updateAccounts({
			account: client.account,
			signer: signerAccount
		});

		// Build metadata JSON with display name and avatar
		const metadata: ProfileMetadata = {
			v: '1',
			displayName: displayName.trim() || 'Anonymous'
		};

		if (avatar) {
			metadata.avatar = avatar;
		}

		// Ensure metadata fits within limit
		const size = calculateProfileSize(metadata);
		if (size > METADATA_CHAR_LIMIT) {
			throw (new Error(`Profile metadata too large (${size} chars). Limit is ${METADATA_CHAR_LIMIT}.`));
		}

		const metadataJson = JSON.stringify(metadata);
		const metadataBase64 = encodeBase64(metadataJson);

		// Normalize name for SDK (UPPER_SNAKE_CASE)
		const normalizedName = normalizeProfileName(displayName);

		secureLogger.info('Updating profile', {
			normalizedName,
			displayName,
			hasBio: !!bio,
			hasAvatar: !!avatar,
			metadataSize: size,
			limit: METADATA_CHAR_LIMIT
		});

		builder.setInfo(
			{
				name: normalizedName,
				description: bio?.trim() ?? '',
				metadata: metadataBase64
			},
			{ account: client.account }
		);

		await builder.computeBlocks();
		const publishResult = await client.publishBuilder(builder);

		// Extract transaction hash from publish result
		const txHash = extractTransactionHash(publishResult);
		secureLogger.info('Profile updated successfully', { txHash });

		return (txHash);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		secureLogger.error('Failed to update profile', { error: message });

		// Check for voting conflict error
		if (message.includes('we have an existing vote for a successor') ||
            message.includes('cannot vote for this block')) {
			throw (new Error('Network is busy. Please try again in a few moments.'));
		}

		throw (new Error(`Failed to update profile: ${message}`));
	}
}
