/**
 * Token Access Control Utilities
 *
 * Provides functionality to manage token access permissions (Private/Public mode)
 * using the Keeta SDK directly without wrappers.
 */

import * as KeetaNet from '~/lib/platform/keetanet-client';

import { secureLogger } from '~/lib/secure-logger';
import type { GenericAccount, TokenAddress } from '~/lib/keeta-account-types';
import { assertSignerAccount } from '~/lib/keeta-account-types';
import { toBaseFlagNames, type BaseFlagNames } from '~/lib/permissions-utils';
import { applyBuilderPlan, buildUpdatePermissionsBundle } from '@keetanetwork/wallet-core';
import { readAccountDefaultPermissionFlags } from '@keetanetwork/wallet-core';
import { readAclAccountPrincipal } from '@keetanetwork/wallet-core';

type PublishResult = Awaited<ReturnType<KeetaNet.UserClient['publishBuilder']>>;

export const extractPublishIdentifier = (result: PublishResult): string => {
	if ('voteStaple' in result) {
		const hash = result.voteStaple.blocksHash;
		if (hash && typeof hash.toString === 'function') {
			return(hash.toString());
		}
	}

	if ('blocks' in result) {
		const firstBlockHash = result.blocks[0]?.hash;
		if (firstBlockHash && typeof firstBlockHash.toString === 'function') {
			return(firstBlockHash.toString());
		}
	}

	return('pending');
};

export type TokenAccessMode = 'public' | 'private';

export interface TokenAccessInfo {
	mode: TokenAccessMode;
	description: string;
}

/**
 * Set token access permissions using the SDK directly
 *
 * @param userClient - The Keeta UserClient instance
 * @param token - The token to modify
 * @param accessMode - 'public' or 'private'
 * @returns Promise<string> - Transaction hash
 */
export async function setTokenAccess(
	userClient: KeetaNet.UserClient,
	token: TokenAddress,
	accessMode: TokenAccessMode
): Promise<string> {
	try {
		secureLogger.info('Setting token access mode', {
			accessMode,
			token: token.publicKeyString.get()
		});

		const builder = userClient.initBuilder();

		// CRITICAL: Update accounts context to establish proper permission checks
		const signerAccount = assertSignerAccount(userClient.account);
		builder.updateAccounts({
			account: userClient.account,
			signer: signerAccount
		});

		// Get current token info to preserve existing metadata
		const currentState = await userClient.state({ account: token });
		const currentInfo = currentState.info;

		const currentFlags = readAccountDefaultPermissionFlags(currentState.info);
		secureLogger.debug('Current token info snapshot', {
			name: currentInfo.name,
			description: currentInfo.description,
			currentPermissions: currentFlags ?? []
		});

		// Determine permissions based on access mode
		const permissions: BaseFlagNames = accessMode === 'public'
			? toBaseFlagNames(['ACCESS'])
			: toBaseFlagNames([]);

		secureLogger.debug('Setting default permissions for token', { permissions });

		// Update token info with new permissions
		builder.setInfo({
			name: currentInfo.name ?? '',
			description: currentInfo.description ?? '',
			metadata: currentInfo.metadata ?? '',
			defaultPermission: new KeetaNet.lib.Permissions(permissions)
		}, { account: token });

		secureLogger.debug('Computing token access update transaction');
		// Compute and publish the transaction
		await builder.computeBlocks();

		secureLogger.debug('Publishing token access update transaction');
		const publishResult = await userClient.publishBuilder(builder);
		const transactionHash = extractPublishIdentifier(publishResult);

		secureLogger.info('Token access transaction published', { transactionHash, publishResult });
		return(transactionHash);
	} catch (error) {
		secureLogger.error('Failed to set token access', error, { accessMode });
		const reason = error instanceof Error ? error.message : String(error);
		throw(new Error(`Failed to set token access to ${accessMode}: ${reason}`));
	}
}

/**
 * Get current token access mode
 *
 * @param userClient - The Keeta UserClient instance
 * @param token - The token to check
 * @returns Promise<TokenAccessInfo> - Current access mode and description
 */
export async function getTokenAccess(
	userClient: KeetaNet.UserClient,
	token: TokenAddress
): Promise<TokenAccessInfo> {
	try {
		const state = await userClient.state({ account: token });

		// Check if ACCESS permission is granted
		const hasAccess = (readAccountDefaultPermissionFlags(state.info) ?? []).includes('ACCESS');

		return({
			mode: hasAccess ? 'public' : 'private',
			description: hasAccess
				? 'Public token - anyone can hold and use this token'
				: 'Private token - restricted access, only authorized accounts can hold this token'
		});
	} catch (error) {
		secureLogger.error('Failed to get token access', error);
		const reason = error instanceof Error ? error.message : String(error);
		throw(new Error(`Failed to get token access: ${reason}`));
	}
}

/**
 * Grant specific access to an account for a private token
 *
 * @param userClient - The Keeta UserClient instance
 * @param token - The token
 * @param targetAccount - The account to grant access to
 * @param permissions - Specific permissions to grant (default: ['ACCESS'])
 * @returns Promise<string> - Transaction hash
 */
export async function grantTokenAccess(
	userClient: KeetaNet.UserClient,
	token: TokenAddress,
	targetAccount: GenericAccount,
	permissions: BaseFlagNames = toBaseFlagNames(['ACCESS'])
): Promise<string> {
	try {
		const builder = userClient.initBuilder();

		const signerAccount = assertSignerAccount(userClient.account);
		const bundle = buildUpdatePermissionsBundle({
			principalAddress: targetAccount.publicKeyString.get(),
			permissions,
			method: 'ADD',
			accountRef: 'target'
		});

		applyBuilderPlan(builder, bundle.plan, {
			account: userClient.account,
			signer: signerAccount,
			target: token
		});

		// Compute and publish the transaction
		await builder.computeBlocks();
		const publishResult = await userClient.publishBuilder(builder);

		return(extractPublishIdentifier(publishResult));
	} catch (error) {
		secureLogger.error('Failed to grant token access', error);
		const reason = error instanceof Error ? error.message : String(error);
		throw(new Error(`Failed to grant token access: ${reason}`));
	}
}

/**
 * Revoke specific access from an account for a private token
 *
 * @param userClient - The Keeta UserClient instance
 * @param token - The token
 * @param targetAccount - The account to revoke access from
 * @param permissions - Specific permissions to revoke (default: ['ACCESS'])
 * @returns Promise<string> - Transaction hash
 */
export async function revokeTokenAccess(
	userClient: KeetaNet.UserClient,
	token: TokenAddress,
	targetAccount: GenericAccount,
	permissions: BaseFlagNames = toBaseFlagNames(['ACCESS'])
): Promise<string> {
	try {
		const builder = userClient.initBuilder();

		const signerAccount = assertSignerAccount(userClient.account);
		const bundle = buildUpdatePermissionsBundle({
			principalAddress: targetAccount.publicKeyString.get(),
			permissions,
			method: 'SUBTRACT',
			accountRef: 'target'
		});

		applyBuilderPlan(builder, bundle.plan, {
			account: userClient.account,
			signer: signerAccount,
			target: token
		});

		// Compute and publish the transaction
		await builder.computeBlocks();
		const publishResult = await userClient.publishBuilder(builder);

		return(extractPublishIdentifier(publishResult));
	} catch (error) {
		secureLogger.error('Failed to revoke token access', error);
		const reason = error instanceof Error ? error.message : String(error);
		throw(new Error(`Failed to revoke token access: ${reason}`));
	}
}

/**
 * List all accounts with access to a token
 *
 * @param userClient - The Keeta UserClient instance
 * @param token - The token to check
 * @returns Promise<Array<{account: string, permissions: string[]}>> - List of accounts with their permissions
 */
export async function listTokenAccess(
	userClient: KeetaNet.UserClient,
	token: TokenAddress
): Promise<{ account: string; permissions: string[] }[]> {
	try {
		const acls = await userClient.listACLsByEntity({ account: token });

		// Certificate ACL rows grant to any holder of a certificate rather than to
		// one account, so they have no address to list here and are skipped.
		return(acls.flatMap((acl) => {
			const principal = readAclAccountPrincipal(acl);
			if (principal === undefined) {
				return ([]);
			}

			return ([{
				account: principal.publicKeyString.get(),
				permissions: acl.permissions.base.flags || []
			}]);
		}));
	} catch (error) {
		secureLogger.error('Failed to list token access', error);
		const reason = error instanceof Error ? error.message : String(error);
		throw(new Error(`Failed to list token access: ${reason}`));
	}
}

/**
 * Check if an account has access to a token
 *
 * @param userClient - The Keeta UserClient instance
 * @param token - The token to check
 * @param targetAccount - The account to check access for
 * @returns Promise<boolean> - Whether the account has access
 */
export async function hasTokenAccess(
	userClient: KeetaNet.UserClient,
	token: TokenAddress,
	targetAccount: GenericAccount
): Promise<boolean> {
	try {
		const acls = await userClient.listACLsByEntity({ account: token });

		// Check if the target account has any permissions
		// Only account-principal rows can be matched to a specific address. A
		// certificate row could also grant access to a holder of that certificate;
		// that is not resolved here.
		const hasAccess = acls.some((acl) => {
			const principal = readAclAccountPrincipal(acl);
			return (principal?.publicKeyString.get() === targetAccount.publicKeyString.get() &&
				(acl.permissions.base.flags?.includes('ACCESS') ?? false));
		});

		return(hasAccess);
	} catch (error) {
		secureLogger.error('Failed to check token access', error);
		const reason = error instanceof Error ? error.message : String(error);
		throw(new Error(`Failed to check token access: ${reason}`));
	}
}
