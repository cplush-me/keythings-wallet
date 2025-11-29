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
    tokens: string;
};

type ResolverFormErrors = Partial<Record<keyof ResolverFormState | 'form', string>>;

const defaultFormState = (initialAddress?: string | null): ResolverFormState => ({
  name: '',
  address: initialAddress?.trim() ?? '',
  tokens: '',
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
  tokens: z.string().optional(),
});

type ResolverFormInput = z.infer<typeof ResolverFormSchema>;

const splitTokenList = (value: string): string[] =>
  value
    .split(/\r?\n|,/)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

const validateResolverForm = (state: ResolverFormState): ResolverFormErrors => {
  const result = ResolverFormSchema.safeParse(state as ResolverFormInput);
  const newErrors: ResolverFormErrors = {};

  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = issue.path[0];
      if (field === 'name' || field === 'address' || field === 'tokens') {
        if (!newErrors[field]) {
          newErrors[field] = issue.message;
        }
      }
    }
    return newErrors;
  }

  const { address, tokens } = result.data;
  const addressResult = KeetaAddressSchema.safeParse(address);
  if (!addressResult.success) {
    newErrors.address =
      addressResult.error.issues[0]?.message ?? 'Enter a valid Keeta public address.';
  }

  if (tokens && tokens.trim().length > 0) {
    const entries = splitTokenList(tokens);
    for (let index = 0; index < entries.length; index += 1) {
      const tokenResult = KeetaAddressSchema.safeParse(entries[index]);
      if (!tokenResult.success) {
        newErrors.tokens =
          tokenResult.error.issues[0]?.message ??
          `Enter a valid Keeta token address on line ${index + 1}.`;
        break;
      }
    }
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
        preserveNewLines: field === 'tokens',
        mode: field === 'address' ? 'address' : field === 'tokens' ? 'note' : 'default',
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
      tokens: sanitizeUserInput(state.tokens, { preserveNewLines: true, mode: 'note' }),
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
      const tradeableTokensRaw = sanitizedForm.tokens.trim();
      const tradeableTokens = tradeableTokensRaw ? splitTokenList(tradeableTokensRaw) : [];

      const resolver: Omit<ResolverRecord, 'id' | 'createdAt'> = {
        name: sanitizedForm.name.trim(),
        address: sanitizedForm.address.trim(),
        tradeableTokens: tradeableTokens.length > 0 ? tradeableTokens : undefined,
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
                            <label htmlFor="resolver-tokens">Tradable tokens (optional)</label>
                            <Textarea
                                id="resolver-tokens"
                                className="add-contact-textarea"
                                placeholder="One Keeta token address per line"
                                value={form.tokens}
                                onChange={handleInputChange('tokens')}
                                disabled={isSubmitting}
                                rows={3}
                            />
                            {errors.tokens ? (
                              <span className="add-contact-field-error" role="alert">
                                {errors.tokens}
                              </span>
                            ) : null}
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

