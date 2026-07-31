import type * as KeetaNet from '~/lib/platform/keetanet-client';
import { applyBuilderPlanAsync, buildTokenCreateBundle } from '@keetanetwork/wallet-core';
import { assertSignerAccount } from '~/lib/keeta-account-types';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';
import { extractPublishIdentifier } from './token-access-control';
import { withVotingConflictRecovery } from '~/lib/voting-conflict';

export type TokenCreationAccessMode = 'private' | 'public';

export interface TokenCreationIconData {
	type?: 'letter' | 'image' | 'svg';
	letter?: string;
	bgColor?: string;
	textColor?: string;
	shape?: 'circle' | 'square';
	/** Base64 raster image data URL (for type='image') */
	imageData?: string;
	/** Raw SVG string (for type='svg') */
	svgData?: string;
	[key: string]: unknown;
}

// V1 KisMetadata type removed - V2 only

/**
 * Parameters for creating a new token.
 * Uses V2 metadata schema aligned 1:1 with KeetaNet SDK.
 */
export interface CreateTokenParams {
	client: KeetaNet.UserClient;
	adminAddress?: string;
	/** Display name (long form) - stored in AccountInfo.description and metadata.name */
	name: string;
	initialSupply: bigint;
	/** Token ticker - aligned with SDK naming (use this instead of 'symbol') */
	ticker?: string;
	decimalPlaces?: number;
	accessMode?: TokenCreationAccessMode;
	icon?: TokenCreationIconData;
}

export async function createTokenWithMetadata(params: CreateTokenParams): Promise<{ tokenAddress: string; transactionHash: string }> {
	const {
		client,
		adminAddress,
		name,
		initialSupply,
		ticker,
		decimalPlaces = 9,
		accessMode = 'public',
		icon
	} = params;

	const ownerAccount = assertSignerAccount(client.account);

	const coreIcon = (() => {
		if (!icon) {
			return(undefined);
		}
		if (icon.type === 'svg' && typeof icon.svgData === 'string') {
			return({ type: 'svg' as const, svgData: icon.svgData });
		}
		if (icon.type === 'image' && typeof icon.imageData === 'string') {
			return({ type: 'image' as const, imageData: icon.imageData });
		}
		return(undefined);
	})();

	// Everything from initBuilder() onwards is rebuilt per attempt, because
	// withVotingConflictRecovery may run this twice and a builder computed
	// against a stale chain head cannot be reused.
	const buildAndPublish = async (): Promise<{ tokenAddress: string; transactionHash: string }> => {
		const builder = client.initBuilder();

		const bundle = buildTokenCreateBundle({
			name,
			initialSupply: typeof initialSupply === 'bigint' ? initialSupply : BigInt(initialSupply),
			ticker,
			decimalPlaces,
			accessMode,
			adminAddress,
			icon: coreIcon
		});

		const planState = await applyBuilderPlanAsync(builder, bundle.plan, {
			account: ownerAccount,
			signer: ownerAccount
		});

		const tokenAddress = normalizeAccountPublicKey(planState.target);
		if (!tokenAddress) {
			throw(new Error('Unable to resolve token account identifier.'));
		}

		const publishResult = await client.publishBuilder(builder);
		const transactionHash = extractPublishIdentifier(publishResult);

		// Return both the token address and hash for optimistic updates
		return({
			tokenAddress,
			transactionHash
		});
	};

	return(await withVotingConflictRecovery(client, buildAndPublish));
}
