import React, { useCallback, useEffect, useState } from 'react';
import { HardDrive } from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { useUserClient } from '../lib/use-user-client';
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
import AddStorageAdmin from './AddStorageAdmin';
import { StorageDetailContent } from './StorageDetailContent';

type StorageDetailProps = {
	storageAddress: string;
	onBack?: () => void;
	onNavigateToAddContact?: () => void;
};

type StorageView = 'MAIN' | 'METADATA' | 'PERMISSIONS' | 'WITHDRAW' | 'ACTIVITY' | 'BLOCKED_ACCOUNTS' | 'APPROVED_ACCOUNTS' | 'ADMINS' | 'ADD_BLOCKED_ACCOUNT' | 'ADD_ADMIN';

/**
 * StorageDetail - Standalone wrapper component for storage detail views.
 * 
 * Uses StorageDetailContent for the main view to avoid code duplication.
 * Handles internal view navigation (METADATA, PERMISSIONS, etc.) with its own PopupShellAction wrappers.
 */
const StorageDetail: React.FC<StorageDetailProps> = ({ storageAddress, onBack, onNavigateToAddContact }) => {
	const { client } = useUserClient();
	const [view, setView] = useState<StorageView>('MAIN');
	const [reloadKey, setReloadKey] = useState(0);

	const handleBackToMain = useCallback(() => {
		setView('MAIN');
		setReloadKey(prev => prev + 1); // Trigger refresh when returning
	}, []);

	// Map internal navigation callback to setView
	const handleNavigate = useCallback((targetView: string, _data?: Record<string, unknown>) => {
		switch (targetView) {
			case 'storage-metadata':
				setView('METADATA');
				break;
			case 'storage-permissions':
				setView('PERMISSIONS');
				break;
			case 'storage-admins':
				setView('ADMINS');
				break;
			case 'storage-blocked-accounts':
				setView('BLOCKED_ACCOUNTS');
				break;
			case 'storage-approved-accounts':
				setView('APPROVED_ACCOUNTS');
				break;
			case 'storage-withdraw':
				setView('WITHDRAW');
				break;
			case 'storage-activity':
				setView('ACTIVITY');
				break;
			default:
				// Unknown view, stay on main
				break;
		}
	}, []);

	// Sub-view routing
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
				onBack={handleBackToMain}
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
				onBack={handleBackToMain}
			>
				<StorageApprovedAccounts storageAddress={storageAddress} />
			</PopupShellAction>
		);
	}

	if (view === 'ADMINS') {
		return (
			<PopupShellAction
				title="Admins"
				onBack={handleBackToMain}
			>
				<StorageAdmins
					storageAddress={storageAddress}
					onAddAdmin={() => setView('ADD_ADMIN')}
				/>
			</PopupShellAction>
		);
	}

	if (view === 'ADD_ADMIN') {
		return (
			<AddStorageAdmin
				onClose={() => setView('ADMINS')}
				userClient={client ?? undefined}
				storageAddress={storageAddress}
				storageAccount={KeetaNet.lib.Account.fromPublicKeyString(storageAddress)}
				onAdminAdded={() => {
					setReloadKey(prev => prev + 1);
					setView('ADMINS');
				}}
			/>
		);
	}

	if (view === 'WITHDRAW') {
		return <StorageWithdraw storageAddress={storageAddress} onBack={handleBackToMain} onNavigateToAddContact={onNavigateToAddContact} />;
	}

	if (view === 'ACTIVITY') {
		return <StorageRecentActivity storageAddress={storageAddress} onBack={handleBackToMain} />;
	}

	// Main view - reuse StorageDetailContent
	return (
		<PopupShellAction
			title="Storage Details"
			titleIcon={<HardDrive size={16} />}
			onBack={onBack}
		>
			<StorageDetailContent
				key={reloadKey}
				storageAddress={storageAddress}
				onNavigate={handleNavigate}
			/>
		</PopupShellAction>
	);
};

export default StorageDetail;
