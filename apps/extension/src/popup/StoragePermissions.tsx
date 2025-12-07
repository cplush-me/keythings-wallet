import React, { useCallback, useEffect, useState } from 'react';
import { Database, Loader2, Globe, Lock } from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import { Checkbox, Banner, Button } from '~/components/ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { toBaseFlagNames } from '../lib/permissions-utils';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import './pages/storage.css';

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
	const [isPublic, setIsPublic] = useState(false);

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
					defaultPermission?: { base?: { flags?: string[] }};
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
			setIsPublic(flags.includes('ACCESS'));

		} catch (e) {
			secureLogger.error('StoragePermissions: failed to load storage account state', e);
		} finally {
			setLoading(false);
		}
	}, [client, storageAddress]);

	useEffect(() => {
		void loadState();
	}, [loadState]);

	const handleTogglePublic = async (checked: boolean) => {
		const newIsPublic = checked;
		let newFlags = [...defaultFlags];

		if (newIsPublic) {
			if (!newFlags.includes('ACCESS')) {
				newFlags.push('ACCESS');
			}
		} else {
			newFlags = newFlags.filter(f => f !== 'ACCESS');
		}

		// Optimistic update
		setIsPublic(newIsPublic);
		setDefaultFlags(newFlags);
	};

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

			const normalised = toBaseFlagNames(defaultFlags);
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

			setSuccessMessage(`Storage is now ${isPublic ? 'Public' : 'Private'}.`);
			await loadState();
		} catch (e) {
			secureLogger.error('StoragePermissions: failed to save permissions', e);
			setFormError('Failed to update storage permissions.');
		} finally {
			setSavingPermissions(false);
		}
	};

	const hasAccessToManage = !!account && !!client;

	return(
		<PopupShellAction
			title="Permissions"
			titleIcon={<Database size={16} />}
			onBack={onBack}
			className="storage-detail-page"
		>
			<div className="manage-storage-content">
				<PopupPageHeader
					title="Access Control"
					subtitle="Manage who can access and control this storage account."
				/>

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

					{/* Access Mode Section */}
					<div className="token-field-section">
						<h3 className="section-title text-sm font-semibold mb-3">Visibility</h3>
						<div className="bg-surface rounded-md border border-border p-4">
							<div className="flex items-start justify-between">
								<div className="flex gap-3">
									<div className={`mt-1 p-2 rounded-full ${isPublic ? 'bg-primary/10 text-primary' : 'bg-muted/10 text-muted'}`}>
										{isPublic ? <Globe size={20} /> : <Lock size={20} />}
									</div>
									<div>
										<h4 className="font-medium text-sm">{isPublic ? 'Public Storage' : 'Private Storage'}</h4>
										<p className="text-xs text-muted-foreground mt-1 max-w-[240px]">
											{isPublic
												? 'Anyone can read data from this storage account. You can block specific users below.'
												: 'Only you and approved users can read data. You must approve users below.'}
										</p>
									</div>
								</div>
								<Checkbox
									checked={isPublic}
									onCheckedChange={handleTogglePublic}
									disabled={savingPermissions || loading}
								/>
							</div>

							<div className="mt-4 pt-4 border-t border-border">
								<Button
									type="button"
									variant="primary"
									size="compact"
									className="w-full"
									onClick={handleSaveResponse}
									disabled={savingPermissions || loading || !hasAccessToManage}
								>
									{savingPermissions ? <Loader2 size={14} className="animate-spin mr-2" /> : null}
									Update Visibility
								</Button>
							</div>
						</div>
					</div>
				</div>
			</div>
		</PopupShellAction>
	);
};
