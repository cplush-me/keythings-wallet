import React, { useCallback, useEffect, useState } from 'react';
import { HardDrive, Loader2 } from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import { z } from 'zod';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { Button, Input, Textarea } from '~/components/ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { ensureDefaultPermission, toOptionalBaseFlagNames } from '../lib/permissions-utils';
import { sanitizeAndReportInput } from '../lib/ui-security';
import './pages/storage.css';

type StorageUpdateMetadataProps = {
	storageAddress: string;
	onBack: () => void;
};

const InfoFormSchema = z.object({
	description: z
		.string()
		.trim()
		.max(280, 'Description must be 280 characters or less.')
		.optional(),
	metadata: z
		.string()
		.trim()
		.max(1024, 'Metadata must be 1024 characters or less.')
		.optional()
});

export const StorageUpdateMetadata: React.FC<StorageUpdateMetadataProps> = ({ storageAddress, onBack }) => {
	const { client, account } = useUserClient();

	const [loading, setLoading] = useState(false);
	const [infoName, setInfoName] = useState('');
	const [description, setDescription] = useState('');
	const [metadata, setMetadata] = useState('');

	const [infoErrors, setInfoErrors] = useState<{ description?: string; metadata?: string; form?: string }>({});
	const [savingInfo, setSavingInfo] = useState(false);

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
		} catch (e) {
			secureLogger.error('StorageUpdateMetadata: failed to load storage account state', e);
		} finally {
			setLoading(false);
		}
	}, [client, storageAddress]);

	useEffect(() => {
		void loadState();
	}, [loadState]);

	const handleDescriptionChange = useCallback((value: string) => {
		const sanitized = sanitizeAndReportInput(value, 'storage-detail.description', {
			maxLength: 280,
			preserveNewLines: false
		});
		setDescription(sanitized);
		setInfoErrors((prev) => {
			if (!prev.description) {
				return prev;
			}
			const next = { ...prev };
			delete next.description;
			return next;
		});
	}, []);

	const handleMetadataChange = useCallback((value: string) => {
		const sanitized = sanitizeAndReportInput(value, 'storage-detail.metadata', {
			maxLength: 1024,
			preserveNewLines: true
		});
		setMetadata(sanitized);
		setInfoErrors((prev) => {
			if (!prev.metadata) {
				return prev;
			}
			const next = { ...prev };
			delete next.metadata;
			return next;
		});
	}, []);

	const handleSaveInfo = useCallback(async () => {
		if (!client || !storageAddress) {
			setInfoErrors({ form: 'Unlock your wallet to update storage info.' });
			return;
		}

		const validation = InfoFormSchema.safeParse({ description, metadata });
		if (!validation.success) {
			const fieldErrors: { description?: string; metadata?: string; form?: string } = {};
			for (const issue of validation.error.issues) {
				const field = issue.path[0];
				if (field === 'description' || field === 'metadata') {
					fieldErrors[field] = issue.message;
				}
			}
			setInfoErrors(fieldErrors);
			return;
		}

		try {
			setSavingInfo(true);
			setInfoErrors({});

			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			const state = await client.state({ account: storageAccount }) as {
				info?: {
					name?: string;
					metadata?: string;
					defaultPermission?: { base?: { flags?: string[] }};
				};
			};

			const currentInfo = state.info ?? {};
			const flags: string[] | undefined = currentInfo.defaultPermission?.base?.flags;
			const defaultPerm = ensureDefaultPermission(
				Array.isArray(flags) ? toOptionalBaseFlagNames(flags) : undefined
			);

			const builder = client.initBuilder();
			builder.setInfo(
				{
					name: typeof currentInfo.name === 'string' ? currentInfo.name : infoName || '',
					description: validation.data.description ?? description ?? '',
					metadata: validation.data.metadata ?? metadata ?? '',
					defaultPermission: defaultPerm
				},
				{ account: storageAccount }
			);

			await builder.computeBlocks();
			await client.publishBuilder(builder);
			await loadState();
		} catch (e) {
			secureLogger.error('StorageUpdateMetadata: failed to save info', e);
			setInfoErrors({ form: 'Failed to update storage info. Please try again.' });
		} finally {
			setSavingInfo(false);
		}
	}, [client, storageAddress, description, metadata, infoName, loadState]);

	const hasAccessToManage = !!account && !!client;

	return(
		<PopupShellAction
			title="Update Metadata"
			titleIcon={<HardDrive size={16} />}
			onBack={onBack}
			className="storage-detail-page"
		>
			<div className="manage-storage-content">
				<PopupPageHeader
					title="Update Metadata"
					subtitle="Modify storage description and metadata."
				/>

				<div className="manage-storage-scroll-container">
					<div className="token-field-section">
						<div className={`token-input-wrapper ${infoErrors.description ? 'input-error' : ''}`}>
							<span className="token-field-label">Description</span>
							<Input
								value={description}
								onChange={(event) => handleDescriptionChange(event.target.value)}
								placeholder="Describe usage..."
								disabled={savingInfo || loading}
								className={infoErrors.description ? 'input-error-text' : ''}
								autoComplete="off"
							/>
						</div>
						{infoErrors.description && <p className="field-error">{infoErrors.description}</p>}

						<div className={`token-input-wrapper ${infoErrors.metadata ? 'input-error' : ''} storage-detail-metadata-wrapper`}>
							<span className="token-field-label">Metadata (optional)</span>
							<Textarea
								value={metadata}
								onChange={(event) => handleMetadataChange(event.target.value)}
								placeholder="Structured metadata..."
								disabled={savingInfo || loading}
								className={infoErrors.metadata ? 'input-error-text' : ''}
								rows={4}
							/>
						</div>
						{infoErrors.metadata && <p className="field-error">{infoErrors.metadata}</p>}
						{infoErrors.form && <p className="field-error" role="alert">{infoErrors.form}</p>}
					</div>

					<div className="action-footer">
						<Button
							type="button"
							variant="primary"
							className="w-full"
							onClick={handleSaveInfo}
							disabled={savingInfo || loading || !hasAccessToManage}
						>
							{savingInfo ? <Loader2 size={16} className="animate-spin mr-2" /> : null}
							Save Changes
						</Button>
					</div>
				</div>
			</div>
		</PopupShellAction>
	);
};
