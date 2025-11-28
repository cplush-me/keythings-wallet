import React, { useCallback, useState } from 'react';
import { ArrowLeft, ChevronDown, Loader2, Plus, UserRoundPlus } from 'lucide-react';
import { Button, Input, Textarea } from '~/components/ui';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { z } from 'zod';
import { addContact, type ContactRecord } from '~/lib/contacts';
import { secureLogger } from '~/lib/secure-logger';
import {
  detectAndReportFormTampering,
  sanitizeAndReportInput,
  sanitizeUserInput,
} from '~/lib/ui-security';


type AddContactProps = {
  onBack: () => void;
  onComplete: () => void;
  initialAddress?: string | null;
};

type ContactNetwork = 'keeta' | 'base' | 'ethereum';

const KEETA_NETWORK_ICON_URL = new URL('../../icons/TLEOfKos_400x400.jpg', import.meta.url).href;
const BASE_NETWORK_ICON_URL = new URL('../../icons/baseNetworkLogo.png', import.meta.url).href;
const ETHEREUM_NETWORK_ICON_URL = new URL('../../icons/ethLogo.png', import.meta.url).href;

const getNetworkIconUrl = (network: ContactNetwork): string | undefined => {
  if (network === 'keeta') return KEETA_NETWORK_ICON_URL;
  if (network === 'base') return BASE_NETWORK_ICON_URL;
  if (network === 'ethereum') return ETHEREUM_NETWORK_ICON_URL;
  return undefined;
};

const NETWORK_OPTIONS: readonly { value: ContactNetwork; label: string }[] = [
  { value: 'keeta', label: 'Keeta' },
  { value: 'base', label: 'Base' },
  { value: 'ethereum', label: 'Ethereum' },
];

type ContactFormState = {
  name: string;
  network: ContactNetwork;
  address: string;
};

type ContactFormErrors = Partial<Record<keyof ContactFormState | 'form', string>>;

const defaultFormState = (initialAddress?: string | null): ContactFormState => ({
  name: '',
  network: 'keeta',
  address: initialAddress?.trim() ?? '',
});

const BaseEvmAddressSchema = z
  .string()
  .trim()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'Enter a valid EVM address.');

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

const ContactFormSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.'),
  network: z.enum(['keeta', 'base', 'ethereum']),
  address: z.string().trim().min(1, 'Address is required.'),
});

type ContactFormInput = z.infer<typeof ContactFormSchema>;

const validateContactForm = (state: ContactFormState): ContactFormErrors => {
  const result = ContactFormSchema.safeParse(state as ContactFormInput);
  const newErrors: ContactFormErrors = {};

  if (!result.success) {
    for (const issue of result.error.issues) {
      const field = issue.path[0];
      if (field === 'name' || field === 'network' || field === 'address') {
        if (!newErrors[field]) {
          newErrors[field] = issue.message;
        }
      }
    }
    return newErrors;
  }

  const { network, address } = result.data;

  if (network === 'keeta') {
    const addrResult = KeetaAddressSchema.safeParse(address);
    if (!addrResult.success) {
      newErrors.address = addrResult.error.issues[0]?.message ?? 'Enter a valid Keeta public address.';
    }
  } else {
    const addrResult = BaseEvmAddressSchema.safeParse(address);
    if (!addrResult.success) {
      newErrors.address =
        network === 'base' ? 'Enter a valid Base address.' : 'Enter a valid Ethereum address.';
    }
  }

  return newErrors;
};

const AddContact: React.FC<AddContactProps> = ({ onBack, onComplete, initialAddress }) => {
  const [form, setForm] = useState<ContactFormState>(defaultFormState(initialAddress));
  const [errors, setErrors] = useState<ContactFormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isNetworkMenuOpen, setIsNetworkMenuOpen] = useState(false);

  const handleInputChange = useCallback((field: keyof ContactFormState) => {
    return (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const sanitized = sanitizeAndReportInput(event.target.value, `add-contact.${field}`, {
        preserveNewLines: false,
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
    (state: ContactFormState): ContactFormState => ({
      name: sanitizeUserInput(state.name, { mode: 'default' }),
      network: state.network,
      address: sanitizeUserInput(state.address, { mode: 'address' }),
    }),
    [],
  );

  const validateForm = useCallback((state: ContactFormState): ContactFormErrors => {
    return validateContactForm(state);
  }, []);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    
    const sanitizedForm = sanitizeForm(form);
    const tampered = detectAndReportFormTampering(form, sanitizedForm, 'add-contact.form');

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
      const contact: Omit<ContactRecord, 'id' | 'createdAt'> = {
        name: sanitizedForm.name.trim(),
        address: sanitizedForm.address.trim(),
        network: sanitizedForm.network,
      };

      await addContact(contact);
      onComplete();
    } catch (error) {
      secureLogger.error('Failed to add contact:', error);
      setErrors({ form: 'Failed to add contact. Please try again.' });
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
            <UserRoundPlus size={16} />
            <span>Add Contact</span>
          </div>
        </div>
      </div>
      
      <div className="contacts-content">
        <div className="unified-page-header">
          <h1>Add Contact</h1>
          <p>Save a new contact to your address book</p>
        </div>
        
        <section className="add-contact-section">
        <form className="add-contact-form" onSubmit={handleSubmit} noValidate>
          {errors.form ? (
            <div className="add-contact-form-error" role="alert">
              {errors.form}
            </div>
          ) : null}
          
          <div className="add-contact-label">
            <label htmlFor="contact-name">Name</label>
            <Input
              id="contact-name"
              type="text"
              className="add-contact-input"
              placeholder="Keeta Labs"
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
            <label htmlFor="contact-network">Network</label>
            <div className="add-contact-network-control">
              <div className="add-contact-network-icon" aria-hidden="true">
                {(() => {
                  const iconUrl = getNetworkIconUrl(form.network);
                  if (!iconUrl) {
                    return (
                      <span className="add-contact-network-fallback">
                        {form.network === 'ethereum' ? 'ETH' : '??'}
                      </span>
                    );
                  }
                  return <img src={iconUrl} alt="" className="add-contact-network-icon-image" />;
                })()}
              </div>
              <button
                id="contact-network"
                type="button"
                className="add-contact-network-select"
                onClick={() => setIsNetworkMenuOpen((open) => !open)}
                aria-haspopup="listbox"
                aria-expanded={isNetworkMenuOpen}
                disabled={isSubmitting}
              >
                <span className="add-contact-network-select-label">
                  {NETWORK_OPTIONS.find((option) => option.value === form.network)?.label ?? 'Select network'}
                </span>
                <ChevronDown size={14} className="add-contact-network-select-chevron" />
              </button>
            </div>
            {isNetworkMenuOpen ? (
              <div className="add-contact-network-menu" role="listbox" aria-label="Network">
                {NETWORK_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={`add-contact-network-menu-item${
                      form.network === option.value ? ' add-contact-network-menu-item--active' : ''
                    }`}
                    role="option"
                    aria-selected={form.network === option.value}
                    onClick={() => {
                      setForm((prev) => ({ ...prev, network: option.value }));
                      if (errors.network) {
                        setErrors((prev) => ({ ...prev, network: undefined }));
                      }
                      setIsNetworkMenuOpen(false);
                    }}
                  >
                    <div className="add-contact-network-menu-item-icon" aria-hidden="true">
                      {(() => {
                        const iconUrl = getNetworkIconUrl(option.value);
                        if (!iconUrl) {
                          return (
                            <span className="add-contact-network-fallback">
                              {option.value === 'ethereum' ? 'ETH' : '??'}
                            </span>
                          );
                        }
                        return <img src={iconUrl} alt="" className="add-contact-network-icon-image" />;
                      })()}
                    </div>
                    <span className="add-contact-network-menu-item-label">{option.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
            {errors.network ? (
              <span className="add-contact-field-error" role="alert">
                {errors.network}
              </span>
            ) : null}
          </div>

          <div className="add-contact-label">
            <label htmlFor="contact-address">
              {form.network === 'keeta'
                ? 'Keeta address'
                : form.network === 'base'
                  ? 'Base address'
                  : 'Ethereum address'}
            </label>
            <Textarea
              id="contact-address"
              className="add-contact-textarea"
              placeholder={
                form.network === 'keeta'
                  ? 'Paste a Keeta public key'
                  : form.network === 'base'
                    ? 'Paste a Base address (0x...)'
                    : 'Paste an Ethereum address (0x...)'
              }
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

          <Button
            type="submit"
            className="add-contact-submit"
            disabled={isSubmitting}
            variant="primary"
          >
            {isSubmitting ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>Adding contact...</span>
              </>
            ) : (
              <>
                <Plus size={16} />
                <span>Add contact</span>
              </>
            )}
          </Button>
        </form>
        </section>
      </div>
    </div>
  );
};

export default AddContact;
