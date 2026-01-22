import React from 'react';
import { CheckCircle2, HardDrive, Loader2 } from 'lucide-react';
import { Schema, Either, ParseResult } from 'effect';
import { Button, Checkbox, Input } from '@keythings/extension-ui';
import { useUserClient } from '~/lib/use-user-client';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { sanitizeAndReportInput } from '~/lib/ui-security';
import { createStorageAccount, estimateCreateStorageFee } from '~/lib/storage-creation';
import { secureLogger } from '~/lib/secure-logger';
import { PopupPageHeader } from './components/PopupPageHeader';
import { formatTokenAmountWithCommas } from '~/lib/keeta-amount-utils';
import { useBaseTokenInfo } from '~/lib/token-service';
import { showToast } from '~/lib/ui-store';
import './styles/pages/create-storage.css';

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
				const storageAddress = await createStorageAccount({
					client,
					name,
					description: description ?? '',
					metadata: metadata ?? '',
					permissions: [...effectivePermissions]
				});

				secureLogger.info('Storage account created', { storageAddress });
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
				const estimated = await estimateCreateStorageFee({
					client,
					name: formState.name,
					description: formState.description,
					metadata: formState.metadata,
					permissions: selectedPermissions
				});
				if (isActive) {
					let nextFee: bigint | null = null;
					try {
						const trimmed = estimated.trim();
						nextFee = trimmed ? BigInt(trimmed) : 0n;
					} catch {
						nextFee = null;
					}
					setFee(nextFee);
				}
			} catch (e) {
				// ignore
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
			<Button
				type="submit"
				form="createStorageForm"
				className="w-full"
				disabled={isSubmitting || !formState.name.trim()}
				variant="primary"
			>
				{isSubmitting ? (
					<>
						<Loader2 size={16} className="animate-spin mr-2" />
						<span>Creating...</span>
					</>
				) : (
					<>
						<HardDrive size={16} className="mr-2" />
						<span>Create storage</span>
					</>
				)}
			</Button>
		</>
	), [isSubmitting, formState.name, feeLoading, formattedFee]);

	React.useEffect(() => {
		if (onFooterChange) {
			onFooterChange(footerContent);
		}
	}, [onFooterChange, footerContent]);

	// Footer rendered internally

	return (
		<>
			<PopupPageHeader
				title="Create Storage"
				subtitle="Provision a storage account using the KeetaNet SDK."
			/>
			<form className="page-form add-contact-form" id="createStorageForm" onSubmit={handleSubmit} noValidate>
				{errors.form ? (
					<div className="add-contact-form-error" role="alert">
						{errors.form}
					</div>
				) : null}

				<div className="add-contact-label">
					<label htmlFor="storage-name">Storage name</label>
					<Input
						id="storage-name"
						type="text"
						className="add-contact-input"
						value={formState.name}
						onChange={(event) => updateField('name', event.target.value)}
						placeholder="DEX Storage Account"
						disabled={isSubmitting}
					/>
					{errors.name ? (
						<span className="add-contact-field-error" role="alert">
							{errors.name}
						</span>
					) : null}
				</div>

				<div className="add-contact-label">
					<label htmlFor="storage-description">Description</label>
					<Input
						id="storage-description"
						type="text"
						className="add-contact-input"
						value={formState.description}
						onChange={(event) => updateField('description', event.target.value)}
						placeholder="Describe how this storage account will be used"
						disabled={isSubmitting}
					/>
					{errors.description ? (
						<span className="add-contact-field-error" role="alert">
							{errors.description}
						</span>
					) : null}
				</div>

				{/* <div className="add-contact-label">
							<label htmlFor="storage-metadata">Metadata (optional)</label>
							<Textarea
								id="storage-metadata"
								className="add-contact-textarea"
								value={formState.metadata}
								onChange={(event) => updateField('metadata', event.target.value)}
								placeholder="Add structured metadata for dApps"
								disabled={isSubmitting}
								rows={4}
							/>
							{errors.metadata ? (
								<span className="add-contact-field-error" role="alert">
									{errors.metadata}
								</span>
							) : null}
						</div> */}

				<div className="add-contact-label">
					<label>Default permissions</label>
					<div className="permissions-list">
						{PERMISSION_OPTIONS.map((permission) => (
							<div
								key={permission.id}
								className="permission-item"
								onClick={() => togglePermission(permission.id, !selectedPermissions.includes(permission.id))}
							>
								<Checkbox
									checked={selectedPermissions.includes(permission.id)}
									onCheckedChange={(value) => togglePermission(permission.id, value)}
									disabled={isSubmitting}
									onClick={(e) => e.stopPropagation()}
									label={
										<div className="permission-description">
											<div className="permission-title">{permission.label}</div>
											<div className="permission-subtitle">{permission.description}</div>
										</div>
									}
								/>
							</div>
						))}
					</div>
					{errors.permissions ? (
						<span className="add-contact-field-error" role="alert">
							{errors.permissions}
						</span>
					) : null}
				</div>

				{createdAddress ? (
					<div className="journey-wallet-summary" role="status" aria-live="polite" style={{ marginTop: 16 }}>
						<div className="journey-wallet-address">
							<CheckCircle2 size={16} className="mr-2" />
							<span>Storage created:</span>
						</div>
						<div className="journey-wallet-address">{createdAddress}</div>
						<div className="token-card-actions" style={{ marginTop: 8 }}>
							<Button
								type="button"
								variant="surface"

								onClick={() => {
									if (navigator?.clipboard?.writeText) {
										void navigator.clipboard.writeText(createdAddress).catch(() => {
											// clipboard failures are non-critical; no-op
										});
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
		</>
	);
};

export default CreateStorage;
