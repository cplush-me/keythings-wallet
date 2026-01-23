import React, { useCallback, useState, useMemo, useEffect } from 'react';
import { Loader2, UserRoundPlus, ChevronDown, ArrowLeft, Plus } from 'lucide-react';
import { Button, Checkbox, Input, Label } from '@keythings/extension-ui';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';
import ActionButton from './components/ActionButton';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import { validateKeetaAddress } from '~/lib/input-validation';
import { getContacts, getContactNetworkIconUrl, type ContactRecord } from '~/features/contacts/model';
import { applyBuilderPlan, buildUpdatePermissionsBundle } from '@keetanetwork/wallet-core';
import {
	detectAndReportFormTampering,
	sanitizeAndReportInput,
	sanitizeUserInput
} from '~/lib/ui-security';
import { PopupShellAction } from './components/PopupShellAction';
import { showToast } from '~/lib/ui-store';

const shortAddress = (value: string): string =>
	value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

type AddStorageAdminProps = {
	onClose: () => void;
	userClient?: KeetaNet.UserClient;
	storageAddress: string;
	storageAccount?: InstanceType<typeof KeetaNet.lib.Account>;
	onAdminAdded?: () => void;
	onNavigateToAddContact?: () => void;
};

type Permission = {
	id: string;
	label: string;
	description: string;
	checked: boolean;
};

const AddStorageAdmin: React.FC<AddStorageAdminProps> = ({
	onClose,
	userClient,
	storageAddress,
	storageAccount: propStorageAccount,
	onAdminAdded,
	onNavigateToAddContact
}) => {
	const [address, setAddress] = useState('');
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [contacts, setContacts] = useState<ContactRecord[]>([]);
	const [isContactMenuOpen, setContactMenuOpen] = useState(false);
	const [isLoadingContacts, setIsLoadingContacts] = useState(false);

	const [permissions, setPermissions] = useState<Permission[]>([
		{
			id: 'ADMIN',
			label: '',
			description: 'All Permission',
			checked: false
		},
		{
			id: 'UPDATE_INFO',
			label: '',
			description: 'Can update storage metadata and information',
			checked: false
		},
		{
			id: 'STORAGE_DEPOSIT',
			label: '',
			description: 'Can deposit items into storage',
			checked: false
		},
		{
			id: 'STORAGE_CAN_HOLD',
			label: '',
			description: 'Can be a designated holder for storage items',
			checked: false
		},
		{
			id: 'ADD_ACCESS',
			label: '',
			description: 'Can add accounts to access control list',
			checked: false
		},
		{
			id: 'REMOVE_ACCESS',
			label: '',
			description: 'Can remove accounts from access control list',
			checked: false
		}
	]);

	// Derive storage account if not provided
	const storageAccount = useMemo(() => {
		if (propStorageAccount) return propStorageAccount;
		if (!storageAddress) return undefined;
		try {
			return KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
		} catch (error) {
			secureLogger.warn('Invalid storage address', error);
			return undefined;
		}
	}, [propStorageAccount, storageAddress]);

	// Load contacts
	const accountAddress = userClient?.account?.publicKeyString?.toString() ?? '';
	useEffect(() => {
		const loadContacts = async () => {
			if (!accountAddress) {
				setContacts([]);
				return;
			}
			setIsLoadingContacts(true);
			try {
				const list = await getContacts(accountAddress);
				setContacts(list);
			} catch (error) {
				secureLogger.warn('Unable to load contacts', error);
				setContacts([]);
			} finally {
				setIsLoadingContacts(false);
			}
		};

		loadContacts();
	}, [accountAddress]);

	const toggleContactMenu = useCallback(() => {
		setContactMenuOpen(prev => !prev);
	}, []);

	const handleContactSelect = useCallback((contact: ContactRecord) => {
		const sanitizedAddress = sanitizeUserInput(contact.address, { mode: 'address' });
		setAddress(sanitizedAddress);
		setContactMenuOpen(false);
		setError(null);
	}, []);

	const handleNavigateToAddContact = useCallback(() => {
		setContactMenuOpen(false);
		if (onNavigateToAddContact) {
			onNavigateToAddContact();
		}
	}, [onNavigateToAddContact]);

	// Calculate operation fee
	const trimmedAddress = address.trim();
	const addressValidationError = (() => {
		if (!trimmedAddress) return 'Address is required.';
		try {
			validateKeetaAddress(trimmedAddress);
			return null;
		} catch (error) {
			return error instanceof Error ? error.message : 'Invalid address format';
		}
	})();
	const isAddressValid = !addressValidationError;
	const storageAccountAddress = storageAccount?.publicKeyString.get();

	// Get selected permissions for fee calculation
	// Map UI permission IDs to KeetaNet SDK permission flags
	const keetaPermissions = useMemo(() => {
		return permissions
			.filter(p => p.checked)
			.map(p => {
				switch (p.id) {
					case 'ADMIN': return 'ADMIN';
					case 'UPDATE_INFO': return 'UPDATE_INFO';
					case 'STORAGE_DEPOSIT': return 'STORAGE_DEPOSIT';
					case 'STORAGE_CAN_HOLD': return 'STORAGE_CAN_HOLD';
					case 'ADD_ACCESS': return 'PERMISSION_DELEGATE_ADD';
					case 'REMOVE_ACCESS': return 'PERMISSION_DELEGATE_REMOVE';
					default: return 'ADMIN';
				}
			});
	}, [permissions]);

	// Determine the adjust method based on permissions (same logic as actual operation)
	const adjustMethod = useMemo(() => {
		return keetaPermissions.includes('ADMIN')
			? KeetaNet.lib.Block.AdjustMethod.SET
			: KeetaNet.lib.Block.AdjustMethod.ADD;
	}, [keetaPermissions]);

	const canQuoteFee = Boolean(userClient && storageAccount && isAddressValid && keetaPermissions.length > 0);

	// Reuse the token operation fee quote hook, as the underlying operation (updatePermissions) is the same
	// We treat the storage account as the "token" for the purpose of this hook
	const { feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
		client: userClient,
		operation: 'updatePermissions',
		token: storageAccount as any,
		tokenAddress: storageAccountAddress,
		targetAccount: isAddressValid ? trimmedAddress : undefined,
		permissions: keetaPermissions,
		adjustMethod,
		enabled: canQuoteFee
	});

	const handlePermissionChange = useCallback((permissionId: string, checked: boolean) => {
		setPermissions(prev => prev.map(perm => {
			if (perm.id === permissionId) {
				return { ...perm, checked };
			}
			// If Admin is checked, check all other present permissions usually implied by admin or commonly added
			// For storage, ADMIN implies most things, but we'll check all boxes for UI clarity
			if (permissionId === 'ADMIN' && checked) {
				return { ...perm, checked: true };
			}
			// If Admin is unchecked, uncheck all other permissions
			if (permissionId === 'ADMIN' && !checked) {
				return { ...perm, checked: false };
			}
			return perm;
		}));
	}, []);


	const handleSave = useCallback(async () => {
		const sanitizedAddress = sanitizeUserInput(address, { mode: 'address' });
		const tampered = detectAndReportFormTampering({ address }, { address: sanitizedAddress }, 'add-storage-admin.address');

		if (tampered) {
			setAddress(sanitizedAddress);
		}

		if (!sanitizedAddress.trim()) {
			setError('Please enter a Keeta address');
			return;
		}

		if (!userClient || !storageAccount) {
			setError('Wallet not available');
			return;
		}

		const selectedPermissions = permissions.filter(p => p.checked);
		if (selectedPermissions.length === 0) {
			setError('Please select at least one permission');
			return;
		}

		setLoading(true);
		setError(null);

		try {
			// Validate the address format
			try {
				KeetaNet.lib.Account.fromPublicKeyString(sanitizedAddress.trim());
			} catch {
				setError('Invalid Keeta address format');
				return;
			}

			// Initialize builder
			const builder = userClient.initBuilder();

			const signerAccount = userClient.signer ?? undefined;

			// Check if we have ADMIN or need ADMIN (due to delegation flags)
			const needsAdmin = keetaPermissions.includes('ADMIN') || keetaPermissions.some(p =>
				p === 'PERMISSION_DELEGATE_ADD' || p === 'PERMISSION_DELEGATE_REMOVE'
			);

			let finalPermissions = [...keetaPermissions];

			if (needsAdmin) {
				// If we are granting ADMIN (explicitly or implicitly via delegation),
				// we must ONLY send ADMIN to avoid "Cannot mix base flags" error.
				finalPermissions = ['ADMIN'];
			}

			const bundle = buildUpdatePermissionsBundle({
				principalAddress: sanitizedAddress.trim(),
				permissions: finalPermissions,
				method: adjustMethod === KeetaNet.lib.Block.AdjustMethod.SET ? 'SET' : 'ADD',
				accountRef: 'account'
			});

			applyBuilderPlan(builder, bundle.plan, {
				account: storageAccount,
				signer: signerAccount
			});

			// Compute and publish the blocks
			await userClient.publishBuilder(builder);

			secureLogger.info('Added storage admin account', {
				address,
				permissions: selectedPermissions.map(p => p.id),
				keetaPermissions
			});
			showToast('Storage admin added successfully!', 'success');

			if (onAdminAdded) {
				onAdminAdded();
			} else {
				// Fallback if no callback provided
				onClose();
			}
		} catch (error) {
			secureLogger.error('Failed to add storage admin account', error);
			// Improve error display
			const errorMsg = error instanceof Error ? error.message : typeof error === 'object' ? JSON.stringify(error) : String(error);
			showToast(`Failed to add admin: ${errorMsg}`, 'error');
			setError(`Failed to add admin: ${errorMsg}`);
		} finally {
			setLoading(false);
		}
	}, [address, permissions, userClient, storageAccount, onAdminAdded, onClose, adjustMethod, keetaPermissions]);

	const handleFormSubmit = useCallback((e: React.FormEvent) => {
		e.preventDefault();
		handleSave();
	}, [handleSave]);

	const footerContent = (
		<>
			<div className="operation-fee-row">
				<span className="operation-fee-label">Operation Fee:</span>
				<span className="operation-fee-value">
					{!isFeeEnabled
						? '-'
						: feeLoading
							? <span className="btn-spinner" role="status" aria-label="Calculating fee" />
							: feeError
								? 'Error'
								: (feeKta ?? '—')}
				</span>
			</div>
			<ActionButton
				type="submit"
				form="addAdminForm"
				label={loading ? 'Saving...' : 'Save'}
				icon={loading ? <Loader2 size={16} className="animate-spin" /> : undefined}
				variant="primary"
				fullWidth
				disabled={loading || !address.trim() || permissions.every(p => !p.checked)}
				onClick={handleSave}
			/>
		</>
	);

	return (
		<PopupShellAction
			title="Add Storage Permissions"
			onBack={onClose}
			footer={footerContent}
			className="developer-container"
		>
			<div className="contacts-content developer-content developer-content--token-form developer-content--add-admin developer-content--add-storage-admin token-form-page">
				<div className="token-form-layout">
					<div className="unified-page-header token-form-header">
						<h1>Add Storage Permissions</h1>
						<p>Grant administrative permissions to a Keeta address</p>
					</div>

					<div className="token-form-body">
						<form className="token-form" id="addAdminForm" onSubmit={handleFormSubmit}>
							<div className="token-form-fields">
								<div className="token-field-section">
									<div className="send-section-header">
										<span className="token-field-label">Give permission to</span>
										<Button
											type="button"
											className="send-contacts-button"
											onClick={toggleContactMenu}
											disabled={loading}
											variant="surface"
										>
											<UserRoundPlus size={16} />
											<span>Contacts</span>
											<ChevronDown size={14} />
										</Button>
									</div>
									<div className={`send-input-wrapper ${error && !address.trim() ? 'input-error' : ''}`}>
										<Input
											type="text"
											value={address}
											onChange={(event) => {
												const sanitized = sanitizeAndReportInput(event.target.value, 'add-storage-admin.address', {
													mode: 'address'
												});
												if (sanitized !== event.target.value) {
													event.target.value = sanitized;
												}
												setAddress(sanitized);
												setError(null);
											}}
											className={`send-input ${error && !address.trim() ? 'input-error-text' : ''}`}
											placeholder="Enter Keeta address"
											disabled={loading}
											autoComplete="off"
										/>
									</div>
								</div>

								<div className="token-field-section">
									<div className="permissions-list">
										{permissions.map((permission) => (
											<div key={permission.id} className="permission-item">
												<label
													htmlFor={`perm-${permission.id}`}
													className="flex items-start gap-4 cursor-pointer w-full"
												>
													<div className="pt-0.5">
														<Checkbox
															id={`perm-${permission.id}`}
															checked={permission.checked}
															onCheckedChange={(value) => handlePermissionChange(permission.id, value === true)}
															disabled={loading}
														/>
													</div>
													<div className="flex flex-col gap-1">
														<span className="text-sm font-semibold leading-none text-foreground">
															{permission.description}
														</span>
													</div>
												</label>
											</div>
										))}
									</div>
								</div>

								{error && (
									<div className="field-error">
										{error}
									</div>
								)}
							</div>
						</form>
					</div>

					{/* Contact Menu */}
					{isContactMenuOpen && (
						<div className="send-contacts-menu-backdrop" onClick={toggleContactMenu}>
							<div className="send-contacts-menu" role="dialog" onClick={(e) => e.stopPropagation()}>
								<div className="send-contacts-menu-header">
									<h3 className="send-contacts-menu-title">Select Contact</h3>
									<Button
										type="button"
										className="send-contacts-menu-close"
										onClick={toggleContactMenu}
										aria-label="Close contact menu"
										variant="ghost"
									>
										<ArrowLeft size={16} />
									</Button>
								</div>
								<div className="send-contacts-menu-content">
									{isLoadingContacts ? (
										<div className="send-contacts-loading">Loading contacts...</div>
									) : (
										<ul className="send-contacts-menu-list">
											{/* Add Contact Row */}
											<li>
												<Button
													type="button"
													className="send-contacts-menu-item send-contacts-menu-item--add"
													onClick={handleNavigateToAddContact}
													variant="surface"
												>
													<div className="send-contacts-menu-avatar">
														<Plus size={16} />
													</div>
													<div className="send-contacts-menu-info">
														<span className="send-contacts-menu-name">Add a new contact</span>
													</div>
												</Button>
											</li>
											{/* Existing Contacts */}
											{contacts.map((contact) => (
												<li key={contact.address}>
													<Button
														type="button"
														className="send-contacts-menu-item"
														onClick={() => handleContactSelect(contact)}
														variant="surface"
													>
														<div className="send-contacts-menu-avatar" aria-hidden="true">
															<UserRoundPlus size={16} />
															<div className="send-contacts-menu-avatar-indicator">
																<img
																	src={getContactNetworkIconUrl(contact.network)}
																	alt=""
																	className="send-contacts-menu-avatar-indicator-image"
																/>
															</div>
														</div>
														<div className="send-contacts-menu-info">
															<span className="send-contacts-menu-name">{contact.name}</span>
															<span className="send-contacts-menu-address">{shortAddress(contact.address)}</span>
														</div>
													</Button>
												</li>
											))}
										</ul>
									)}
								</div>
							</div>
						</div>
					)}
				</div>
			</div>
		</PopupShellAction>
	);
};

export default AddStorageAdmin;
