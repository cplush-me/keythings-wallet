import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Loader2, Plus, Trash2, Shield } from 'lucide-react';
import { Button } from '@keythings/extension-ui';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';
import { useUserClient } from '../lib/use-user-client';
import { toBaseFlagNames, type BaseFlagName, type BaseFlagNames } from '~/lib/permissions-utils';
import { applyBuilderPlan, buildUpdatePermissionsBundle } from '@keetanetwork/wallet-core';
import { showToast } from '~/lib/ui-store';
import { readAclAccountPrincipal } from '@keetanetwork/wallet-core';

const short = (value: string): string => (value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value);

type StorageAdminsProps = {
	onAddAdmin?: () => void;
	storageAddress: string;
	onAccountChange?: () => void;
};

type AdminAccount = {
	account: string;
	permissions: string[];
};

type RemoveState = {
	accountId: string | null;
	processing: boolean;
};

const AdminRow: React.FC<{
	admin: AdminAccount;
	onRemove: (admin: AdminAccount) => void;
	removing: boolean;
}> = ({ admin, onRemove, removing }) => {
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		if (!copied) {
			return;
		}
		const timeout = window.setTimeout(() => setCopied(false), 1200);
		return () => window.clearTimeout(timeout);
	}, [copied]);

	const handleCopy = useCallback(async () => {
		try {
			await copyTextToClipboardSecure(admin.account);
			setCopied(true);
		} catch (error) {
			secureLogger.error('Failed to copy admin address', error);
		}
	}, [admin.account]);

	const getPermissionLabel = (permissions: string[]) => {
		if (permissions.includes('OWNER')) return 'OWNER';
		if (permissions.includes('ADMIN')) return 'ADMIN';
		if (permissions.includes('STORAGE_DEPOSIT')) return 'DEPOSIT';
		if (permissions.includes('STORAGE_CAN_HOLD')) return 'HOLD';
		if (permissions.includes('UPDATE_INFO')) return 'UPDATE';
		return 'CUSTOM';
	};

	const getPermissionColor = (permissions: string[]) => {
		if (permissions.includes('OWNER')) return 'permission-tag--owner';
		if (permissions.includes('ADMIN')) return 'permission-tag--admin';
		if (permissions.includes('STORAGE_DEPOSIT') || permissions.includes('STORAGE_CAN_HOLD')) return 'permission-tag--mint';
		if (permissions.includes('UPDATE_INFO')) return 'permission-tag--update';
		return 'permission-tag--custom';
	};

	return (
		<div className="contacts-row">
			<div className="contacts-row-avatar" aria-hidden="true">
				<Shield size={18} />
			</div>
			<div className="contacts-row-info">
				<div className="contacts-row-name">Admin Account</div>
				<div className="contacts-row-address" title={admin.account}>
					{short(admin.account)}
				</div>
			</div>
			<div className="contacts-row-actions">
				<button
					type="button"
					className={`contacts-row-action ${copied ? 'contacts-row-action--success' : ''}`}
					onClick={handleCopy}
					aria-label="Copy address"
					title="Copy address"
				>
					<Copy size={16} />
				</button>
				<button
					type="button"
					className="contacts-row-action contacts-row-action--danger"
					onClick={() => onRemove(admin)}
					disabled={removing}
					aria-label="Remove admin"
					title="Remove admin"
				>
					{removing ? (
						<Loader2 size={16} className="animate-spin" />
					) : (
						<Trash2 size={16} />
					)}
				</button>
			</div>
			<div className="contacts-row-permissions">
				<span className={`permission-tag ${getPermissionColor(admin.permissions)}`}>
					{getPermissionLabel(admin.permissions)}
				</span>
			</div>
		</div>
	);
};

export const StorageAdmins: React.FC<StorageAdminsProps> = ({
	onAddAdmin,
	storageAddress,
	onAccountChange
}) => {
	const { client } = useUserClient();
	const [admins, setAdmins] = useState<AdminAccount[]>([]);
	const [loading, setLoading] = useState(false);
	const [removeState, setRemoveState] = useState<RemoveState>({
		accountId: null,
		processing: false
	});

	const loadAdmins = useCallback(async () => {
		if (!client || !storageAddress) {
			return;
		}

		try {
			setLoading(true);

			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			// Get all ACL entries for this storage using listACLsByEntity
			const aclEntries = await client.listACLsByEntity({ account: storageAccount });

			// Filter for entries with administrative permissions
			const adminAcls = aclEntries.filter(acl => {
				const flags = acl.permissions?.base?.flags || [];
				// Admin permissions for storage include: OWNER, ADMIN, STORAGE_DEPOSIT, STORAGE_CAN_HOLD, etc.
				return flags.some(flag =>
					flag === 'OWNER' ||
					flag === 'ADMIN' ||
					flag === 'STORAGE_DEPOSIT' ||
					flag === 'STORAGE_CAN_HOLD' ||
					flag === 'UPDATE_INFO' ||
					flag === 'PERMISSION_DELEGATE_ADD' ||
					flag === 'PERMISSION_DELEGATE_REMOVE'
				);
			});

			// Certificate ACL rows grant to any holder of a certificate rather than
			// to one account, so they have no address to display and are skipped.
			const adminAccounts: AdminAccount[] = adminAcls.flatMap(acl => {
				const principal = readAclAccountPrincipal(acl);
				if (principal === undefined) {
					return ([]);
				}

				return ([{
					account: principal.publicKeyString.get(),
					permissions: acl.permissions?.base?.flags || []
				}]);
			});

			setAdmins(adminAccounts);
			secureLogger.info('Loaded admin accounts from blockchain', {
				count: adminAccounts.length
			});
		} catch (error) {
			secureLogger.error('Failed to load admin accounts', error);
			setAdmins([]);
		} finally {
			setLoading(false);
		}
	}, [client, storageAddress]);

	useEffect(() => {
		void loadAdmins();
	}, [loadAdmins]);

	const handleRemoveAdmin = useCallback(async (admin: AdminAccount) => {
		if (!client || !storageAddress) {
			return;
		}

		setRemoveState({ accountId: admin.account, processing: true });

		try {
			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			// Determine the signer's rights on this storage to decide what can be revoked
			const signerAddress = client.signer?.publicKeyString.get();
			const aclEntries = await client.listACLsByEntity({ account: storageAccount });
			const signerAcl = signerAddress
				? aclEntries.find((acl) => readAclAccountPrincipal(acl)?.publicKeyString.get() === signerAddress)
				: undefined;
			const signerFlags: string[] = signerAcl?.permissions?.base?.flags || [];
			const signerIsOwner = signerFlags.includes('OWNER');

			const target = KeetaNet.lib.Account.fromPublicKeyString(admin.account);

			const builder = client.initBuilder();
			const signerAccount = client.signer ?? undefined;
			// const signerAccount = client.signer ?? undefined;
			// builder.updateAccounts({ account: storageAccount, ...(signerAccount ? { signer: signerAccount } : {}) });
			// Using implicit context if possible, or explicit

			if (admin.permissions.includes('OWNER')) {
				if (!signerIsOwner) {
					secureLogger.warn('Attempted to remove OWNER permission without OWNER rights');
					alert('Only the current storage owner can remove ownership.');
					setRemoveState({ accountId: null, processing: false });
					return;
				}

				const ownerCount = aclEntries.filter(acl =>
					acl.permissions?.base?.flags?.includes('OWNER')
				).length;

				if (ownerCount === 1) {
					secureLogger.info('Attempting to remove the only owner - network may reject if validation is still enforced', {
						account: admin.account,
						ownerCount
					});
				}

				const bundle = buildUpdatePermissionsBundle({
					principalAddress: target.publicKeyString.get(),
					permissions: [],
					method: 'SET',
					accountRef: 'account'
				});

				applyBuilderPlan(builder, bundle.plan, {
					account: storageAccount,
					signer: signerAccount
				});

				await builder.computeBlocks();
				await client.publishBuilder(builder);

				secureLogger.info('Removed OWNER permission', { account: admin.account });
				showToast('Admin removed successfully!', 'success');

				if (onAccountChange) {
					onAccountChange();
				}

				await loadAdmins();
				setRemoveState({ accountId: null, processing: false });
				return;
			}

			if (signerIsOwner) {
				// Owner can remove all admin permissions
				// Use SET with empty permissions to completely revoke access
				// This handles ADMIN, ACCESS, and OWNER correctly without delegation errors
				const bundle = buildUpdatePermissionsBundle({
					principalAddress: target.publicKeyString.get(),
					permissions: [],
					method: 'SET',
					accountRef: 'account'
				});

				applyBuilderPlan(builder, bundle.plan, {
					account: storageAccount,
					signer: signerAccount
				});
			} else {
				// Non-owner can only remove delegable flags
				const delegableFlags = admin.permissions.filter(flag =>
					flag === 'STORAGE_DEPOSIT' ||
					flag === 'STORAGE_CAN_HOLD' ||
					flag === 'UPDATE_INFO' ||
					flag === 'PERMISSION_DELEGATE_ADD' ||
					flag === 'PERMISSION_DELEGATE_REMOVE'
				);

				if (delegableFlags.length > 0) {
					const bundle = buildUpdatePermissionsBundle({
						principalAddress: target.publicKeyString.get(),
						permissions: delegableFlags,
						method: 'SUBTRACT',
						accountRef: 'account'
					});

					applyBuilderPlan(builder, bundle.plan, {
						account: storageAccount,
						signer: signerAccount
					});
				}
			}

			await builder.computeBlocks();
			await client.publishBuilder(builder);

			secureLogger.info('Removed admin permissions', { account: admin.account, removedOwner: admin.permissions.includes('OWNER') });
			showToast('Admin permissions removed successfully!', 'success');

			if (onAccountChange) {
				onAccountChange();
			}

			await loadAdmins();
		} catch (error) {
			const errorMessage = error instanceof Error ? error.message : String(error);
			secureLogger.error('Failed to remove admin account', errorMessage);
			showToast(`Failed to remove admin: ${errorMessage}`, 'error');

			if (errorMessage.includes('Invalid number of owners') || errorMessage.includes('Got 0/1')) {
				alert(
					'Cannot remove ownership: The network currently enforces "exactly 1 owner" validation.\n\n' +
					'Error: ' + errorMessage
				);
			}
		} finally {
			setRemoveState({ accountId: null, processing: false });
		}
	}, [client, storageAddress, onAccountChange, loadAdmins]);

	return (
		<div className="contacts-content developer-content developer-content--admins">
			<div className="unified-page-header">
				<h1>Admins</h1>
				<p>Manage accounts that have administrative permissions for your storage</p>
			</div>

			<div className="unified-section-header">
				<h3>Storage Admins</h3>
				<Button
					type="button"
					className="contacts-add-text"
					onClick={onAddAdmin}
					variant="ghost"

				>
					<Plus size={14} className="mr-2" />
					Add an admin
				</Button>
			</div>

			<div className="virtualized-contacts-list">
				<div className="contacts-list" aria-live="polite">
					{loading && admins.length === 0 ? (
						<div className="contacts-empty">
							<Loader2 size={18} className="animate-spin" />
							<span>Loading admins...</span>
						</div>
					) : admins.length === 0 ? (
						<div className="contacts-empty">
							<Shield size={18} />
							<p>No admins yet.</p>
						</div>
					) : (
						admins.map((admin) => (
							<AdminRow
								key={admin.account}
								admin={admin}
								onRemove={handleRemoveAdmin}
								removing={removeState.accountId === admin.account && removeState.processing}
							/>
						))
					)}
					{loading && admins.length > 0 && (
						<div className="contacts-empty text-muted">
							<Loader2 size={18} className="animate-spin" />
							<span>Refreshing admin list...</span>
						</div>
					)}
				</div>
			</div>
		</div>
	);
};
