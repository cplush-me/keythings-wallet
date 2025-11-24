import React, { useCallback, useState } from 'react';
import { ArrowLeft, Loader2, Plus, UserRoundPlus } from 'lucide-react';
import { Button, Input } from '~/components/ui';
import * as KeetaNet from '@keetanetwork/keetanet-client';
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

type ContactFormState = {
  name: string;
  address: string;
  note: string;
};

type ContactFormErrors = Partial<Record<keyof ContactFormState | 'form', string>>;

const defaultFormState = (initialAddress?: string | null): ContactFormState => ({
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

const AddContact: React.FC<AddContactProps> = ({ onBack, onComplete, initialAddress }) => {
  const [form, setForm] = useState<ContactFormState>(defaultFormState(initialAddress));
  const [errors, setErrors] = useState<ContactFormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleInputChange = useCallback((field: keyof ContactFormState) => {
    return (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const sanitized = sanitizeAndReportInput(event.target.value, `add-contact.${field}`, {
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
    (state: ContactFormState): ContactFormState => ({
      name: sanitizeUserInput(state.name, { mode: 'default' }),
      address: sanitizeUserInput(state.address, { mode: 'address' }),
      note: sanitizeUserInput(state.note, { preserveNewLines: true, mode: 'note' }),
    }),
    [],
  );

  const validateForm = useCallback((state: ContactFormState): ContactFormErrors => {
    const newErrors: ContactFormErrors = {};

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
        note: sanitizedForm.note.trim(),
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
            <label htmlFor="contact-address">Keeta address</label>
            <Input
              as="textarea"
              id="contact-address"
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
            <label htmlFor="contact-note">Notes (optional)</label>
            <Input
              as="textarea"
              id="contact-note"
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
