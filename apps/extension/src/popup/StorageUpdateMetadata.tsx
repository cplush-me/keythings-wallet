import React, { useCallback, useEffect, useState } from 'react';
import { HardDrive, Loader2, Save, FileText, Tag, Info } from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { Banner, Button, Input } from '~/components/ui';
import { z } from 'zod';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { ensureDefaultPermission, toOptionalBaseFlagNames } from '../lib/permissions-utils';
import { sanitizeAndReportInput } from '../lib/ui-security';
import { assertSignerAccount } from '../lib/keeta-account-types';
import './pages/storage.css';
import './pages/contacts.css';

type StorageUpdateMetadataProps = {
	storageAddress: string;
	onBack: () => void;
};

/**
 * Normalize a storage name to UPPER_SNAKE_CASE format required by SDK.
 * Converts camelCase, spaces, hyphens to underscores and uppercases.
 * Example: "My Storage Name" -> "MY_STORAGE_NAME"
 * Example: "updateStorageNameTest" -> "UPDATE_STORAGE_NAME_TEST"
 */
const normalizeStorageName = (input: string): string => {
	if (!input) return'';

	// First, handle camelCase by inserting underscore before uppercase letters
	let result = input.replace(/([a-z])([A-Z])/g, '$1_$2');

	// Replace spaces, hyphens, and multiple underscores with single underscore
	result = result.replace(/[\s\-]+/g, '_');

	// Convert to uppercase
	result = result.toUpperCase();

	// Remove any characters that aren't A-Z or underscore
	result = result.replace(/[^A-Z_]/g, '');

	// Remove leading/trailing underscores and collapse multiple underscores
	result = result.replace(/^_+|_+$/g, '').replace(/_+/g, '_');

	// Truncate to 50 chars (SDK limit)
	return result.slice(0, 50);
};

const InfoFormSchema = z.object({
	name: z
		.string()
		.trim()
		.max(50, 'Name must be 50 characters or less.')
		.optional(),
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

	const [loading, setLoading] = useState(true);
	const [name, setName] = useState('');
	const [description, setDescription] = useState('');
	const [metadata, setMetadata] = useState('');

	// Track initial values to detect changes
	const [initialName, setInitialName] = useState('');
	const [initialDescription, setInitialDescription] = useState('');
	const [initialMetadata, setInitialMetadata] = useState('');

	const [errors, setErrors] = useState<{ name?: string; description?: string; metadata?: string; form?: string }>({});
	const [savingInfo, setSavingInfo] = useState(false);
	const [successMessage, setSuccessMessage] = useState<string | null>(null);

	const loadState = useCallback(async () => {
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
					metadata?: string;
					defaultPermission?: unknown;
				};
			};

			const info = state.info ?? {};
			const loadedDescription = typeof info.description === 'string' ? info.description : '';
			const loadedMetadata = typeof info.metadata === 'string' ? info.metadata : '';

			// Priority: Load mixed-case name from metadata FIRST (Create Token workaround)
			// Fall back to normalized account name only if metadata doesn't have a name
			let loadedName = '';
			try {
				if (loadedMetadata) {
					const parsedMetadata = JSON.parse(loadedMetadata);
					if (parsedMetadata && typeof parsedMetadata.name === 'string' && parsedMetadata.name.trim()) {
						loadedName = parsedMetadata.name;
					}
				}
			} catch {
				// Invalid JSON metadata, will fall back to account name below
			}

			// Only use the normalized account name if we didn't find a mixed-case name in metadata
			if (!loadedName && typeof info.name === 'string') {
				loadedName = info.name;
			}

			setName(loadedName);
			setDescription(loadedDescription);
			setMetadata(loadedMetadata);

			setInitialName(loadedName);
			setInitialDescription(loadedDescription);
			setInitialMetadata(loadedMetadata);
		} catch (e) {
			secureLogger.error('StorageUpdateMetadata: failed to load storage account state', e);
		} finally {
			setLoading(false);
		}
	}, [client, storageAddress]);

	useEffect(() => {
		void loadState();
	}, [loadState]);

	const handleNameChange = useCallback((value: string) => {
		const sanitized = sanitizeAndReportInput(value, 'storage-detail.name', {
			maxLength: 64,
			preserveNewLines: false
		});
		setName(sanitized);
		setErrors((prev) => {
			if (!prev.name) return prev;
			const next = { ...prev };
			delete next.name;
			return next;
		});
		setSuccessMessage(null);
	}, []);

	const handleDescriptionChange = useCallback((value: string) => {
		const sanitized = sanitizeAndReportInput(value, 'storage-detail.description', {
			maxLength: 280,
			preserveNewLines: false
		});
		setDescription(sanitized);
		setErrors((prev) => {
			if (!prev.description) return prev;
			const next = { ...prev };
			delete next.description;
			return next;
		});
		setSuccessMessage(null);
	}, []);

	const handleMetadataChange = useCallback((value: string) => {
		const sanitized = sanitizeAndReportInput(value, 'storage-detail.metadata', {
			maxLength: 1024,
			preserveNewLines: true
		});
		setMetadata(sanitized);
		setErrors((prev) => {
			if (!prev.metadata) return prev;
			const next = { ...prev };
			delete next.metadata;
			return next;
		});
		setSuccessMessage(null);
	}, []);

	const handleSaveInfo = useCallback(async () => {
		if (!client || !storageAddress) {
			setErrors({ form: 'Unlock your wallet to update storage info.' });
			return;
		}

		const validation = InfoFormSchema.safeParse({ name, description, metadata });
		if (!validation.success) {
			const fieldErrors: { name?: string; description?: string; metadata?: string; form?: string } = {};
			for (const issue of validation.error.issues) {
				const field = issue.path[0];
				if (field === 'name' || field === 'description' || field === 'metadata') {
					fieldErrors[field] = issue.message;
				}
			}
			setErrors(fieldErrors);
			return;
		}

		try {
			setSavingInfo(true);
			setErrors({});
			setSuccessMessage(null);

			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			const state = await client.state({ account: storageAccount });

			const currentInfo = state.info ?? {};

			// Handle both encoded and decoded permission formats
			let flags: string[] | undefined;
			if (currentInfo.defaultPermission) {
				if (typeof currentInfo.defaultPermission === 'object' && 'base' in currentInfo.defaultPermission) {
					const base = (currentInfo.defaultPermission as { base?: { flags?: string[] }}).base;
					flags = Array.isArray(base?.flags) ? base.flags : undefined;
				} else if (Array.isArray(currentInfo.defaultPermission)) {
					// Encoded format - decode it
					const encoded = currentInfo.defaultPermission as string[];
					if (encoded.length >= 1 && typeof encoded[0] === 'string') {
						const hexVal = encoded[0].startsWith('0x') ? encoded[0] : `0x${encoded[0]}`;
						const bitmask = parseInt(hexVal, 16);
						flags = [];
						if ((bitmask & 0x1) !== 0) flags.push('ACCESS');
						if ((bitmask & 0x200) !== 0) flags.push('STORAGE_CAN_HOLD');
						if ((bitmask & 0x400) !== 0) flags.push('STORAGE_DEPOSIT');
					}
				}
			}

			const defaultPerm = ensureDefaultPermission(
				Array.isArray(flags) ? flags : undefined
			);

			// Normalize name to UPPER_SNAKE_CASE format required by SDK for actual account name
			const displayMixedName = validation.data.name ?? name ?? '';
			const normalizedName = normalizeStorageName(displayMixedName);

			// Handle Metadata: Inject mixed-case name into metadata JSON
			let finalMetadata = validation.data.metadata ?? metadata ?? '';

			// Strategy:
			// 1. If metadata is empty, create JSON with name: { name: "Mixed Name" }
			// 2. If metadata is valid JSON, update name property: { ..., name: "Mixed Name" }
			// 3. If metadata is raw string (invalid JSON), leave it alone (can't inject without changing format)

			if (!finalMetadata.trim()) {
				// Case 1: Empty metadata
				finalMetadata = JSON.stringify({ name: displayMixedName });
			} else {
				try {
					const parsed = JSON.parse(finalMetadata);
					if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
						// Case 2: Valid JSON object
						parsed.name = displayMixedName;
						finalMetadata = JSON.stringify(parsed);
					}
					// Case 3: JSON array or primitive - treat as raw string, do nothing
				} catch {
					// Case 3: Invalid JSON - treat as raw string, do nothing
					secureLogger.warn('StorageUpdateMetadata: Metadata is not JSON, saving mixed-case name only in description fallback');
				}
			}

			secureLogger.info('StorageUpdateMetadata: Saving info', {
				originalName: displayMixedName,
				normalizedName,
				description: validation.data.description ?? description,
				metadata: finalMetadata,
				flags
			});

			const builder = client.initBuilder();

			// CRITICAL: Update accounts context with signer for permission checks
			const signerAccount = assertSignerAccount(client.account);
			builder.updateAccounts({
				account: client.account,
				signer: signerAccount
			});

			builder.setInfo(
				{
					name: normalizedName,
					description: validation.data.description ?? description ?? '',
					metadata: finalMetadata,
					defaultPermission: defaultPerm
				},
				{ account: storageAccount }
			);

			await builder.computeBlocks();
			await client.publishBuilder(builder);

			// Update initial values to reflect saved state
			setInitialName(name);
			setInitialDescription(description);
			setInitialMetadata(metadata);

			setSuccessMessage('Storage details updated successfully!');
			secureLogger.info('StorageUpdateMetadata: Successfully saved storage info');
		} catch (e) {
			const errorMessage = e instanceof Error ? e.message : String(e);
			secureLogger.error('StorageUpdateMetadata: failed to save info', { error: errorMessage, stack: e instanceof Error ? e.stack : undefined });
			setErrors({ form: `Failed to update storage info: ${errorMessage}` });
		} finally {
			setSavingInfo(false);
		}
	}, [client, storageAddress, name, description, metadata]);

	const hasAccessToManage = !!account && !!client;
	const hasChanges = name !== initialName || description !== initialDescription || metadata !== initialMetadata;

	return(
		<PopupShellAction
			title="Edit Storage"
			titleIcon={<HardDrive size={16} />}
			onBack={onBack}
			className="storage-detail-page"
		>
			<div className="contacts-content developer-content developer-content--token-detail-edit">
				<div className="token-detail-edit-layout">
					{/* Header */}
					<div className="unified-page-header token-detail-edit-header">
						<h1>Storage Details</h1>
						<p>Update the name and description of your storage account</p>
					</div>

					{/* Form Body */}
					<div className="token-detail-edit-body">
						{loading ? (
							<div className="storage-loading-state">
								<Loader2 size={24} className="animate-spin text-muted" />
								<span className="text-muted">Loading storage details...</span>
							</div>
						) : (
							<form className="token-detail-form token-detail-edit-form" onSubmit={(e) => e.preventDefault()}>
								<div className="token-detail-form-fields">
									{/* Success Message */}
									{successMessage && (
										<Banner variant="success" className="mb-4">
											{successMessage}
										</Banner>
									)}

									{/* Form Error */}
									{errors.form && (
										<Banner variant="danger" className="mb-4">
											{errors.form}
										</Banner>
									)}

									{/* Name Field */}
									<div className="token-detail-form-group">
										<label className="token-detail-form-label" htmlFor="storageName">
											<Tag size={14} className="inline mr-1 opacity-70" />
											Storage Name
										</label>
										<Input
											id="storageName"
											type="text"
											placeholder="Enter a name for your storage"
											value={name}
											onChange={(e) => handleNameChange(e.target.value)}
											disabled={savingInfo}
											className={errors.name ? 'input-error-text' : ''}
											maxLength={64}
										/>
										{errors.name && <span className="field-error">{errors.name}</span>}
									</div>

									{/* Description Field */}
									<div className="token-detail-form-group">
										<label className="token-detail-form-label" htmlFor="storageDescription">
											<FileText size={14} className="inline mr-1 opacity-70" />
											Description
											<span className="token-detail-input-hint">Optional</span>
										</label>
										<Input
											id="storageDescription"
											type="text"
											placeholder="Describe the purpose of this storage"
											value={description}
											onChange={(e) => handleDescriptionChange(e.target.value)}
											disabled={savingInfo}
											className={errors.description ? 'input-error-text' : ''}
											maxLength={280}
										/>
										{errors.description && <span className="field-error">{errors.description}</span>}
									</div>

									{/* Metadata Field */}
									<div className="token-detail-form-group">
										<label className="token-detail-form-label" htmlFor="storageMetadata">
											<Info size={14} className="inline mr-1 opacity-70" />
											Metadata
											<span className="token-detail-input-hint">Optional, max 1024 chars</span>
										</label>
										<textarea
											id="storageMetadata"
											className={`token-detail-input token-detail-textarea ${errors.metadata ? 'input-error-text' : ''}`}
											placeholder="Additional structured metadata (JSON, etc.)"
											value={metadata}
											onChange={(e) => handleMetadataChange(e.target.value)}
											disabled={savingInfo}
											rows={3}
											maxLength={1024}
										/>
										{errors.metadata && <span className="field-error">{errors.metadata}</span>}
									</div>
								</div>
							</form>
						)}
					</div>

					{/* Footer Actions */}
					<div className="token-detail-edit-actions pinned-actions">
						<Button
							type="button"
							variant="primary"
							className="w-full gap-2"
							onClick={handleSaveInfo}
							disabled={savingInfo || loading || !hasAccessToManage || !hasChanges}
						>
							{savingInfo ? (
								<Loader2 size={16} className="animate-spin" />
							) : (
								<Save size={16} />
							)}
							{savingInfo ? 'Saving...' : 'Save Changes'}
						</Button>
					</div>
				</div>
			</div>
		</PopupShellAction>
	);
};
