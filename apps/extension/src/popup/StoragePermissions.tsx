import React, { useCallback, useEffect, useState } from 'react';
import { Database, Loader2, Globe, Lock } from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import { Banner, Button } from '~/components/ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { setStorageAccess } from '../lib/storage-access-control';
import './pages/storage.css';
import './pages/storage-acl.css';

type StoragePermissionsProps = {
	storageAddress: string;
	onBack: () => void;
};

export const StoragePermissions: React.FC<StoragePermissionsProps> = ({
	storageAddress,
	onBack
}) => {
	const { client, account } = useUserClient();

	const [loading, setLoading] = useState(false);
	const [infoName, setInfoName] = useState('');
	const [description, setDescription] = useState('');
	const [metadata, setMetadata] = useState('');

	const [defaultFlags, setDefaultFlags] = useState<string[]>([]);
	const [accessMode, setAccessMode] = useState<'public' | 'private'>('private'); // Managed state
	const [initialAccessMode, setInitialAccessMode] = useState<'public' | 'private'>('private');

	const [formError, setFormError] = useState<string | null>(null);
	const [successMessage, setSuccessMessage] = useState<string | null>(null);
	const [savingPermissions, setSavingPermissions] = useState(false);

	const loadState = useCallback(async () => {
		if (!client || !storageAddress) {
			return;
		}

		try {
			setLoading(true);

			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			const state = await client.state({ account: storageAccount });

			const info = state.info ?? {};

			let displayName = typeof info.name === 'string' ? info.name : '';
			if (typeof info.metadata === 'string' && info.metadata) {
				try {
					const parsed = JSON.parse(info.metadata);
					if (parsed && typeof parsed.name === 'string' && parsed.name.trim()) {
						displayName = parsed.name;
					}
				} catch {
					// Invalid JSON, ignore
				}
			}

			setInfoName(displayName);
			setDescription(typeof info.description === 'string' ? info.description : '');
			setMetadata(typeof info.metadata === 'string' ? info.metadata : '');

			// Handle both encoded and decoded permission formats
			// 1. Decoded: { base: { flags: ['ACCESS', ...] }}
			// 2. Encoded: ["0x601", "0x0"]
			let flags: string[] = [];

			if (info.defaultPermission) {
				if (typeof info.defaultPermission === 'object' && 'base' in info.defaultPermission) {
					// Decoded format
					const base = (info.defaultPermission as { base?: { flags?: string[] }}).base;
					flags = Array.isArray(base?.flags) ? base.flags : [];
				} else if (Array.isArray(info.defaultPermission)) {
					// Encoded format - decode it
					const encoded = info.defaultPermission as string[];
					if (encoded.length >= 1 && typeof encoded[0] === 'string') {
						const hexVal = encoded[0].startsWith('0x') ? encoded[0] : `0x${encoded[0]}`;
						const bitmask = parseInt(hexVal, 16);

						// Decode common flags based on bit positions
						// Bit 0 = ACCESS, Bit 9 = STORAGE_CAN_HOLD, Bit 10 = STORAGE_DEPOSIT
						if ((bitmask & 0x1) !== 0) flags.push('ACCESS');
						if ((bitmask & 0x200) !== 0) flags.push('STORAGE_CAN_HOLD');
						if ((bitmask & 0x400) !== 0) flags.push('STORAGE_DEPOSIT');

						secureLogger.info('StoragePermissions: Decoded encoded permissions', {
							encoded,
							bitmask,
							decodedFlags: flags
						});
					}
				}
			}

			secureLogger.info('StoragePermissions: Loaded flags', { flags });

			setDefaultFlags(flags);
			const mode = flags.includes('ACCESS') ? 'public' : 'private';
			setAccessMode(mode);
			setInitialAccessMode(mode);

			secureLogger.info('StoragePermissions: Set access mode', { mode, hasAccess: flags.includes('ACCESS') });

		} catch (e) {
			secureLogger.error('StoragePermissions: failed to load storage account state', e);
		} finally {
			setLoading(false);
		}
	}, [client, storageAddress]);

	useEffect(() => {
		void loadState();
	}, [loadState]);

	const handleSaveResponse = async () => {
		if (!client || !storageAddress) {
			setFormError('Unlock your wallet to update permissions.');
			return;
		}

		setSavingPermissions(true);
		setFormError(null);
		setSuccessMessage(null);

		try {
			secureLogger.info('StoragePermissions: Saving access mode', {
				mode: accessMode,
				storageAddress
			});

			// Use the setStorageAccess utility - same pattern as Token wallet access
			const transactionHash = await setStorageAccess(client, storageAddress, accessMode);

			secureLogger.info('StoragePermissions: Access mode saved successfully', { transactionHash });

			setSuccessMessage(`Storage is now ${accessMode === 'public' ? 'Public' : 'Private'}.`);
			// Update initial state so we know if it changed again
			setInitialAccessMode(accessMode);

			// Update flags to reflect new state
			const newFlags = accessMode === 'public'
				? ['ACCESS', 'STORAGE_CAN_HOLD', 'STORAGE_DEPOSIT']
				: [];
			setDefaultFlags(newFlags);
		} catch (e) {
			secureLogger.error('StoragePermissions: failed to save permissions', e);
			const errorMessage = e instanceof Error ? e.message : 'Failed to update storage permissions.';
			setFormError(errorMessage);
		} finally {
			setSavingPermissions(false);
		}
	};

	const hasAccessToManage = !!account && !!client;
	const hasChanges = accessMode !== initialAccessMode;

	return(
		<PopupShellAction
			title="Permissions"
			titleIcon={<Database size={16} />}
			onBack={onBack}
			className="storage-detail-page"
		>
			<div className="manage-storage-content">
				{/* Header matching Token UI */}
				<div className="text-center mb-6">
					<h1 className="text-lg font-semibold mb-1">Public Access</h1>
					<p className="text-sm text-muted">Configure who can access and use this storage</p>
				</div>

				<div className="manage-storage-scroll-container">
					{successMessage && (
						<div className="mb-4">
							<Banner variant="success" title="Success" onClose={() => setSuccessMessage(null)}>
								{successMessage}
							</Banner>
						</div>
					)}

					{formError && (
						<div className="mb-4">
							<Banner variant="danger" title="Error" onClose={() => setFormError(null)}>
								{formError}
							</Banner>
						</div>
					)}

					{/* Access Mode Options - "Radio Card" Style */}
					<div className="wallet-access-container">
						{/* Private Mode Option */}
						<div
							className={`wallet-access-option ${accessMode === 'private' ? 'selected' : ''}`}
							onClick={() => !loading && hasAccessToManage && setAccessMode('private')}
							role="button"
							tabIndex={0}
							style={{ opacity: loading || !hasAccessToManage ? 0.6 : 1 }}
						>
							<div className="wallet-access-option-content">
								<div className="wallet-access-option-icon">
									<Lock size={20} />
								</div>
								<div className="wallet-access-option-text">
									<div className="wallet-access-option-title">Private Mode</div>
									<div className="wallet-access-option-description">All wallets blocked; approve exceptions</div>
								</div>
								<div className="wallet-access-option-radio">
									<div className={`radio-button ${accessMode === 'private' ? 'selected' : ''}`} />
								</div>
							</div>
						</div>

						{/* Public Mode Option */}
						<div
							className={`wallet-access-option ${accessMode === 'public' ? 'selected' : ''}`}
							onClick={() => !loading && hasAccessToManage && setAccessMode('public')}
							role="button"
							tabIndex={0}
							style={{ opacity: loading || !hasAccessToManage ? 0.6 : 1 }}
						>
							<div className="wallet-access-option-content">
								<div className="wallet-access-option-icon">
									<Globe size={20} />
								</div>
								<div className="wallet-access-option-text">
									<div className="wallet-access-option-title">Public Mode</div>
									<div className="wallet-access-option-description">Open to all wallets; block exceptions</div>
								</div>
								<div className="wallet-access-option-radio">
									<div className={`radio-button ${accessMode === 'public' ? 'selected' : ''}`} />
								</div>
							</div>
						</div>
					</div>
				</div>

				{/* Footer Actions */}
				<div className="pinned-actions" style={{ marginTop: 'auto', paddingTop: '16px' }}>
					<div className="operation-fee-row">
						<span>Operation Fee:</span>
						<span>-</span>
					</div>
					<Button
						type="button"
						variant="primary"
						size="default"
						className="w-full"
						onClick={handleSaveResponse}
						disabled={savingPermissions || loading || !hasAccessToManage || !hasChanges}
					>
						{savingPermissions ? <Loader2 size={14} className="animate-spin mr-2" /> : null}
						Save
					</Button>
				</div>
			</div>
		</PopupShellAction>
	);
};
