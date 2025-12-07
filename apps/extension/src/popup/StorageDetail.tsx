import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, HardDrive, Send, Copy, Check, Clock, Settings, WalletCards, ArrowRight, Globe, Lock, ExternalLink, UserX, Shield } from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { Button } from '~/components/ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import './pages/storage.css';

import { StorageUpdateMetadata } from './StorageUpdateMetadata';
import { StoragePermissions } from './StoragePermissions';
import { StorageWithdraw } from './StorageWithdraw';
import { StorageRecentActivity } from './StorageRecentActivity';
import { StorageBlockedAccounts } from './StorageBlockedAccounts';
import { StorageApprovedAccounts } from './StorageApprovedAccounts';
import { StorageAdmins } from './StorageAdmins';
import { StorageAddBlockedAccount } from './StorageAddBlockedAccount';

type StorageDetailProps = {
	storageAddress: string;
	onBack?: () => void;
};

type StorageView = 'MAIN' | 'METADATA' | 'PERMISSIONS' | 'WITHDRAW' | 'ACTIVITY' | 'BLOCKED_ACCOUNTS' | 'APPROVED_ACCOUNTS' | 'ADMINS' | 'ADD_BLOCKED_ACCOUNT';

type StorageInfo = {
	name: string;
	description: string;
	isPublic: boolean;
	canDeposit: boolean;
	canHold: boolean;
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
			height: description ? 'auto' : '44px',
			padding: description ? '10px 12px' : '0 12px',
			gap: '10px'
		}}
	>
		<div className="token-card-icon" style={{ width: '28px', height: '28px', flexShrink: 0, marginTop: description ? '2px' : '0' }}>
			{icon}
		</div>
		<div
			style={{
				display: 'flex',
				flexDirection: description ? 'column' : 'row',
				alignItems: description ? 'flex-start' : 'center',
				justifyContent: description ? 'center' : 'space-between',
				flex: 1,
				minWidth: 0,
				gap: description ? '2px' : '8px'
			}}
		>
			<span
				className="text-text"
				style={{
					fontSize: '13px',
					fontWeight: '500',
					whiteSpace: 'nowrap'
				}}
			>
				{title}
			</span>

			{description ? (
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
			) : (
				<div
					className="text-muted"
					style={{
						display: 'flex',
						alignItems: 'center',
						gap: '4px',
						fontSize: '13px',
						fontWeight: '500',
						whiteSpace: 'nowrap',
						overflow: 'hidden',
						textOverflow: 'ellipsis'
					}}
				>
					{value}
					{subValue && (
						<span style={{ opacity: 0.7 }}>
							• {subValue}
						</span>
					)}
				</div>
			)}
		</div>
		{onClick && (
			<ArrowRight size={14} className="text-muted" style={{ flexShrink: 0, marginTop: description ? '4px' : '0' }} />
		)}
	</div>
);

const StorageDetail: React.FC<StorageDetailProps> = ({ storageAddress, onBack }) => {
	const { network, account, client } = useUserClient();
	const [view, setView] = useState<StorageView>('MAIN');
	const [addressCopied, setAddressCopied] = useState(false);
	const [storageInfo, setStorageInfo] = useState<StorageInfo | null>(null);
	const [loading, setLoading] = useState(true);

	const hasAccessToManage = !!account;

	const explorerBase = useMemo(
		() => (network === 'main' ? 'https://explorer.keeta.com/account/' : 'https://explorer.test.keeta.com/account/'),
		[network]
	);

	// Load storage account state
	const loadStorageInfo = useCallback(async () => {
		if (!client || !storageAddress) {
			setLoading(false);
			return;
		}

		try {
			setLoading(true);
			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			const state = await client.state({ account: storageAccount }) as {
				info?: {
					name?: string;
					description?: string;
					defaultPermission?: { base?: { flags?: string[] } };
				};
			};

			const info = state.info ?? {};
			const flags = Array.isArray(info.defaultPermission?.base?.flags)
				? (info.defaultPermission?.base?.flags as string[])
				: [];

			setStorageInfo({
				name: typeof info.name === 'string' && info.name.trim() ? info.name : 'Storage Account',
				description: typeof info.description === 'string' ? info.description : '',
				isPublic: flags.includes('ACCESS'),
				canDeposit: flags.includes('STORAGE_DEPOSIT'),
				canHold: flags.includes('STORAGE_CAN_HOLD')
			});
		} catch (e) {
			secureLogger.error('StorageDetail: failed to load storage info', e);
			setStorageInfo({
				name: 'Storage Account',
				description: '',
				isPublic: false,
				canDeposit: false,
				canHold: false
			});
		} finally {
			setLoading(false);
		}
	}, [client, storageAddress]);

	useEffect(() => {
		void loadStorageInfo();
	}, [loadStorageInfo]);

	const handleBackToMain = useCallback(() => {
		setView('MAIN');
		void loadStorageInfo();
	}, [loadStorageInfo]);

	const handleBackToPermissions = useCallback(() => {
		setView('MAIN');
		void loadStorageInfo();
	}, [loadStorageInfo]);

	const shortenAddress = (value: string): string =>
		value.length > 20 ? `${value.slice(0, 12)}...${value.slice(-6)}` : value;

	if (view === 'METADATA') {
		return <StorageUpdateMetadata storageAddress={storageAddress} onBack={handleBackToMain} />;
	}

	if (view === 'PERMISSIONS') {
		return (
			<StoragePermissions
				storageAddress={storageAddress}
				onBack={handleBackToMain}
			/>
		);
	}

	if (view === 'BLOCKED_ACCOUNTS') {
		return (
			<PopupShellAction
				title="Blocked Accounts"
				onBack={handleBackToPermissions}
			>
				<StorageBlockedAccounts
					storageAddress={storageAddress}
					onAddBlockedAccount={() => setView('ADD_BLOCKED_ACCOUNT')}
				/>
			</PopupShellAction>
		);
	}

	if (view === 'ADD_BLOCKED_ACCOUNT') {
		return (
			<PopupShellAction
				title="Add Blocked Account"
				onBack={() => setView('BLOCKED_ACCOUNTS')}
			>
				<StorageAddBlockedAccount
					storageAddress={storageAddress}
					onComplete={() => setView('BLOCKED_ACCOUNTS')}
				/>
			</PopupShellAction>
		);
	}

	if (view === 'APPROVED_ACCOUNTS') {
		return (
			<PopupShellAction
				title="Approved Accounts"
				onBack={handleBackToPermissions}
			>
				<StorageApprovedAccounts storageAddress={storageAddress} />
			</PopupShellAction>
		);
	}

	if (view === 'ADMINS') {
		return (
			<PopupShellAction
				title="Admins"
				onBack={handleBackToPermissions}
			>
				<StorageAdmins storageAddress={storageAddress} />
			</PopupShellAction>
		);
	}

	if (view === 'WITHDRAW') {
		return <StorageWithdraw storageAddress={storageAddress} onBack={handleBackToMain} />;
	}

	if (view === 'ACTIVITY') {
		return <StorageRecentActivity storageAddress={storageAddress} onBack={handleBackToMain} />;
	}

	return (
		<PopupShellAction
			title="Storage Details"
			titleIcon={<HardDrive size={16} />}
			onBack={onBack}
			className="storage-detail-page"
		>
			<div className="manage-storage-content">
				{!hasAccessToManage && (
					<div className="developer-error" role="alert">
						<AlertTriangle size={24} />
						<p>Unlock your wallet to manage this storage account.</p>
					</div>
				)}

				<div className="manage-storage-scroll-container">
					{/* Storage Header - Token Overview Style */}
					<div
						style={{
							display: 'flex',
							flexDirection: 'column',
							alignItems: 'center',
							padding: '20px 0 24px',
							gap: '12px'
						}}
					>
						{/* Avatar */}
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

							{loading ? '...' : (storageInfo?.name?.[0]?.toUpperCase() ?? 'S')}
						</div>

						{/* Name and Subtitle */}
						<div className="text-center">
							<h1 className="text-2xl font-bold mb-1 text-text">
								{loading ? 'Loading...' : (storageInfo?.name || 'Storage Account')}
							</h1>
							<div
								className="inline-flex items-center gap-[6px] text-muted bg-surface text-[14px] font-medium rounded-[20px] px-[10px] py-[4px]"
							>
								<span>{shortenAddress(storageAddress)}</span>
								<span>•</span>
								<span>Storage Overview</span>
							</div>
						</div>

						{/* Edit Metadata Button */}
						<Button
							variant="surface"
							size="compact"
							className="gap-2"
							onClick={() => setView('METADATA')}
						>
							<Settings size={14} />
							Edit Metadata
						</Button>
					</div>

					{/* Configuration Section */}
					<div className="token-card-list" style={{ gap: '8px' }}>
						<h3 className="text-xs font-semibold uppercase tracking-wider text-muted mb-1 pl-1">
							Configuration
						</h3>

						{/* Access Control */}
						<DetailCard
							icon={storageInfo?.isPublic ? <Globe size={16} /> : <Lock size={16} />}
							title="Access Control"
							value={storageInfo?.isPublic ? 'Public' : 'Private'}
							onClick={() => setView('PERMISSIONS')}
						/>
					</div>

					{/* Lists Section */}
					<div className="token-card-list" style={{ marginTop: '20px', gap: '8px' }}>
						<h3 className="text-xs font-semibold uppercase tracking-wider text-muted mb-1 pl-1">
							Manage Lists
						</h3>

						{/* Blocked Accounts (Visible only if Public) */}
						{storageInfo?.isPublic && (
							<DetailCard
								icon={<UserX size={16} />}
								title="Blocked Accounts"
								description="Manage users restricted from this storage"
								onClick={() => setView('BLOCKED_ACCOUNTS')}
							/>
						)}

						{/* Approved Accounts (Visible only if Private) */}
						{!storageInfo?.isPublic && (
							<DetailCard
								icon={<Check size={16} />}
								title="Approved Accounts"
								description="Manage users allowed to access this storage"
								onClick={() => setView('APPROVED_ACCOUNTS')}
							/>
						)}

						{/* Admins (Always Visible) */}
						<DetailCard
							icon={<Shield size={16} />}
							title="Admins"
							description="Manage users with administrative privileges"
							onClick={() => setView('ADMINS')}
						/>
					</div>

					{/* Actions Section */}
					<div className="token-card-list" style={{ marginTop: '8px', gap: '8px' }}>
						<h3 className="text-xs font-semibold uppercase tracking-wider text-muted mb-1 pl-1">
							Actions
						</h3>

						{/* Withdraw */}
						<DetailCard
							icon={<Send size={16} />}
							title="Withdraw Assets"
							description="Transfer tokens"
							onClick={() => setView('WITHDRAW')}
						/>

						{/* Activity */}
						<DetailCard
							icon={<Clock size={16} />}
							title="Recent Activity"
							description="View history"
							onClick={() => setView('ACTIVITY')}
						/>
					</div>

					{/* Quick Actions */}
					<div
						style={{
							display: 'flex',
							gap: '8px',
							marginTop: '16px',
							padding: '0 4px'
						}}
					>
						<Button
							type="button"
							variant="ghost"
							size="compact"
							className="flex-1 gap-2"
							onClick={() => {
								if (navigator?.clipboard?.writeText) {
									void navigator.clipboard.writeText(storageAddress);
									setAddressCopied(true);
									setTimeout(() => setAddressCopied(false), 2000);
								}
							}}
						>
							{addressCopied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
							{addressCopied ? 'Copied' : 'Copy Address'}
						</Button>
						<Button
							type="button"
							variant="ghost"
							size="compact"
							className="flex-1 gap-2"
							onClick={() => {
								if (typeof window !== 'undefined') {
									window.open(`${explorerBase}${storageAddress}`, '_blank', 'noopener,noreferrer');
								}
							}}
						>
							<ExternalLink size={14} />
							View on Explorer
						</Button>
					</div>
				</div>
			</div>
		</PopupShellAction>
	);
};

export default StorageDetail;
