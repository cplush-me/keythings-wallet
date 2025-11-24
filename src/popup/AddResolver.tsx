import React, { useCallback, useState } from 'react';
import { ArrowLeft, Loader2, Plus, Server } from 'lucide-react';
import { Button, Input } from '~/components/ui';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';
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
        const newErrors: ResolverFormErrors = {};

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
            // TODO: Implement resolver storage similar to contacts
            // const resolver: Omit<ResolverRecord, 'id' | 'createdAt'> = {
            //   name: sanitizedForm.name.trim(),
            //   address: sanitizedForm.address.trim(),
            //   note: sanitizedForm.note.trim(),
            // };
            // await addResolver(resolver);

            secureLogger.debug('Resolver would be added:', {
                name: sanitizedForm.name.trim(),
                address: sanitizedForm.address.trim(),
            });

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
                            <Input
                                as="textarea"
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
                            <Input
                                as="textarea"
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

