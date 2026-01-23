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
const DetailCard = ({
	icon,
	title,
	value,
	subValue,
	description,
	onClick,
	className
}: {
	icon: React.ReactNode;
	title: string;
	value?: React.ReactNode;
	subValue?: React.ReactNode;
	description?: string;
	onClick?: () => void;
	className?: string;
}) => (
	<div
		className={`token-card ${onClick ? 'token-card--clickable' : ''} ${className || ''}`}
		onClick={onClick}
		role={onClick ? 'button' : undefined}
		tabIndex={onClick ? 0 : undefined}
		onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
		style={{
			minHeight: '44px',
			height: 'auto',
			padding: '10px 12px',
			gap: '10px',
			alignItems: 'center'
		}}
	>
		<div className="token-card-icon" style={{ width: '28px', height: '28px', flexShrink: 0 }}>
			{icon}
		</div>

		<div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', minWidth: 0, gap: '8px' }}>
			<div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
				<span
					className="text-text"
					style={{
						fontSize: '14px',
						fontWeight: '600',
						whiteSpace: 'nowrap'
					}}
				>
					{title}
				</span>

				{description && (
					<span
						className="text-muted"
						style={{
							fontSize: '12px',
							lineHeight: '1.4',
							whiteSpace: 'normal'
						}}
					>
						{description}
					</span>
				)}
			</div>

			<div
				className="text-muted"
				style={{
					display: 'flex',
					alignItems: 'center',
					gap: '4px',
					fontSize: '13px',
					fontWeight: '500',
					whiteSpace: 'nowrap',
					flexShrink: 0
				}}
			>
				{value}
				{subValue && (
					<span style={{ opacity: 0.7 }}>
						• {subValue}
					</span>
				)}
			</div>
		</div>

		{onClick && (
			<ArrowRight size={14} className="text-muted" style={{ flexShrink: 0 }} />
		)}
	</div>
);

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
		<>
			{/* Error state for locked wallet */}
			{!hasAccessToManage && (
				<div className="developer-error" role="alert">
					<AlertTriangle size={24} />
					<p>Unlock your wallet to manage this storage account.</p>
				</div>
			)}

			{/* Storage Header - Token Overview Style */}
			<div
				style={{
					position: 'relative',
					display: 'flex',
					flexDirection: 'column',
					alignItems: 'center',
					padding: '16px 0 20px',
					gap: '8px'
				}}
			>
				{/* Edit Metadata Button - Upper Right Corner - Always Visible */}
				<button
					type="button"
					className="profile-card-edit-button"
					onClick={() => onNavigate('storage-metadata', { storageAddress })}
					aria-label="Edit Metadata"
					disabled={loading}
					style={{ opacity: loading ? 0.5 : 1 }}
				>
					<Settings size={14} />
					<span>Edit Metadata</span>
				</button>

				{/* Avatar - Always Visible */}
				<div
					className="bg-primary text-white"
					style={{
						width: '80px',
						height: '80px',
						borderRadius: '50%',
						overflow: 'hidden',
						boxShadow: '0 4px 12px rgba(0,0,0,0.1)',
						display: 'flex',
						alignItems: 'center',
						justifyContent: 'center',
						fontSize: '32px',
						fontWeight: '700'
					}}
				>
					{storageInfo?.name?.[0]?.toUpperCase() ?? 'S'}
				</div>

				{/* Name - Shows immediate text with loading indicator */}
				<h1 className="text-xl font-bold mb-0 text-text">
					{loading ? (
						<span className="text-muted animate-pulse">
							Loading storage...
						</span>
					) : (
						storageInfo?.name || 'Storage Account'
					)}
				</h1>

				{/* Address Chip - Copy Functionality */}
				<button
					type="button"
					className="profile-address-chip profile-address-chip--clickable"
					onClick={() => {
						if (navigator?.clipboard?.writeText) {
							void navigator.clipboard.writeText(storageAddress);
							setAddressCopied(true);
							setTimeout(() => setAddressCopied(false), 2000);
						}
					}}
					title="Copy address"
				>
					<span className="profile-address-text">{shortenAddress(storageAddress)}</span>
					{addressCopied ? <Check size={14} className="text-success" /> : <Copy size={14} className="profile-address-icon" />}
				</button>
			</div>

			{/* Configuration Section */}
			<div className="token-card-list" style={{ marginTop: '16px', gap: '8px' }}>
				<h3 className="text-xs font-semibold text-muted mb-1 pl-1">
					Configuration
				</h3>

				{/* Access Control - Icon always visible, value shows loading state */}
				<DetailCard
					icon={storageInfo?.isPublic ? <Globe size={16} /> : <Lock size={16} />}
					title="Access Control"
					value={loading ? (
						<span className="text-muted animate-pulse inline-flex items-center gap-1">
							<svg className="animate-spin" width="12" height="12" viewBox="0 0 12 12">
								<circle cx="6" cy="6" r="5" stroke="currentColor" strokeWidth="2" fill="none" />
							</svg>
							Loading...
						</span>
					) : (storageInfo?.isPublic ? 'Public' : 'Private')}
					onClick={() => onNavigate('storage-permissions', { storageAddress })}
				/>
			</div>

			{/* Lists Section */}
			<div className="token-card-list" style={{ marginTop: '20px', gap: '8px' }}>
				<h3 className="text-xs font-semibold text-muted mb-1 pl-1">
					Manage Lists
				</h3>

				{/* Blocked Accounts (Visible only if Public) - Icon always visible */}
				{storageInfo?.isPublic && (
					<DetailCard
						icon={<UserX size={16} />}
						title="Blocked Accounts"
						description="Manage users restricted from this storage"
						value={loading ? (
							<span className="text-muted animate-pulse inline-flex items-center gap-1">
								<svg className="animate-spin" width="12" height="12" viewBox="0 0 12 12">
									<circle cx="6" cy="6" r="5" stroke="currentColor" strokeWidth="2" fill="none" />
								</svg>
							</span>
						) : (storageInfo?.blockedCount !== undefined ? storageInfo.blockedCount.toString() : '0')}
						onClick={() => onNavigate('storage-blocked-accounts', { storageAddress })}
					/>
				)}

				{/* Approved Accounts (Visible only if Private) - Icon always visible */}
				{!storageInfo?.isPublic && (
					<DetailCard
						icon={<Check size={16} />}
						title="Approved Accounts"
						description="Manage users allowed to access this storage"
						value={loading ? (
							<span className="text-muted animate-pulse inline-flex items-center gap-1">
								<svg className="animate-spin" width="12" height="12" viewBox="0 0 12 12">
									<circle cx="6" cy="6" r="5" stroke="currentColor" strokeWidth="2" fill="none" />
								</svg>
							</span>
						) : undefined}
						onClick={() => onNavigate('storage-approved-accounts', { storageAddress })}
					/>
				)}

				{/* Admins (Always Visible) - Icon always visible */}
				<DetailCard
					icon={<Shield size={16} />}
					title="Admins"
					description="Manage users with administrative privileges"
					value={loading ? (
						<span className="text-muted animate-pulse inline-flex items-center gap-1">
							<svg className="animate-spin" width="12" height="12" viewBox="0 0 12 12">
								<circle cx="6" cy="6" r="5" stroke="currentColor" strokeWidth="2" fill="none" />
							</svg>
						</span>
					) : (storageInfo?.adminCount !== undefined ? storageInfo.adminCount.toString() : '0')}
					onClick={() => onNavigate('storage-admins', { storageAddress })}
				/>
			</div>

			{/* Actions Section */}
			<div className="token-card-list" style={{ marginTop: '8px', gap: '8px' }}>
				<h3 className="text-xs font-semibold text-muted mb-1 pl-1">
					Actions
				</h3>

				{/* Withdraw */}
				<DetailCard
					icon={<Send size={16} />}
					title="Withdraw Assets"
					description="Transfer tokens"
					onClick={() => onNavigate('storage-withdraw', { storageAddress })}
				/>

				{/* Activity */}
				<DetailCard
					icon={<Clock size={16} />}
					title="Recent Activity"
					description="View history"
					onClick={() => onNavigate('storage-activity', { storageAddress })}
				/>
			</div>


		</>
	);
};
