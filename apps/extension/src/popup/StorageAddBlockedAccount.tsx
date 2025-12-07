import React, { useCallback, useState, useMemo } from 'react';
import { Loader2, Plus } from 'lucide-react';
import { Input, Textarea } from '~/components/ui';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { addBlockedAccount } from '~/lib/blocked-accounts';
import { saveBlockedAccountName } from '~/lib/blocked-account-names';
import { secureLogger } from '~/lib/secure-logger';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import ActionButton from '~/popup/components/ActionButton';
import { useUserClient } from '../lib/use-user-client';
import {
    detectAndReportFormTampering,
    sanitizeAndReportInput,
    sanitizeUserInput
} from '~/lib/ui-security';
import './pages/token.css'; // Import token styles to ensure 1:1 match

type StorageAddBlockedAccountProps = {
    onComplete: () => void;
    initialAddress?: string | null;
    storageAddress: string;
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

export const StorageAddBlockedAccount: React.FC<StorageAddBlockedAccountProps> = ({ onComplete, initialAddress, storageAddress }) => {
    const { client: userClient } = useUserClient();
    const [form, setForm] = useState<BlockedAccountFormState>(defaultFormState(initialAddress));
    const [errors, setErrors] = useState<BlockedAccountFormErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);

    const storageAccount = useMemo(() => {
        try {
            return KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
        } catch (e) {
            return undefined;
        }
    }, [storageAddress]);

    const trimmedAddress = form.address.trim();
    const addressValidationError = trimmedAddress ? validateAddress(trimmedAddress) : 'Address is required.';
    const isAddressValid = !addressValidationError;
    const canQuoteFee = Boolean(userClient && storageAccount && isAddressValid);

    // Calculate operation fee
    const { feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
        client: userClient ?? undefined,
        operation: 'updatePermissions',
        token: storageAccount as any, // Cast to generally compatible type
        tokenAddress: storageAddress,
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
            secureLogger.info('Adding blocked account via storage UI');
            await addBlockedAccount({
                name: sanitizedForm.name.trim(),
                address: sanitizedForm.address.trim()
            }, userClient ?? undefined, storageAccount);

            // Save the account name locally for display purposes
            await saveBlockedAccountName(sanitizedForm.address.trim(), sanitizedForm.name.trim());

            secureLogger.info('Blocked account added successfully', {
                address: sanitizedForm.address.trim(),
                name: sanitizedForm.name.trim()
            });
            onComplete();
        } catch (error) {
            secureLogger.error('Failed to add blocked account via storage UI', error);
            const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
            setErrors({ form: `Failed to add blocked account: ${errorMessage}` });
        } finally {
            setIsSubmitting(false);
        }
    }, [form, onComplete, sanitizeForm, userClient, storageAccount, validateForm]);

    const formId = 'add-blocked-account-form';

    return (
        <div className="developer-container">
            <div className="contacts-content developer-content developer-content--add-blocked-account token-form-page">
                <div className="token-form-layout">
                    <div className="unified-page-header token-form-header">
                        <h1>Add Blocked Account</h1>
                        <p>Block an account from accessing your storage</p>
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

                    <div className="pinned-actions token-form-actions">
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
                    </div>
                </div>
            </div>
        </div>
    );
};
