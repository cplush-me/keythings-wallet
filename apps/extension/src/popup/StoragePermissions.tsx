import React, { useCallback, useEffect, useState } from 'react';
import { Database, Loader2 } from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import { z } from 'zod';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { Button, Checkbox } from '~/components/ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { toBaseFlagNames } from '../lib/permissions-utils';
import './pages/storage.css';

type StoragePermissionsProps = {
	storageAddress: string;
	onBack: () => void;
};

const PermissionIdSchema = z.enum(['ACCESS', 'STORAGE_DEPOSIT', 'STORAGE_CAN_HOLD']);

type PermissionId = z.infer<typeof PermissionIdSchema>;

const PERMISSION_OPTIONS: { id: PermissionId; label: string; description: string }[] = [
	{
		id: 'ACCESS',
		label: 'Public access',
		description: 'Allow dApps to read storage information.'
	},
	{
		id: 'STORAGE_DEPOSIT',
		label: 'Enable deposits',
		description: 'Permit deposits into this storage account.'
	},
	{
		id: 'STORAGE_CAN_HOLD',
		label: 'Hold balances',
		description: 'Allow the storage account to hold asset balances.'
	}
];

export const StoragePermissions: React.FC<StoragePermissionsProps> = ({ storageAddress, onBack }) => {
	const { client, account } = useUserClient();

	const [loading, setLoading] = useState(false);
	const [infoName, setInfoName] = useState('');
	const [description, setDescription] = useState('');
	const [metadata, setMetadata] = useState('');

	const [defaultFlags, setDefaultFlags] = useState<string[]>([]);
	const [formError, setFormError] = useState<string | null>(null);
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
		} catch (e) {
			secureLogger.error('StoragePermissions: failed to load storage account state', e);
		} finally {
			setLoading(false);
		}
	}, [client, storageAddress]);

	useEffect(() => {
		void loadState();
	}, [loadState]);

	const handleTogglePermission = useCallback((permission: PermissionId, checked: boolean) => {
		setDefaultFlags((prev) => {
			if (checked) {
				if (prev.includes(permission)) {
					return prev;
				}
				return([...prev, permission]);
			}
			return prev.filter((flag) => flag !== permission);
		});
	}, []);

	const handleSavePermissions = useCallback(async () => {
		if (!client || !storageAddress) {
			setFormError('Unlock your wallet to update permissions.');
			return;
		}

		try {
			setSavingPermissions(true);
			setFormError(null);

			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			const state = await client.state({ account: storageAccount }) as {
				info?: {
					name?: string;
					description?: string;
					metadata?: string;
				};
			};

			const info = state.info ?? {};
			const normalised = toBaseFlagNames(defaultFlags);
			const defaultPermissions = new KeetaNet.lib.Permissions(normalised);

			const builder = client.initBuilder();
			builder.setInfo(
				{
					name: typeof info.name === 'string' ? info.name : infoName || '',
					description: typeof info.description === 'string' ? info.description : description ?? '',
					metadata: typeof info.metadata === 'string' ? info.metadata : metadata ?? '',
					defaultPermission: defaultPermissions
				},
				{ account: storageAccount }
			);

			await builder.computeBlocks();
			await client.publishBuilder(builder);
			await loadState();
		} catch (e) {
			secureLogger.error('StoragePermissions: failed to save permissions', e);
			setFormError('Failed to update storage permissions. Please try again.');
		} finally {
			setSavingPermissions(false);
		}
	}, [client, storageAddress, defaultFlags, description, infoName, metadata, loadState]);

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
					title="Permissions"
					subtitle="Configure access controls and capabilities."
				/>

				<div className="manage-storage-scroll-container">
					<div className="token-field-section">
						<div className="permissions-list storage-detail-permissions-grid">
							{PERMISSION_OPTIONS.map((permission) => (
								<div key={permission.id} className="permission-item storage-detail-permission-item">
									<Checkbox
										className="permission-checkbox"
										checked={defaultFlags.includes(permission.id)}
										onCheckedChange={(value) => handleTogglePermission(permission.id, value)}
										disabled={savingPermissions || loading}
										label={
											<div className="permission-description">
												<div className="permission-title storage-detail-permission-title">{permission.label}</div>
												<div className="permission-subtitle text-xs text-muted-foreground">{permission.description}</div>
											</div>
										}
									/>
								</div>
							))}
						</div>
						{formError && <p className="field-error mt-4" role="alert">{formError}</p>}
					</div>

					<div className="action-footer">
						<Button
							type="button"
							variant="primary"
							className="w-full"
							onClick={handleSavePermissions}
							disabled={savingPermissions || loading || !hasAccessToManage}
						>
							{savingPermissions ? <Loader2 size={16} className="animate-spin mr-2" /> : null}
							Save Permissions
						</Button>
					</div>
				</div>
			</div>
		</PopupShellAction>
	);
};
