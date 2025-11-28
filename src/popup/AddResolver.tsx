import React, { useCallback, useState } from 'react';
import { ArrowLeft, Loader2, Plus, Server } from 'lucide-react';
import { Button, Input, Textarea } from '~/components/ui';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { z } from 'zod';
import { secureLogger } from '~/lib/secure-logger';
import { addResolver, type ResolverRecord } from '~/lib/resolvers';
import {
  detectAndReportFormTampering,
  sanitizeAndReportInput,
  sanitizeUserInput,
} from '~/lib/ui-security';


type AddResolverProps = {
    onBack: () => void;
    onComplete: () => void;
    initialAddress?: string | null;
};

type ResolverFormState = {
    name: string;
    address: string;
    note: string;
};

type ResolverFormErrors = Partial<Record<keyof ResolverFormState | 'form', string>>;

const defaultFormState = (initialAddress?: string | null): ResolverFormState => ({
  name: '',
  address: initialAddress?.trim() ?? '',
  note: '',
});

const KeetaAddressSchema = z
  .string()
  .trim()
  .min(1, 'Address is required.')
  .superRefine((value, ctx) => {
    try {
      KeetaNet.lib.Account.fromPublicKeyString(value);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a valid Keeta public address.',
      });
    }
  });

const ResolverFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.'),
  address: z.string().trim().min(1, 'Address is required.'),
  note: z.string().optional(),
});

type ResolverFormInput = z.infer<typeof ResolverFormSchema>;

const validateResolverForm = (state: ResolverFormState): ResolverFormErrors => {
  const result = ResolverFormSchema.safeParse(state as ResolverFormInput);
  const newErrors: ResolverFormErrors = {};

  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = issue.path[0];
      if (field === 'name' || field === 'address' || field === 'note') {
        if (!newErrors[field]) {
          newErrors[field] = issue.message;
        }
      }
    }
    return newErrors;
  }

  const { address } = result.data;
  const addressResult = KeetaAddressSchema.safeParse(address);
  if (!addressResult.success) {
    newErrors.address =
      addressResult.error.issues[0]?.message ?? 'Enter a valid Keeta public address.';
  }

  return newErrors;
};

const AddResolver: React.FC<AddResolverProps> = ({ onBack, onComplete, initialAddress }) => {
    const [form, setForm] = useState<ResolverFormState>(defaultFormState(initialAddress));
    const [errors, setErrors] = useState<ResolverFormErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);

  const handleInputChange = useCallback((field: keyof ResolverFormState) => {
    return (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const sanitized = sanitizeAndReportInput(event.target.value, `add-resolver.${field}`, {
        preserveNewLines: field === 'note',
        mode: field === 'address' ? 'address' : field === 'note' ? 'note' : 'default',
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
    (state: ResolverFormState): ResolverFormState => ({
      name: sanitizeUserInput(state.name, { mode: 'default' }),
      address: sanitizeUserInput(state.address, { mode: 'address' }),
      note: sanitizeUserInput(state.note, { preserveNewLines: true, mode: 'note' }),
    }),
    [],
  );

  const validateForm = useCallback((state: ResolverFormState): ResolverFormErrors => {
    return validateResolverForm(state);
  }, []);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();

    const sanitizedForm = sanitizeForm(form);
    const tampered = detectAndReportFormTampering(form, sanitizedForm, 'add-resolver.form');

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
      const resolver: Omit<ResolverRecord, 'id' | 'createdAt'> = {
        name: sanitizedForm.name.trim(),
        address: sanitizedForm.address.trim(),
        note: sanitizedForm.note.trim() || undefined,
      };

      await addResolver(resolver);
      onComplete();
    } catch (error) {
      secureLogger.error('Failed to add resolver:', error);
      setErrors({ form: 'Failed to add resolver. Please try again.' });
    } finally {
      setIsSubmitting(false);
    }
  }, [form, onComplete, sanitizeForm, validateForm]);

    return (
        <div className="add-contact-page">
            <div className="add-contact-navbar">
                <div className="add-contact-navbar-left">
                    <Button type="button" className="back-chip" onClick={onBack} variant="ghost" size="compact">
                        <ArrowLeft size={14} />
                        <span>Back</span>
                    </Button>
                </div>
                <div className="add-contact-navbar-center" />
                <div className="add-contact-navbar-right">
                    <div className="add-contact-navbar-title">
                        <Server size={16} />
                        <span>Add Resolver</span>
                    </div>
                </div>
            </div>

            <div className="contacts-content">
                <div className="unified-page-header">
                    <h1>Add Resolver</h1>
                    <p>Save a new resolver to your list</p>
                </div>

                <section className="add-contact-section">
                    <form className="add-contact-form" onSubmit={handleSubmit} noValidate>
                        {errors.form ? (
                            <div className="add-contact-form-error" role="alert">
                                {errors.form}
                            </div>
                        ) : null}

                        <div className="add-contact-label">
                            <label htmlFor="resolver-name">Name</label>
                            <Input
                                id="resolver-name"
                                type="text"
                                className="add-contact-input"
                                placeholder="Resolver Name"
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
                            <label htmlFor="resolver-address">Keeta address</label>
                            <Textarea
                                id="resolver-address"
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

                        <div className="add-contact-label">
                            <label htmlFor="resolver-note">Notes (optional)</label>
                            <Textarea
                                id="resolver-note"
                                className="add-contact-textarea"
                                placeholder="Usage, context, or reminders"
                                value={form.note}
                                onChange={handleInputChange('note')}
                                disabled={isSubmitting}
                                rows={3}
                            />
                        </div>

                        <Button
                            type="submit"
                            className="add-contact-submit"
                            disabled={isSubmitting}
                            variant="primary"
                        >
                            {isSubmitting ? (
                                <>
                                    <Loader2 size={16} className="animate-spin" />
                                    <span>Adding resolver...</span>
                                </>
                            ) : (
                                <>
                                    <Plus size={16} />
                                    <span>Add resolver</span>
                                </>
                            )}
                        </Button>
                    </form>
                </section>
            </div>
        </div>
    );
};

export default AddResolver;

