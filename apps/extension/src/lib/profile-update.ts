/**
 * Profile Update Utilities
 *
 * Handles updating user account profile information using the Keeta SDK setInfo method.
 * Follows the same patterns as StorageUpdateMetadata.tsx and token-metadata.ts.
 */
import type * as KeetaNet from '~/lib/platform/keetanet-client';
import {
	applyBuilderPlan,
	buildProfileUpdateBundle,
	calculateAvatarBudget as calculateAvatarBudgetCore,
	calculateProfileSize as calculateProfileSizeCore,
	getProfileInfo as getProfileInfoCore,
	getProfileInfoForAddress as getProfileInfoForAddressCore,
	parseProfileMetadata as parseProfileMetadataCore,
	type ProfileAvatar as ProfileAvatarCore,
	type ProfileInfo as ProfileInfoCore,
	type ProfileMetadata as ProfileMetadataCore
} from '@keetanetwork/wallet-core';
import { assertSignerAccount } from './keeta-account-types';
import { normalizeAccountPublicKey } from './public-key-utils';
import { secureLogger } from './secure-logger';
import { DEFAULT_PROFILE_INFO, normalizeProfileInfo } from './profile-validation';

export type ProfileAvatar = ProfileAvatarCore;

/**
 * Profile metadata structure stored in the account's metadata field.
 * storage format: Base64 encoded string of this JSON structure.
 */
export type ProfileMetadata = ProfileMetadataCore;

/**
 * Parameters for updating user profile
 */
export interface UpdateProfileParams {
	client: KeetaNet.UserClient;
	displayName: string;
	bio?: string;
	avatar?: ProfileAvatarCore;
	/** Base64-encoded X25519 public key for encrypted messaging */
	encryptionKey?: string;
}

/**
 * Profile info returned from the chain
 */
export type ProfileInfo = ProfileInfoCore;

/**
 * Calculate the base64 length of a ProfileMetadata payload.
 */
export function calculateProfileSize(metadata: ProfileMetadata): number {
	return (calculateProfileSizeCore(metadata));
}

/**
 * Calculate the effective avatar budget (in characters) based on the current metadata fields.
 * Uses an empty avatar as the baseline to account for key overhead.
 */
export function calculateAvatarBudget(
	displayName: string
): number {
	return (calculateAvatarBudgetCore(displayName));
}

/**
 * Parse profile metadata from a metadata string (JSON or Base64)
 */
export function parseProfileMetadata(metadataStr?: string | null): ProfileMetadata | null {
	return (parseProfileMetadataCore(metadataStr));
}

/**
 * Get current profile info from the user's account
 */
export async function getProfileInfo(client: KeetaNet.UserClient): Promise<ProfileInfo> {
	try {
		const info = await getProfileInfoCore(client);
		return (normalizeProfileInfo(info));
	} catch {
		return ({ ...DEFAULT_PROFILE_INFO });
	}
}

/**
 * Get profile info for any Keeta address
 */
export async function getProfileInfoForAddress(
	client: KeetaNet.UserClient,
	address: string
): Promise<ProfileInfo> {
	try {
		const info = await getProfileInfoForAddressCore(client, address);
		return (normalizeProfileInfo(info));
	} catch {
		return ({ ...DEFAULT_PROFILE_INFO });
	}
}

/**
 * Extract transaction hash from publish result
 */
function extractTransactionHash(result: unknown): string {
	const isTxResult = (v: unknown): v is { hash?: unknown; transactionHash?: unknown; id?: unknown } =>
		typeof v === 'object' && v !== null;

	if (!isTxResult(result)) {
		return ('unknown');
	}

	const obj = result;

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
	const { client, displayName, bio, avatar, encryptionKey } = params;

	if (!client) {
		throw (new Error('A connected wallet is required to update profile.'));
	}

	const signerAccount = assertSignerAccount(client.account);

	try {
		const builder = client.initBuilder();

		const bundle = buildProfileUpdateBundle({
			displayName,
			bio,
			avatar,
			encryptionKey,
			account: normalizeAccountPublicKey(client.account) ?? undefined
		});

		applyBuilderPlan(
			builder,
			bundle.plan,
			{ account: client.account, signer: signerAccount }
		);

		secureLogger.info('Updating profile', {
			normalizedName: bundle.intent.normalizedName,
			displayName: bundle.intent.displayName,
			hasBio: !!bundle.intent.bio,
			hasAvatar: !!bundle.intent.avatar,
			metadataSize: bundle.intent.metadataSize,
			limit: bundle.intent.metadataLimit
		});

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
