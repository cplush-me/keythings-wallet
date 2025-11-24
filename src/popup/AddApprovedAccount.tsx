import React, { useCallback, useState } from 'react';
import { Loader2, Plus } from 'lucide-react';
import { Input } from '~/components/ui';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import ActionButton from '~/popup/components/ActionButton';
import { saveApprovedAccountName } from '~/lib/approved-account-names';
import type { TokenAccount } from '~/lib/keeta-account-types';
import {
  detectAndReportFormTampering,
  sanitizeAndReportInput,
  sanitizeUserInput,
} from '~/lib/ui-security';

type AddApprovedAccountProps = {
  onComplete: () => void;
  initialAddress?: string | null;
  userClient?: KeetaNet.UserClient;
  tokenAccount?: TokenAccount;
};

type ApprovedAccountFormState = {
  name: string;
  address: string;
};

type ApprovedAccountFormErrors = Partial<Record<keyof ApprovedAccountFormState | 'form', string>>;

const defaultFormState = (initialAddress?: string | null): ApprovedAccountFormState => ({
  name: '',
  address: initialAddress?.trim() ?? '',
});

const validateAddress = (address: string): string | null => {
  if (!address.trim()) {
    return 'Address is required.';
  }
  try {
    KeetaNet.lib.Account.fromPublicKeyString(address.trim());
    return null;
  } catch {
    return 'Invalid Keeta address format.';
  }
};

const _validateName = (name: string): string | null => {
  if (!name.trim()) {
    return 'Name is required.';
  }
  if (name.trim().length < 2) {
    return 'Name must be at least 2 characters.';
  }
  if (name.trim().length > 50) {
    return 'Name must be less than 50 characters.';
  }
  return null;
};

const AddApprovedAccount: React.FC<AddApprovedAccountProps> = ({ onComplete, initialAddress, userClient, tokenAccount }) => {
  const [form, setForm] = useState<ApprovedAccountFormState>(defaultFormState(initialAddress));
  const [errors, setErrors] = useState<ApprovedAccountFormErrors>({});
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
    tokenAccount,
    tokenAddress: tokenAccountAddress,
    targetAccount: isAddressValid ? trimmedAddress : undefined,
    permissions: ['ACCESS'],
    adjustMethod: KeetaNet.lib.Block.AdjustMethod.ADD,
    enabled: canQuoteFee,
  });

  const handleInputChange = useCallback((field: keyof ApprovedAccountFormState) => {
    return (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const sanitized = sanitizeAndReportInput(event.target.value, `add-approved-account.${field}`, {
        mode: field === 'address' ? 'address' : 'default',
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
    (state: ApprovedAccountFormState): ApprovedAccountFormState => ({
      name: sanitizeUserInput(state.name),
      address: sanitizeUserInput(state.address, { mode: 'address' }),
    }),
    [],
  );

  const validateForm = useCallback((state: ApprovedAccountFormState): ApprovedAccountFormErrors => {
    const newErrors: ApprovedAccountFormErrors = {};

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
    const tampered = detectAndReportFormTampering(form, sanitizedForm, 'add-approved-account.form');

    if (tampered) {
      setForm(sanitizedForm);
    }

    const validationErrors = validateForm(sanitizedForm);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    if (!userClient || !tokenAccount) {
      setErrors({ form: 'Missing client or token account' });
      return;
    }

    setIsSubmitting(true);
    setErrors({});
    try {
      secureLogger.info('Adding approved account to blockchain ACL', { address: sanitizedForm.address.trim() });
      
      // Grant ACCESS permission to the target account
      const targetAccount = KeetaNet.lib.Account.fromPublicKeyString(sanitizedForm.address.trim());
      const builder = userClient.initBuilder();
      
      builder.updatePermissions(
        targetAccount,
        new KeetaNet.lib.Permissions(['ACCESS']),
        tokenAccount,
        KeetaNet.lib.Block.AdjustMethod.ADD,
        { account: tokenAccount }
      );
      
      await userClient.publishBuilder(builder);
      
      // Save the account name locally for display purposes
      saveApprovedAccountName(sanitizedForm.address.trim(), sanitizedForm.name.trim());
      
      secureLogger.info('Approved account added to blockchain ACL successfully', {
        address: sanitizedForm.address.trim(),
        name: sanitizedForm.name.trim()
      });
      onComplete();
    } catch (error) {
      secureLogger.error('Failed to add approved account to blockchain ACL', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
      setErrors({ form: `Failed to add approved account: ${errorMessage}` });
    } finally {
      setIsSubmitting(false);
    }
  }, [form, onComplete, sanitizeForm, userClient, tokenAccount, validateForm]);

  const formId = 'add-approved-account-form';

  return (
    <div className="developer-container">
      <div className="contacts-content developer-content developer-content--add-approved-account token-form-page">
        <div className="token-form-layout">
          <div className="unified-page-header token-form-header">
            <h1>Add Approved Account</h1>
            <p>Approve an account to access your wallet</p>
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
                  <label htmlFor="approved-account-name">Name</label>
                  <Input
                    id="approved-account-name"
                    type="text"
                    className="add-contact-input"
                    placeholder="Approved Account Name"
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
                  <label htmlFor="approved-account-address">Keeta address</label>
                  <Input
                    as="textarea"
                    id="approved-account-address"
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
                  ? 'Add address to see fee'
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
              label={isSubmitting ? 'Adding...' : 'Add Approved Account'}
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

export default AddApprovedAccount;
