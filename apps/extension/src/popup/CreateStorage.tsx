import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, HardDrive, Loader2 } from 'lucide-react';
import { Schema, Either, ParseResult } from 'effect';
import { Button, Input } from '@keythings/extension-ui';
import { PremiumCheckbox } from './components/PremiumCheckbox';
import { useUserClient } from '~/lib/use-user-client';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { sanitizeAndReportInput } from '~/lib/ui-security';
import { createStorageAccount, estimateStorageCreationFee } from '~/features/storage/model/storage-creation';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateStorageAccountsQueries } from '~/lib/use-storage-accounts';
import { invalidateTokenBalancesQueries } from '~/lib/use-token-balance';
import { secureLogger } from '~/lib/secure-logger';
import { formatTokenAmountWithCommas } from '~/lib/keeta-amount-utils';
import { useBaseTokenInfo } from '~/lib/use-token-service';
import { showToast } from '~/lib/ui-store';
import ActionButton from './components/ActionButton';
import { PopupPageHeader } from './components/PopupPageHeader';
import './styles/pages/create-storage.css';
import './styles/pages/send-grouped-form.css';

const StoragePermissionSchema = Schema.Union(
	Schema.Literal('ACCESS'),
	Schema.Literal('STORAGE_DEPOSIT'),
	Schema.Literal('STORAGE_CAN_HOLD')
);

type StoragePermission = Schema.Schema.Type<typeof StoragePermissionSchema>;

const CreateStorageFormSchema = Schema.Struct({
	name: Schema.String.pipe(Schema.minLength(1, { message: () => 'Storage name is required.' }), Schema.maxLength(120, { message: () => 'Storage name is too long.' })),
	description: Schema.optional(Schema.String.pipe(Schema.maxLength(280, { message: () => 'Description must be 280 characters or less.' }))),
	metadata: Schema.optional(Schema.String.pipe(Schema.maxLength(1024, { message: () => 'Metadata must be 1024 characters or less.' }))),
	permissions: Schema.Array(StoragePermissionSchema).pipe(Schema.filter((arr) => arr.length > 0, { message: () => 'Select at least one permission.' }))
});

type CreateStorageFormState = {
	name: string;
	description: string;
	metadata: string;
};

type FormErrors = {
	name?: string;
	description?: string;
	metadata?: string;
	permissions?: string;
	form?: string;
};

const PERMISSION_OPTIONS: { id: StoragePermission; label: string; description: string }[] = [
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

type CreateStorageProps = {
	onBack?: () => void;
	onCreated?: (address: string) => void;
	onFooterChange?: (footer: React.ReactNode) => void;
};

const CreateStorage: React.FC<CreateStorageProps> = ({ onBack, onCreated, onFooterChange }) => {
	const { client, network } = useUserClient();
	const mountedRef = useMountedRef();
	const baseTokenInfo = useBaseTokenInfo();
	const queryClient = useQueryClient();

	const [formState, setFormState] = React.useState<CreateStorageFormState>({
		name: '',
		description: '',
		metadata: ''
	});
	const [selectedPermissions, setSelectedPermissions] = React.useState<StoragePermission[]>([
		'ACCESS',
		'STORAGE_DEPOSIT',
		'STORAGE_CAN_HOLD'
	]);
	const [errors, setErrors] = React.useState<FormErrors>({});
	const [isSubmitting, setIsSubmitting] = React.useState(false);
	const [createdAddress, setCreatedAddress] = React.useState<string | null>(null);
	const [fee, setFee] = React.useState<bigint | null>(null);
	const [feeLoading, setFeeLoading] = React.useState(false);

	const explorerBase = React.useMemo(
		() => (network === 'main' ? 'https://explorer.keeta.com/account/' : 'https://explorer.test.keeta.com/account/'),
		[network]
	);

	const updateField = React.useCallback(
		(field: keyof CreateStorageFormState, value: string) => {
			const maxLength = field === 'metadata' ? 1024 : field === 'name' ? 120 : 280;
			const sanitized = sanitizeAndReportInput(value, `create-storage.${field}`, {
				maxLength,
				preserveNewLines: field === 'metadata'
			});
			setFormState((prev) => ({ ...prev, [field]: sanitized }));
			setErrors((prev) => {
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

	const togglePermission = React.useCallback((permission: StoragePermission, checked: boolean) => {
		setSelectedPermissions((prev) => {
			if (checked) {
				if (prev.includes(permission)) {
					return prev;
				}
				return [...prev, permission];
			}
			return prev.filter((item) => item !== permission);
		});
		setErrors((prev) => {
			if (!prev.permissions) {
				return prev;
			}
			const next = { ...prev };
			delete next.permissions;
			return next;
		});
	}, []);

	const clearFieldError = React.useCallback((field: keyof FormErrors) => {
		setErrors((prev) => {
			const newErrors = { ...prev };
			delete newErrors[field];
			return newErrors;
		});
	}, []);

	const handleSubmit = React.useCallback(
		async (event: React.FormEvent<HTMLFormElement>) => {
			event.preventDefault();
			setCreatedAddress(null);
			setErrors({});

			const validationResult = Schema.validateEither(CreateStorageFormSchema)({
				name: formState.name,
				description: formState.description,
				metadata: formState.metadata,
				permissions: selectedPermissions
			});

			if (Either.isLeft(validationResult)) {
				const nextErrors: FormErrors = {};
				const issues = ParseResult.ArrayFormatter.formatIssueSync(validationResult.left.issue);
				for (const issue of issues) {
					const field = issue.path[0];
					if (field === 'name' || field === 'description' || field === 'metadata' || field === 'permissions') {
						nextErrors[field] = issue.message;
					}
				}
				setErrors(nextErrors);
				return;
			}

			if (!client) {
				setErrors({ form: 'Unlock your wallet to create storage accounts.' });
				return;
			}

			setIsSubmitting(true);

			try {
				const { name, description, metadata, permissions } = validationResult.right;
				const hasPublicAccess = permissions.includes('ACCESS');
				const effectivePermissions: readonly StoragePermission[] = hasPublicAccess ? permissions : [];
				const storageAddress = await createStorageAccount(client, {
					name,
					description: description ?? '',
					metadata: metadata ?? '',
					permissions: [...effectivePermissions]
				});

				secureLogger.info('Storage account created', { storageAddress });

				// Manage Storage caches its list for five minutes, so without this
				// the new account stays invisible there until the entry goes stale.
				await invalidateStorageAccountsQueries(queryClient);
				await invalidateTokenBalancesQueries(queryClient);

				showToast('Storage account created successfully!', 'success');

				if (mountedRef.current) {
					setCreatedAddress(storageAddress);
				}

				if (onCreated) {
					onCreated(storageAddress);
				}
			} catch (error) {
				const message =
					error instanceof Error && error.message
						? error.message
						: typeof error === 'string' && error.trim().length > 0
							? error
							: 'Failed to create storage account. Please try again.';
				secureLogger.error('Storage creation failed', { message });
				showToast(message, 'error');
				if (mountedRef.current) {
					setErrors({ form: message });
				}
			} finally {
				if (mountedRef.current) {
					setIsSubmitting(false);
				}
			}
		},
		[client, formState.description, formState.metadata, formState.name, mountedRef, onCreated, selectedPermissions]
	);

	React.useEffect(() => {
		let isActive = true;
		const fetchFee = async () => {
			if (!client) return;

			// Simple debounce by checking isActive after delay
			setFeeLoading(true);
			try {
				// Estimate based on current form
				const estimated = await estimateStorageCreationFee(client, {
					name: formState.name,
					description: formState.description,
					metadata: formState.metadata,
					permissions: selectedPermissions
				});
				if (isActive) {
					let nextFee: bigint | null = null;
					try {
						const trimmed = estimated.trim();
						// An empty estimate means "unknown", not "free". Coercing it
						// to 0n advertised a zero fee for an operation that does
						// charge one, so the failure at publish looked unprovoked.
						nextFee = trimmed ? BigInt(trimmed) : null;
					} catch {
						nextFee = null;
					}
					setFee(nextFee);
				}
			} catch (error) {
				secureLogger.warn('Failed to estimate storage creation fee', error);
				if (isActive) {
					setFee(null);
				}
			} finally {
				if (isActive) setFeeLoading(false);
			}
		};

		const timer = setTimeout(fetchFee, 500);
		return () => {
			isActive = false;
			clearTimeout(timer);
		};
	}, [client, formState.name, formState.description, formState.metadata, selectedPermissions]);

	const formattedFee = React.useMemo(() => {
		if (fee === null) return '—';
		if (!baseTokenInfo) return '—';

		const formatted = formatTokenAmountWithCommas(fee, baseTokenInfo.decimalPlaces);
		return `${formatted} ${baseTokenInfo.ticker}`.trim();
	}, [fee, baseTokenInfo]);

	// Build footer content
	const footerContent = React.useMemo(() => (
		<>
			<div className="operation-fee-row">
				<span className="operation-fee-label">Operation Fee:</span>
				<span className="operation-fee-value">
					{feeLoading ? (
						<span className="animate-pulse">Calculating...</span>
					) : (
						formattedFee
					)}
				</span>
			</div>
			<ActionButton
				type="submit"
				form="createStorageForm"
				label="Create storage"
				icon={<HardDrive size={18} />}
				variant="primary"
				fullWidth
				disabled={isSubmitting || !formState.name.trim()}
				loading={isSubmitting}
			/>
		</>
	), [isSubmitting, formState.name, feeLoading, formattedFee]);

	// Pass footer to parent if onFooterChange is provided
	React.useEffect(() => {
		if (onFooterChange) {
			onFooterChange(footerContent);
		}
	}, [onFooterChange, footerContent]);

	return (
		<div className="create-storage-page">
			<PopupPageHeader
				title="Create Storage Account"
				subtitle="Provision a storage account using the KeetaNet SDK"
			/>
			<form className="page-form developer-form" id="createStorageForm" onSubmit={handleSubmit} noValidate>
				{errors.form ? (
					<div className="send-form-error" role="alert">
						{errors.form}
					</div>
				) : null}

				<div className="send-form-grouped-card">
					{/* Name Field */}
					<div className="send-form-grouped-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
						<div className="send-form-label">Storage Name</div>
						<input
							type="text"
							id="storage-name"
							className="send-form-grouped-input"
							value={formState.name}
							onChange={(event) => {
								updateField('name', event.target.value);
								clearFieldError('name');
							}}
							placeholder="DEX Storage Account"
							disabled={isSubmitting}
							maxLength={120}
						/>
						{errors.name && <p className="field-error">{errors.name}</p>}
					</div>

					{/* Description Field */}
					<div className="send-form-grouped-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
						<div className="send-form-label">Description</div>
						<textarea
							id="storage-description"
							className="send-form-grouped-input"
							style={{ minHeight: 60, padding: '4px 0', width: '100%', resize: 'none' }}
							value={formState.description}
							onChange={(event) => {
								updateField('description', event.target.value);
								clearFieldError('description');
							}}
							placeholder="How will this storage account be used?"
							disabled={isSubmitting}
							maxLength={280}
						/>
						{errors.description && <p className="field-error">{errors.description}</p>}
					</div>
				</div>

				<div className="send-form-label" style={{ marginTop: 24, marginBottom: 8, paddingLeft: 4 }}>Default Permissions</div>
				<div className="send-form-grouped-card" style={{ gap: 0 }}>
					{PERMISSION_OPTIONS.map((permission) => (
						<div
							key={permission.id}
							className="send-form-grouped-row"
							style={{
								padding: '12px 16px'
							}}
						>
							<PremiumCheckbox
								checked={selectedPermissions.includes(permission.id)}
								onCheckedChange={(value) => togglePermission(permission.id, value)}
								disabled={isSubmitting}
								label={permission.label}
								description={permission.description}
							/>
						</div>
					))}
				</div>
				{errors.permissions && <p className="field-error" style={{ paddingLeft: 4, marginTop: 8 }}>{errors.permissions}</p>}

				{createdAddress ? (
					<div className="created-success" role="status" aria-live="polite">
						<div className="success-header">
							<CheckCircle2 size={16} className="success-icon" />
							<span className="success-label">Storage created:</span>
						</div>
						<div className="success-address">{createdAddress}</div>
						<div className="success-actions">
							<Button
								type="button"
								variant="surface"
								onClick={() => {
									if (navigator?.clipboard?.writeText) {
										void navigator.clipboard.writeText(createdAddress).catch(() => { });
									}
								}}
								disabled={isSubmitting}
							>
								Copy address
							</Button>
							<Button
								type="button"
								variant="surface"
								onClick={() => {
									if (typeof window !== 'undefined') {
										window.open(`${explorerBase}${createdAddress}`, '_blank', 'noopener,noreferrer');
									}
								}}
								disabled={!createdAddress}
							>
								View on Explorer
							</Button>
						</div>
					</div>
				) : null}
			</form>
		</div>
	);
};

export default CreateStorage;
