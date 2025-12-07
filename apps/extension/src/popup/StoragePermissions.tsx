import React, { useCallback, useEffect, useState } from 'react';
import { Database, Loader2, Globe, Lock } from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import { Banner, Button } from '~/components/ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { toBaseFlagNames } from '../lib/permissions-utils';
import * as KeetaNet from '@keetanetwork/keetanet-client';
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
			const state = await client.state({ account: storageAccount }) as {
				info?: {
					name?: string;
					description?: string;
					metadata?: string;
					defaultPermission?: { base?: { flags?: string[] } };
				};
			};

			const info = state.info ?? {};
			setInfoName(typeof info.name === 'string' ? info.name : '');
			setDescription(typeof info.description === 'string' ? info.description : '');
			setMetadata(typeof info.metadata === 'string' ? info.metadata : '');

			const flags = Array.isArray(info.defaultPermission?.base?.flags)
				? (info.defaultPermission?.base?.flags as string[])
				: [];

			setDefaultFlags(flags);
			const mode = flags.includes('ACCESS') ? 'public' : 'private';
			setAccessMode(mode);
			setInitialAccessMode(mode);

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

		try {
			setSavingPermissions(true);
			setFormError(null);
			setSuccessMessage(null);

			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);

			// Update flags based on new access mode
			let newFlags = [...defaultFlags];
			if (accessMode === 'public') {
				if (!newFlags.includes('ACCESS')) {
					newFlags.push('ACCESS');
				}
			} else {
				newFlags = newFlags.filter(f => f !== 'ACCESS');
			}

			const normalised = toBaseFlagNames(newFlags);
			const defaultPermissions = new KeetaNet.lib.Permissions(normalised);

			const builder = client.initBuilder();
			builder.setInfo(
				{
					name: infoName,
					description: description,
					metadata: metadata,
					defaultPermission: defaultPermissions
				},
				{ account: storageAccount }
			);

			await builder.computeBlocks();
			const result = await client.publishBuilder(builder);

			setSuccessMessage(`Storage is now ${accessMode === 'public' ? 'Public' : 'Private'}.`);
			// Update initial state so we know if it changed again
			setInitialAccessMode(accessMode);
			setDefaultFlags(newFlags);

			// await loadState(); // No need to full reload if we trust the update, but good for consistency. 
		} catch (e) {
			secureLogger.error('StoragePermissions: failed to save permissions', e);
			setFormError('Failed to update storage permissions.');
		} finally {
			setSavingPermissions(false);
		}
	};

	const hasAccessToManage = !!account && !!client;
	const hasChanges = accessMode !== initialAccessMode;

	return (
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
