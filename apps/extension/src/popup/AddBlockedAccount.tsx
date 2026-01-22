import React, { useCallback, useState } from 'react';
import { Loader2, Plus, UserX } from 'lucide-react';
import { Input, Textarea } from '@keythings/extension-ui';
import { PopupShellAction } from '~/popup/components/PopupShellAction';
import { PopupPageHeader } from '~/popup/components/PopupPageHeader';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { addBlockedAccount } from '~/lib/blocked-accounts';
import { saveBlockedAccountName } from '~/lib/blocked-account-names';
import { secureLogger } from '~/lib/secure-logger';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import ActionButton from '~/popup/components/ActionButton';
import type { TokenAddress } from '~/lib/keeta-account-types';
import {
	detectAndReportFormTampering,
	sanitizeAndReportInput,
	sanitizeUserInput
} from '~/lib/ui-security';
import { showToast } from '~/lib/ui-store';

type AddBlockedAccountProps = {
	onComplete: () => void;
	onBack?: () => void;
	initialAddress?: string | null;
	userClient?: KeetaNet.UserClient;
	tokenAccount?: TokenAddress;
};

type BlockedAccountFormState = {
	name: string;
	address: string;
};

type BlockedAccountFormErrors = Partial<Record<keyof BlockedAccountFormState | 'form', string>>;

const defaultFormState = (initialAddress?: string | null): BlockedAccountFormState => ({
	name: '',
	address: initialAddress?.trim() ?? ''
});

const validateAddress = (address: string): string | null => {
	if (!address.trim()) {
		return 'Address is required.';
	}
	try {
		KeetaNet.lib.Account.fromPublicKeyString(address.trim());
		return null;
	} catch {
		return 'Enter a valid Keeta public address.';
	}
};

const AddBlockedAccount: React.FC<AddBlockedAccountProps> = ({ onComplete, onBack, initialAddress, userClient, tokenAccount }) => {
	const [form, setForm] = useState<BlockedAccountFormState>(defaultFormState(initialAddress));
	const [errors, setErrors] = useState<BlockedAccountFormErrors>({});
	const [isSubmitting, setIsSubmitting] = useState(false);
	const trimmedAddress = form.address.trim();
	const addressValidationError = trimmedAddress ? validateAddress(trimmedAddress) : 'Address is required.';
	const isAddressValid = !addressValidationError;
	const tokenAccountAddress = tokenAccount?.publicKeyString.get();
	const canQuoteFee = Boolean(userClient && tokenAccount && isAddressValid);

	// Calculate operation fee
	const { feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
		client: userClient,
		operation: 'updatePermissions',
		token: tokenAccount,
		tokenAddress: tokenAccountAddress,
		targetAccount: isAddressValid ? trimmedAddress : undefined,
		permissions: ['ACCESS'],
		adjustMethod: KeetaNet.lib.Block.AdjustMethod.SUBTRACT,
		enabled: canQuoteFee
	});

	const handleInputChange = useCallback((field: keyof BlockedAccountFormState) => {
		return (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
			const sanitized = sanitizeAndReportInput(event.target.value, `add-blocked-account.${field}`, {
				mode: field === 'address' ? 'address' : 'default'
			});

			if (sanitized !== event.target.value) {
				event.target.value = sanitized;
			}

			setForm((prev) => ({ ...prev, [field]: sanitized }));

			if (errors[field]) {
				setErrors((prev) => ({ ...prev, [field]: undefined }));
			}
		};
	}, [errors]);

	const sanitizeForm = useCallback(
		(state: BlockedAccountFormState): BlockedAccountFormState => ({
			name: sanitizeUserInput(state.name),
			address: sanitizeUserInput(state.address, { mode: 'address' })
		}),
		[]
	);

	const validateForm = useCallback((state: BlockedAccountFormState): BlockedAccountFormErrors => {
		const newErrors: BlockedAccountFormErrors = {};

		if (!state.name.trim()) {
			newErrors.name = 'Name is required.';
		}

		const addressError = validateAddress(state.address);
		if (addressError) {
			newErrors.address = addressError;
		}

		return newErrors;
	}, []);

	const handleSubmit = useCallback(async (e: React.FormEvent) => {
		e.preventDefault();

		const sanitizedForm = sanitizeForm(form);
		const tampered = detectAndReportFormTampering(form, sanitizedForm, 'add-blocked-account.form');

		if (tampered) {
			setForm(sanitizedForm);
		}

		const validationErrors = validateForm(sanitizedForm);
		if (Object.keys(validationErrors).length > 0) {
			setErrors(validationErrors);
			return;
		}

		setIsSubmitting(true);
		setErrors({});
		try {
			secureLogger.info('Adding blocked account via developer UI');
			await addBlockedAccount({
				name: sanitizedForm.name.trim(),
				address: sanitizedForm.address.trim()
			}, userClient, tokenAccount);

			// Save the account name locally for display purposes
			await saveBlockedAccountName(sanitizedForm.address.trim(), sanitizedForm.name.trim());

			secureLogger.info('Blocked account added successfully', {
				address: sanitizedForm.address.trim(),
				name: sanitizedForm.name.trim()
			});
			showToast('Account blocked successfully!', 'success');
			onComplete();
		} catch (error) {
			secureLogger.error('Failed to add blocked account via developer UI', error);
			const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
			showToast(`Failed to block account: ${errorMessage}`, 'error');
			setErrors({ form: `Failed to add blocked account: ${errorMessage}` });
		} finally {
			setIsSubmitting(false);
		}
	}, [form, onComplete, sanitizeForm, userClient, tokenAccount, validateForm]);

	const formId = 'add-blocked-account-form';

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
								? 'Network Error'
								: (feeKta ?? '—')}
				</span>
			</div>
			<ActionButton
				type="submit"
				form={formId}
				label={isSubmitting ? 'Adding...' : 'Add Blocked Account'}
				icon={isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
				variant="primary"
				fullWidth
				disabled={
					isSubmitting ||
					!!errors.form ||
					!form.name.trim() ||
					!form.address.trim() ||
					!isAddressValid
				}
			/>
		</>
	);

	return (
		<PopupShellAction
			title="Add Blocked Account"
			titleIcon={<UserX size={16} />}
			onBack={onBack}
			footer={footerContent}
			className="developer-page"
		>
			<div className="contacts-content developer-content developer-content--add-blocked-account token-form-page">
				<div className="token-form-layout">
					<div style={{ margin: '24px 0' }}>
						<PopupPageHeader
							title="Add Blocked Account"
							subtitle="Block an account from accessing your wallet"
						/>
					</div>

					<div className="token-form-body">
						<section className="add-contact-section">
							<form id={formId} className="add-contact-form" onSubmit={handleSubmit} noValidate>
								{errors.form ? (
									<div className="add-contact-form-error" role="alert">
										{errors.form}
									</div>
								) : null}

								<div className="add-contact-label">
									<label htmlFor="blocked-account-name">Name</label>
									<Input
										id="blocked-account-name"
										type="text"
										className="add-contact-input"
										placeholder="Blocked Account Name"
										value={form.name}
										onChange={handleInputChange('name')}
										disabled={isSubmitting}
									/>
									{errors.name ? (
										<span className="add-contact-field-error" role="alert">
											{errors.name}
										</span>
									) : null}
								</div>

								<div className="add-contact-label">
									<label htmlFor="blocked-account-address">Keeta address</label>
									<Textarea
										id="blocked-account-address"
										className="add-contact-textarea"
										placeholder="Paste a Keeta public key"
										value={form.address}
										onChange={handleInputChange('address')}
										disabled={isSubmitting}
										rows={3}
									/>
									{errors.address ? (
										<span className="add-contact-field-error" role="alert">
											{errors.address}
										</span>
									) : null}
								</div>
							</form>
						</section>
					</div>
				</div>
			</div>
		</PopupShellAction>
	);
};

export default AddBlockedAccount;
