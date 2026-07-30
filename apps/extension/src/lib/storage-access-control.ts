/**
 * Storage Access Control Utilities
 *
 * Provides functionality to manage storage access permissions (Private/Public mode)
 * using the Keeta SDK * Storage Access Control Utilities
 *
 * Similar to token-access-control.ts but tailored for storage accounts.
 */

import * as KeetaNet from '~/lib/platform/keetanet-client';

import { secureLogger } from './secure-logger';
import { assertSignerAccount } from './keeta-account-types';
import { toBaseFlagNames, type BaseFlagNames } from './permissions-utils';
import { readAccountDefaultPermissionFlags } from '@keetanetwork/wallet-core';

type PublishResult = Awaited<ReturnType<KeetaNet.UserClient['publishBuilder']>>;

export const extractPublishIdentifier = (result: PublishResult): string => {
	if ('voteStaple' in result) {
		const hash = result.voteStaple.blocksHash;
		if (hash && (typeof hash === 'string' || (typeof hash === 'object' && Object.prototype.hasOwnProperty.call(hash, 'toString')))) {
			return (String(hash));
		}
	}

	if ('blocks' in result) {
		const firstBlockHash = result.blocks[0]?.hash;
		if (firstBlockHash && (typeof firstBlockHash === 'string' || (typeof firstBlockHash === 'object' && Object.prototype.hasOwnProperty.call(firstBlockHash, 'toString')))) {
			return (String(firstBlockHash));
		}
	}

	return ('pending');
};

export type StorageAccessMode = 'public' | 'private';

export interface StorageAccessInfo {
	mode: StorageAccessMode;
	description: string;
}

/**
 * Set storage access permissions using the SDK directly
 *
 * Storage accounts differ from tokens in that they need to preserve STORAGE_CAN_HOLD
 * and STORAGE_DEPOSIT permissions while toggling the ACCESS flag.
 *
 * @param userClient - The Keeta UserClient instance
 * @param storageAddress - The storage account address as a string
 * @param accessMode - 'public' or 'private'
 * @returns Promise<string> - Transaction hash
 */
export async function setStorageAccess(
	userClient: KeetaNet.UserClient,
	storageAddress: string,
	accessMode: StorageAccessMode
): Promise<string> {
	try {
		secureLogger.info('Setting storage access mode', {
			accessMode,
			storageAddress
		});

		const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);

		const builder = userClient.initBuilder();

		// CRITICAL: Update accounts context to establish proper permission checks
		const signerAccount = assertSignerAccount(userClient.account);
		builder.updateAccounts({
			account: userClient.account,
			signer: signerAccount
		});

		// Get current storage info to preserve existing metadata
		const currentState = await userClient.state({ account: storageAccount });
		const currentInfo = currentState.info;

		secureLogger.debug('Current storage info snapshot', {
			name: currentInfo.name,
			description: currentInfo.description
		});

		// Build new permissions based on access mode
		// Storage accounts should always have STORAGE_CAN_HOLD and STORAGE_DEPOSIT
		// ACCESS flag determines public vs private mode
		const permissionFlags: BaseFlagNames = accessMode === 'public'
			? toBaseFlagNames(['ACCESS', 'STORAGE_CAN_HOLD', 'STORAGE_DEPOSIT'])
			: toBaseFlagNames([]);

		secureLogger.debug('Setting default permissions for storage', { permissionFlags, accessMode });

		// Update storage info with new permissions
		builder.setInfo({
			name: currentInfo.name ?? '',
			description: currentInfo.description ?? '',
			metadata: currentInfo.metadata ?? '',
			defaultPermission: new KeetaNet.lib.Permissions(permissionFlags)
		}, { account: storageAccount });

		secureLogger.debug('Computing storage access update transaction');
		// Compute and publish the transaction
		await builder.computeBlocks();

		secureLogger.debug('Publishing storage access update transaction');
		const publishResult = await userClient.publishBuilder(builder);
		const transactionHash = extractPublishIdentifier(publishResult);

		secureLogger.info('Storage access transaction published', { transactionHash, accessMode });
		return (transactionHash);
	} catch (error) {
		secureLogger.error('Failed to set storage access', error, { accessMode, storageAddress });
		const reason = error instanceof Error ? error.message : String(error);
		throw (new Error(`Failed to set storage access to ${accessMode}: ${reason}`));
	}
}

/**
 * Get current storage access mode
 *
 * @param userClient - The Keeta UserClient instance
 * @param storageAddress - The storage account address as a string
 * @returns Promise<StorageAccessInfo> - Current access mode and description
 */
export async function getStorageAccess(
	userClient: KeetaNet.UserClient,
	storageAddress: string
): Promise<StorageAccessInfo> {
	try {
		const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
		const state = await userClient.state({ account: storageAccount });
		// Check if ACCESS permission is granted
		const hasAccess = (readAccountDefaultPermissionFlags(state.info) ?? []).includes('ACCESS');

		return ({
			mode: hasAccess ? 'public' : 'private',
			description: hasAccess
				? 'Public storage - anyone can access this storage'
				: 'Private storage - restricted access, only authorized accounts can use this storage'
		});
	} catch (error) {
		secureLogger.error('Failed to get storage access', error);
		const reason = error instanceof Error ? error.message : String(error);
		throw (new Error(`Failed to get storage access: ${reason}`));
	}
}
