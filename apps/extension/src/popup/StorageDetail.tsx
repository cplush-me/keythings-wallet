import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, Database, ExternalLink, HardDrive, Loader2, Send, Copy, Check, Info } from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import { z } from 'zod';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { useLiveQuery } from 'dexie-react-hooks';
import { BackButton, Button, Input, Textarea, Checkbox } from '~/components/ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { toBaseFlagNames, ensureDefaultPermission, toOptionalBaseFlagNames } from '../lib/permissions-utils';
import { sanitizeAndReportInput } from '../lib/ui-security';
import { db, type HistoryEntryDB } from '../lib/db';
import { numericToCanonicalOperationType } from '../lib/keeta-sdk-service';
import './pages/storage.css';

type StorageDetailProps = {
	storageAddress: string;
	onBack?: () => void;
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

const WithdrawFormSchema = z.object({
	tokenAddress: z.string().trim().min(1, 'Token address is required.'),
	recipient: z.string().trim().min(1, 'Recipient address is required.'),
	amount: z
		.string()
		.trim()
		.regex(/^\d+$/, 'Amount must be a positive whole number of base units.')
});

const HistoryRecordSchema = z
	.object({
		operationType: z.string().optional(),
		type: z.union([z.string(), z.number()]).optional(),
		method: z.unknown().optional(),
		timestamp: z.number().optional(),
		amount: z.union([z.string(), z.number(), z.bigint()]).optional(),
		token: z.unknown().optional(),
		tokenAddress: z.unknown().optional()
	})
	.strip();

type HistoryRecordData = z.infer<typeof HistoryRecordSchema>;

const HistoryEntryDbSchema: z.ZodType<HistoryEntryDB> = z
	.object({
		id: z.number().int().optional(),
		network: z.enum(['test', 'main']),
		accountAddress: z.string().min(1),
		tokenAddress: z.string().optional(),
		timestamp: z.number().int(),
		data: z.unknown(),
		fingerprint: z.string().min(1)
	})
	.strip();

const timeAgo = (ts: number): string => {
	const diff = Date.now() - ts;
	const sec = Math.floor(diff / 1000);
	if (sec < 60) return(`${sec}s`);
	const min = Math.floor(sec / 60);
	if (min < 60) return(`${min}m`);
	const hr = Math.floor(min / 60);
	if (hr < 24) return(`${hr}h`);
	const day = Math.floor(hr / 24);
	return(`${day}d`);
};

const resolveOperationType = (record: HistoryRecordData): string => {
	if (typeof record.operationType === 'string') {
		const trimmed = record.operationType.trim();
		if (!trimmed) {
			return('UNKNOWN');
		}
		if (/^\d+$/.test(trimmed)) {
			return numericToCanonicalOperationType(Number.parseInt(trimmed, 10));
		}
		return trimmed.toUpperCase();
	}

	if (typeof record.type === 'number') {
		return numericToCanonicalOperationType(record.type);
	}

	if (typeof record.type === 'string' && /^\d+$/.test(record.type)) {
		return numericToCanonicalOperationType(Number.parseInt(record.type, 10));
	}

	return('UNKNOWN');
};

const toAmountString = (candidate: unknown): string | null => {
	if (typeof candidate === 'bigint') {
		return candidate.toString();
	}
	if (typeof candidate === 'number' && Number.isFinite(candidate)) {
		return Math.trunc(candidate).toString();
	}
	if (typeof candidate === 'string') {
		const trimmed = candidate.trim();
		return trimmed.length > 0 ? trimmed : null;
	}
	return null;
};

const resolveSimpleTokenAddress = (record: HistoryRecordData): string | null => {
	const direct =
		(record as { tokenAddress?: unknown }).tokenAddress ??
		(record as { token?: unknown }).token;

	if (typeof direct === 'string') {
		const trimmed = direct.trim();
		return trimmed.length > 0 ? trimmed : null;
	}

	return null;
};

const shortenAddress = (value: string): string =>
	value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

const buildLabel = (canonicalType: string): string => {
	if (canonicalType === 'SEND') return('Sent');
	if (canonicalType === 'RECEIVE') return('Received');
	if (canonicalType === 'MODIFY_PERMISSIONS' || canonicalType === 'UPDATE_PERMISSIONS') {
		return('Modified Permissions');
	}
	if (canonicalType === 'SET_INFO') return('Updated Info');
	if (canonicalType === 'CREATE_IDENTIFIER') return('Created Identifier');
	return(canonicalType || 'UNKNOWN');
};

const StorageDetail: React.FC<StorageDetailProps> = ({ storageAddress, onBack }) => {
	const { client, account, network } = useUserClient();

	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const [infoName, setInfoName] = useState('');
	const [description, setDescription] = useState('');
	const [metadata, setMetadata] = useState('');
	const [defaultFlags, setDefaultFlags] = useState<string[]>([]);

	const [infoErrors, setInfoErrors] = useState<{ description?: string; metadata?: string; form?: string }>({});
	const [savingInfo, setSavingInfo] = useState(false);
	const [savingPermissions, setSavingPermissions] = useState(false);

	const [withdrawForm, setWithdrawForm] = useState<{ tokenAddress: string; recipient: string; amount: string }>(
		{ tokenAddress: '', recipient: '', amount: '' }
	);
	const [withdrawErrors, setWithdrawErrors] = useState<{ tokenAddress?: string; recipient?: string; amount?: string; form?: string }>({});
	const [withdrawing, setWithdrawing] = useState(false);

	const normalizedNetwork = network === 'test' || network === 'main' ? network : null;
	const walletAddress = account?.publicKeyString?.toString?.() ?? '';

	const explorerBase = useMemo(
		() => (network === 'main' ? 'https://explorer.keeta.com/account/' : 'https://explorer.test.keeta.com/account/'),
		[network]
	);

	const storageHistory = useLiveQuery(
		async () => {
			if (!normalizedNetwork || !walletAddress || !storageAddress) {
				return([] as HistoryEntryDB[]);
			}

			const history = await db.history
				.where('[network+accountAddress]')
				.equals([normalizedNetwork, walletAddress])
				.reverse()
				.sortBy('timestamp');

			const target = storageAddress.toLowerCase();

			const filtered = history.filter((entry) => {
				try {
					const serialized = JSON.stringify(entry.data);
					return serialized.toLowerCase().includes(target);
				} catch {
					return false;
				}
			});

			return filtered.slice(0, 10);
		},
		[normalizedNetwork, walletAddress, storageAddress]
	);

	const activityRows = useMemo(() => {
		if (!storageHistory || !storageHistory.length) {
			return([] as {
				id: string;
				timestamp: number;
				type: string;
				label: string;
				method?: string;
				amountText?: string;
				tokenAddress?: string;
			}[]);
		}

		const rows: {
			id: string;
			timestamp: number;
			type: string;
			label: string;
			method?: string;
			amountText?: string;
			tokenAddress?: string;
		}[] = [];

		for (const entry of storageHistory) {
			const parsedEntry = HistoryEntryDbSchema.safeParse(entry);
			if (!parsedEntry.success) {
				continue;
			}

			const recordResult = HistoryRecordSchema.safeParse(parsedEntry.data.data);
			if (!recordResult.success) {
				continue;
			}

			const record = recordResult.data;
			const type = resolveOperationType(record);
			const allowedTypes = [
				'SEND',
				'RECEIVE',
				'MODIFY_PERMISSIONS',
				'UPDATE_PERMISSIONS',
				'SET_INFO',
				'CREATE_IDENTIFIER'
			];
			if (!allowedTypes.includes(type)) {
				continue;
			}
			const method = typeof record.method === 'string' ? record.method : undefined;

			const label = buildLabel(type);
			const amountText = toAmountString(record.amount);
			const tokenAddress = resolveSimpleTokenAddress(record);

			rows.push({
				id: String(parsedEntry.data.id ?? parsedEntry.data.timestamp),
				timestamp: parsedEntry.data.timestamp,
				type,
				label,
				method,
				amountText: amountText ?? undefined,
				tokenAddress: tokenAddress ?? undefined
			});
		}

		return rows;
	}, [storageHistory]);

	const loadState = useCallback(async () => {
		if (!client || !storageAddress) {
			setError('Unlock your wallet to view storage details.');
			return;
		}

		try {
			setLoading(true);
			setError(null);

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
			secureLogger.error('StorageDetail: failed to load storage account state', e);
			setError('Failed to load storage account details.');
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
			secureLogger.error('StorageDetail: failed to save info', e);
			setInfoErrors({ form: 'Failed to update storage info. Please try again.' });
		} finally {
			setSavingInfo(false);
		}
	}, [client, storageAddress, description, metadata, infoName, loadState]);

	const handleSavePermissions = useCallback(async () => {
		if (!client || !storageAddress) {
			setInfoErrors({ form: 'Unlock your wallet to update permissions.' });
			return;
		}

		try {
			setSavingPermissions(true);
			setInfoErrors({});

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
			secureLogger.error('StorageDetail: failed to save permissions', e);
			setInfoErrors({ form: 'Failed to update storage permissions. Please try again.' });
		} finally {
			setSavingPermissions(false);
		}
	}, [client, storageAddress, defaultFlags, description, infoName, metadata, loadState]);

	const handleWithdrawFieldChange = useCallback(
		(field: keyof typeof withdrawForm, value: string) => {
			const maxLength = field === 'amount' ? 64 : 128;
			const sanitized = sanitizeAndReportInput(value, `storage-detail.withdraw.${field}`, {
				maxLength,
				preserveNewLines: false
			});
			setWithdrawForm((prev) => ({ ...prev, [field]: sanitized }));
			setWithdrawErrors((prev) => {
				if (!prev[field]) {
					return prev;
				}
				const next = { ...prev };
				delete (next as { [key: string]: unknown })[field];
				return next;
			});
		},
		[]
	);

	const handleWithdraw = useCallback(async () => {
		if (!client || !storageAddress) {
			setWithdrawErrors({ form: 'Unlock your wallet to withdraw from storage.' });
			return;
		}

		const validation = WithdrawFormSchema.safeParse(withdrawForm);
		if (!validation.success) {
			const fieldErrors: { tokenAddress?: string; recipient?: string; amount?: string; form?: string } = {};
			for (const issue of validation.error.issues) {
				const field = issue.path[0];
				if (field === 'tokenAddress' || field === 'recipient' || field === 'amount') {
					fieldErrors[field] = issue.message;
				}
			}
			setWithdrawErrors(fieldErrors);
			return;
		}

		try {
			setWithdrawing(true);
			setWithdrawErrors({});

			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			const recipientAccount = KeetaNet.lib.Account.fromPublicKeyString(validation.data.recipient);

			const builder = client.initBuilder();
			const signerAccount = client.signer ?? undefined;
			builder.updateAccounts({
				account: storageAccount,
				...(signerAccount ? { signer: signerAccount } : {})
			});

			const amountBigInt = BigInt(validation.data.amount);

			const tokenAccount = KeetaNet.lib.Account.fromPublicKeyString(
				validation.data.tokenAddress.trim()
			) as unknown as Parameters<typeof builder.send>[2];

			builder.send(recipientAccount, amountBigInt, tokenAccount);
			await client.publishBuilder(builder);

			await loadState();
		} catch (e) {
			secureLogger.error('StorageDetail: failed to withdraw from storage', e);
			setWithdrawErrors({ form: 'Failed to withdraw from storage. Please check the details and try again.' });
		} finally {
			setWithdrawing(false);
		}
	}, [client, storageAddress, withdrawForm, loadState]);

	const hasAccessToManage = !!account && !!client;
	const [addressCopied, setAddressCopied] = useState(false);

	return(
		<PopupShellAction
			title="Storage Details"
			titleIcon={<HardDrive size={16} />}
			onBack={onBack}
			className="storage-detail-page"
		>
			<div className="manage-storage-content">
				<PopupPageHeader
					title="Storage Account"
					subtitle="Inspect and manage this storage account."
				/>

				{!hasAccessToManage && (
					<div className="developer-error" role="alert">
						<AlertTriangle size={24} />
						<p>Unlock your wallet to manage this storage account.</p>
					</div>
				)}

				{error && (
					<div className="developer-error" role="alert">
						<p>{error}</p>
						<Button
							type="button"
							variant="surface"
							size="compact"
							onClick={() => void loadState()}
						>
							Retry
						</Button>
					</div>
				)}

				<div className="manage-storage-scroll-container" aria-busy={loading} aria-live="polite">
					{/* Compact Address Section */}
					<div className="storage-card storage-detail-card">
						<div className="storage-card-icon">
							<Database size={20} />
						</div>
						<div className="storage-card-content">
							<div className="storage-card-name">
								Storage Address
							</div>
							<div className="storage-card-address">
								{storageAddress}
							</div>
						</div>
						<div className="flex gap-1">
							<Button
								type="button"
								variant="ghost"
								size="compact"
								className="icon-button-compact"
								onClick={() => {
									if (navigator?.clipboard?.writeText) {
										void navigator.clipboard.writeText(storageAddress);
										setAddressCopied(true);
										setTimeout(() => setAddressCopied(false), 2000);
									}
								}}
								title="Copy address"
							>
								{addressCopied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
							</Button>
							<Button
								type="button"
								variant="ghost"
								size="compact"
								className="icon-button-compact"
								onClick={() => {
									if (typeof window !== 'undefined') {
										window.open(`${explorerBase}${storageAddress}`, '_blank', 'noopener,noreferrer');
									}
								}}
								title="View on Explorer"
							>
								<ExternalLink size={14} />
							</Button>
						</div>
					</div>

					<div className="storage-detail-sections">
						{/* Info Section */}
						<div className="token-field-section">
							<div className="unified-section-header">
								<h3>Information</h3>
							</div>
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
									rows={2}
								/>
							</div>
							{infoErrors.metadata && <p className="field-error">{infoErrors.metadata}</p>}
							{infoErrors.form && <p className="field-error" role="alert">{infoErrors.form}</p>}
						</div>

						{/* Permissions Section */}
						<div className="token-field-section">
							<div className="unified-section-header">
								<h3>Permissions</h3>
							</div>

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
												</div>
											}
										/>
									</div>
								))}
							</div>
						</div>

						{/* Withdraw Section */}
						<div className="token-field-section">
							<div className="unified-section-header">
								<h3>Withdraw</h3>
							</div>
							{withdrawErrors.form && <p className="field-error" role="alert">{withdrawErrors.form}</p>}

							<div className="storage-detail-withdraw-grid">
								<div className={`token-input-wrapper ${withdrawErrors.tokenAddress ? 'input-error' : ''}`}>
									<span className="token-field-label">Token</span>
									<Input
										value={withdrawForm.tokenAddress}
										onChange={(event) => handleWithdrawFieldChange('tokenAddress', event.target.value)}
										placeholder="Token address"
										disabled={withdrawing || loading}
										className={withdrawErrors.tokenAddress ? 'input-error-text' : ''}
										autoComplete="off"
									/>
								</div>

								<div className={`token-input-wrapper ${withdrawErrors.recipient ? 'input-error' : ''}`}>
									<span className="token-field-label">Recipient</span>
									<Input
										value={withdrawForm.recipient}
										onChange={(event) => handleWithdrawFieldChange('recipient', event.target.value)}
										placeholder="Recipient address"
										disabled={withdrawing || loading}
										className={withdrawErrors.recipient ? 'input-error-text' : ''}
										autoComplete="off"
									/>
								</div>

								<div className={`token-input-wrapper ${withdrawErrors.amount ? 'input-error' : ''}`}>
									<span className="token-field-label">Amount</span>
									<Input
										value={withdrawForm.amount}
										onChange={(event) => handleWithdrawFieldChange('amount', event.target.value)}
										placeholder="Amount (base units)"
										disabled={withdrawing || loading}
										className={withdrawErrors.amount ? 'input-error-text' : ''}
										autoComplete="off"
									/>
								</div>
							</div>
						</div>

						{/* Activity Section */}
						<div className="token-field-section">
							<div className="unified-section-header">
								<h3>Recent Activity</h3>
							</div>
							<div className="virtualized-card-list">
								<div className="activity-card-list" aria-live="polite">
									{!storageHistory ? (
										<div className="contacts-empty">
											<Loader2 size={16} className="animate-spin" />
											<span>Loading activity...</span>
										</div>
									) : activityRows.length === 0 ? (
										<div className="contacts-empty">
											<Info size={16} />
											<span>No recent activity.</span>
										</div>
									) : (
										activityRows.map((row) => (
											<div key={row.id} className="activity-card storage-detail-activity-card">
												<div className="activity-card-meta">
													<div className="activity-card-title storage-detail-activity-title">{row.label}</div>
													<div className="activity-card-subtitle storage-detail-activity-subtitle">
														{row.amountText && <span>{row.amountText}</span>}
														{row.amountText && row.tokenAddress && <span> · </span>}
														{row.tokenAddress && <span>{shortenAddress(row.tokenAddress)}</span>}
													</div>
												</div>
												<div className="activity-card-amount">
													<span className="activity-card-timestamp storage-detail-activity-timestamp">{timeAgo(row.timestamp)}</span>
												</div>
											</div>
										))
									)}
								</div>
							</div>
						</div>

						{/* Actions Section */}
						<div className="storage-detail-actions-inline">
							<Button
								type="button"
								variant="surface"
								size="compact"
								onClick={handleSaveInfo}
								disabled={savingInfo || loading || !hasAccessToManage}
								title="Update storage name, description and metadata"
							>
								{savingInfo ? <Loader2 size={16} className="animate-spin" /> : <HardDrive size={16} />}
								<span style={{ marginLeft: 6 }}>Save Info</span>
							</Button>
							<Button
								type="button"
								variant="surface"
								size="compact"
								onClick={handleSavePermissions}
								disabled={savingPermissions || loading || !hasAccessToManage}
								title="Update standard permissions"
							>
								{savingPermissions ? <Loader2 size={16} className="animate-spin" /> : <Database size={16} />}
								<span style={{ marginLeft: 6 }}>Permissions</span>
							</Button>
							<Button
								type="button"
								variant="primary"
								size="compact"
								onClick={handleWithdraw}
								disabled={withdrawing || loading || !hasAccessToManage}
								title="Withdraw tokens or assets"
							>
								{withdrawing ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
								<span style={{ marginLeft: 6 }}>Withdraw</span>
							</Button>
						</div>
					</div>
				</div>
			</div>
		</PopupShellAction>
	);
};

export default StorageDetail;
