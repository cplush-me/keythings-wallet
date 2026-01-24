/**
 * StorageDetailContent.tsx
 * 
 * Content-only component for Storage Details, following the Token Overview pattern.
 * Does NOT include its own PopupShellAction wrapper - the parent (Developer.tsx) provides that.
 * This ensures proper scroll behavior in popup mode.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Send, Copy, Check, Clock, Settings, ArrowRight, Globe, Lock, UserX, Shield } from 'lucide-react';
import { Skeleton } from '@keythings/extension-ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { safeParseJsonSimple } from '~/lib/safe-json';
import { getBlockedAccountsFromSDK } from '~/lib/blocked-accounts';

type StorageDetailContentProps = {
	storageAddress: string;
	onNavigate: (view: string, data?: Record<string, unknown>) => void;
};

type StorageInfo = {
	name: string;
	description: string;
	isPublic: boolean;
	canDeposit: boolean;
	canHold: boolean;
	adminCount?: number;
	blockedCount?: number;
};

// Helper component for detail cards (matching Token Overview style)


export const StorageDetailContent: React.FC<StorageDetailContentProps> = ({ storageAddress, onNavigate }) => {
	const { network, account, client } = useUserClient();
	const [addressCopied, setAddressCopied] = useState(false);
	const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);
	const [loading, setLoading] = useState(true);

	const hasAccessToManage = !!account;

	const loadStorageInfo = useCallback(async () => {
		if (!client || !storageAddress) {
			setLoading(false);
			return;
		}

		try {
			setLoading(true);
			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);

			// 1. Fetch Basic Info & Access Control
			const state = await client.state({ account: storageAccount });

			secureLogger.info('StorageDetailContent: Raw state from SDK', {
				storageAddress,
				infoKeys: state.info ? Object.keys(state.info) : [],
				defaultPermission: state.info?.defaultPermission,
				defaultPermissionType: typeof state.info?.defaultPermission
			});

			const info = state.info ?? {};

			// Handle both decoded and encoded permission formats
			let flags: string[] = [];

			if (info.defaultPermission) {
				if (typeof info.defaultPermission === 'object' && 'base' in info.defaultPermission) {
					const base = (info.defaultPermission as { base?: { flags?: string[] }}).base;
					flags = Array.isArray(base?.flags) ? base.flags : [];
				} else if (Array.isArray(info.defaultPermission)) {
					const encoded = info.defaultPermission as string[];
					if (encoded.length >= 1 && typeof encoded[0] === 'string') {
						const hexVal = encoded[0].startsWith('0x') ? encoded[0] : `0x${encoded[0]}`;
						const bitmask = parseInt(hexVal, 16);

						if ((bitmask & 0x1) !== 0) flags.push('ACCESS');
						if ((bitmask & 0x200) !== 0) flags.push('STORAGE_CAN_HOLD');
						if ((bitmask & 0x400) !== 0) flags.push('STORAGE_DEPOSIT');
					}
				}
			}

			// 2. Fetch Blocked Accounts
			let blockedCount = 0;
			try {
				const blockedAccounts = await getBlockedAccountsFromSDK(client, storageAccount);
				blockedCount = blockedAccounts.length;
			} catch (err) {
				secureLogger.error('Failed to load blocked accounts count', err);
			}

			// 3. Fetch Admins
			let adminCount = 0;
			try {
				const aclEntries = await client.listACLsByEntity({ account: storageAccount });
				const adminAcls = aclEntries.filter(acl => {
					const permFlags = acl.permissions?.base?.flags || [];
					return permFlags.some(flag =>
						flag === 'OWNER' ||
						flag === 'ADMIN' ||
						flag === 'STORAGE_DEPOSIT' ||
						flag === 'STORAGE_CAN_HOLD' ||
						flag === 'UPDATE_INFO' ||
						flag === 'PERMISSION_DELEGATE_ADD' ||
						flag === 'PERMISSION_DELEGATE_REMOVE'
					);
				});
				adminCount = adminAcls.length;
			} catch (err) {
				secureLogger.error('Failed to load admin count', err);
			}

			const isPublic = flags.includes('ACCESS');

			// Resolve name: Check metadata for mixed-case name, fallback to info.name
			let displayName = typeof info.name === 'string' && info.name.trim() ? info.name : 'Storage Account';

			if (typeof info.metadata === 'string' && info.metadata) {
				const parsed = safeParseJsonSimple(info.metadata) as { name?: string };
				if (parsed && typeof parsed.name === 'string' && parsed.name.trim()) {
					displayName = parsed.name;
				}
			}

			setStorageInfo({
				name: displayName,
				description: typeof info.description === 'string' ? info.description : '',
				isPublic,
				canDeposit: flags.includes('STORAGE_DEPOSIT'),
				canHold: flags.includes('STORAGE_CAN_HOLD'),
				adminCount,
				blockedCount
			});
		} catch (e) {
			secureLogger.error('StorageDetailContent: failed to load storage info', e);
			setStorageInfo({
				name: 'Storage Account',
				description: '',
				isPublic: false,
				canDeposit: false,
				canHold: false,
				adminCount: 0,
				blockedCount: 0
			});
		} finally {
			setLoading(false);
		}
	}, [client, storageAddress]);

	useEffect(() => {
		void loadStorageInfo();
	}, [loadStorageInfo]);

	const shortenAddress = (value: string): string =>
		value.length > 20 ? `${value.slice(0, 12)}...${value.slice(-6)}` : value;

	return (
		<div className="profile-identity-section">
			{/* Error state for locked wallet */}
			{!hasAccessToManage && (
				<div className="developer-error" role="alert">
					<AlertTriangle size={24} />
					<p>Unlock your wallet to manage this storage account.</p>
				</div>
			)}

			<div className="profile-avatar-view-container">
				<div className="profile-avatar-view" aria-hidden="true" style={{ background: 'var(--primary)', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '32px', fontWeight: '700' }}>
					{storageInfo?.name?.[0]?.toUpperCase() ?? 'S'}
				</div>

				<div className="send-review-grouped-card" style={{ marginTop: 24, textAlign: 'left', width: '100%' }}>
					{/* Name & Edit Row */}
					<div className="send-review-grouped-row">
						<div className="send-review-grouped-label">
							<Settings size={14} />
							<span>Name</span>
						</div>
						<div className="send-review-grouped-content" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
							<span className="send-review-grouped-value" style={{ fontWeight: 600 }}>
								{loading ? <Skeleton style={{ width: '100px', height: '20px' }} /> : (storageInfo?.name || 'Storage Account')}
							</span>
							<button
								type="button"
								className="profile-card-edit-button"
								onClick={() => onNavigate('storage-metadata', { storageAddress })}
								aria-label="Edit Metadata"
								style={{ position: 'static', padding: 4, margin: 0, height: 'auto' }}
								disabled={loading}
							>
								<Settings size={14} />
							</button>
						</div>
					</div>

					{/* Address Row */}
					<div
						className="send-review-grouped-row profile-address-row-card"
						onClick={() => {
							if (navigator?.clipboard?.writeText) {
								void navigator.clipboard.writeText(storageAddress);
								setAddressCopied(true);
								setTimeout(() => setAddressCopied(false), 2000);
							}
						}}
						role="button"
						tabIndex={0}
						onKeyDown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								if (navigator?.clipboard?.writeText) {
									void navigator.clipboard.writeText(storageAddress);
									setAddressCopied(true);
									setTimeout(() => setAddressCopied(false), 2000);
								}
							}
						}}
					>
						<div className="send-review-grouped-label">
							<Copy size={14} />
							<span>Address</span>
						</div>
						<div className="send-review-grouped-content">
							<span className="send-review-grouped-value font-mono" style={{ fontSize: 13 }}>
								{shortenAddress(storageAddress)}
							</span>
							{addressCopied ? <Check size={14} className="text-success" /> : <Copy size={14} className="text-muted" />}
						</div>
					</div>
				</div>
			</div>

			{/* Configuration Section */}
			<div className="send-payout-section" style={{ marginTop: 24, padding: 0 }}>
				<div className="send-payout-section-label">Configuration</div>
				<div className="send-payout-list-grouped">
					<button
						type="button"
						className="send-payout-item"
						onClick={() => onNavigate('storage-permissions', { storageAddress })}
					>
						<div className="send-payout-item-icon" aria-hidden="true">
							{storageInfo?.isPublic ? <Globe size={18} /> : <Lock size={18} />}
						</div>
						<div className="send-payout-item-meta">
							<span className="send-payout-item-label">Access Control</span>
							<span className="send-payout-item-subtitle">{loading ? 'Loading...' : (storageInfo?.isPublic ? 'Public' : 'Private')}</span>
						</div>
						<div className="send-payout-item-arrow" aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
							<span style={{ fontSize: 13, color: 'var(--muted)' }}>
								{loading ? '' : (storageInfo?.isPublic ? 'Public' : 'Private')}
							</span>
							<ArrowRight size={16} />
						</div>
					</button>
				</div>
			</div>

			{/* Manage Lists Section */}
			<div className="send-payout-section" style={{ marginTop: 24, padding: 0 }}>
				<div className="send-payout-section-label">Manage Lists</div>
				<div className="send-payout-list-grouped">
					{/* Blocked Accounts (Visible only if Public) */}
					{storageInfo?.isPublic && (
						<button
							type="button"
							className="send-payout-item"
							onClick={() => onNavigate('storage-blocked-accounts', { storageAddress })}
						>
							<div className="send-payout-item-icon" aria-hidden="true">
								<UserX size={18} />
							</div>
							<div className="send-payout-item-meta">
								<span className="send-payout-item-label">Blocked Accounts</span>
								<span className="send-payout-item-subtitle">Manage restricted users</span>
							</div>
							<div className="send-payout-item-arrow" aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
								<span style={{ fontSize: 13, color: 'var(--muted)' }}>
									{loading ? <Skeleton style={{ width: '20px', height: '16px' }} /> : (storageInfo?.blockedCount !== undefined ? storageInfo.blockedCount.toString() : '0')}
								</span>
								<ArrowRight size={16} />
							</div>
						</button>
					)}

					{/* Approved Accounts (Visible only if Private) */}
					{!storageInfo?.isPublic && (
						<button
							type="button"
							className="send-payout-item"
							onClick={() => onNavigate('storage-approved-accounts', { storageAddress })}
						>
							<div className="send-payout-item-icon" aria-hidden="true">
								<Check size={18} />
							</div>
							<div className="send-payout-item-meta">
								<span className="send-payout-item-label">Approved Accounts</span>
								<span className="send-payout-item-subtitle">Manage permitted users</span>
							</div>
							<div className="send-payout-item-arrow" aria-hidden="true">
								<ArrowRight size={16} />
							</div>
						</button>
					)}

					{/* Admins */}
					<button
						type="button"
						className="send-payout-item"
						onClick={() => onNavigate('storage-admins', { storageAddress })}
					>
						<div className="send-payout-item-icon" aria-hidden="true">
							<Shield size={18} />
						</div>
						<div className="send-payout-item-meta">
							<span className="send-payout-item-label">Admins</span>
							<span className="send-payout-item-subtitle">Manage administrative privileges</span>
						</div>
						<div className="send-payout-item-arrow" aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
							<span style={{ fontSize: 13, color: 'var(--muted)' }}>
								{loading ? <Skeleton style={{ width: '20px', height: '16px' }} /> : (storageInfo?.adminCount !== undefined ? storageInfo.adminCount.toString() : '0')}
							</span>
							<ArrowRight size={16} />
						</div>
					</button>
				</div>
			</div>

			{/* Actions Section */}
			<div className="send-payout-section" style={{ marginTop: 24, padding: 0 }}>
				<div className="send-payout-section-label">Actions</div>
				<div className="send-payout-list-grouped">
					<button
						type="button"
						className="send-payout-item"
						onClick={() => onNavigate('storage-withdraw', { storageAddress })}
					>
						<div className="send-payout-item-icon" aria-hidden="true">
							<Send size={18} />
						</div>
						<div className="send-payout-item-meta">
							<span className="send-payout-item-label">Withdraw Assets</span>
							<span className="send-payout-item-subtitle">Transfer tokens</span>
						</div>
						<div className="send-payout-item-arrow" aria-hidden="true">
							<ArrowRight size={16} />
						</div>
					</button>

					<button
						type="button"
						className="send-payout-item"
						onClick={() => onNavigate('storage-activity', { storageAddress })}
					>
						<div className="send-payout-item-icon" aria-hidden="true">
							<Clock size={18} />
						</div>
						<div className="send-payout-item-meta">
							<span className="send-payout-item-label">Recent Activity</span>
							<span className="send-payout-item-subtitle">View history</span>
						</div>
						<div className="send-payout-item-arrow" aria-hidden="true">
							<ArrowRight size={16} />
						</div>
					</button>
				</div>
			</div>
		</div>
	);
};
