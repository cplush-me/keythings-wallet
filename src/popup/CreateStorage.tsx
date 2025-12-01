import React from 'react';
import { ArrowLeft, CheckCircle2, HardDrive, Loader2 } from 'lucide-react';
import { z } from 'zod';
import { BackButton, Button, Checkbox, Input, Textarea } from '~/components/ui';
import ActionButton from './components/ActionButton';
import { useUserClient } from '~/lib/use-user-client';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { sanitizeAndReportInput } from '~/lib/ui-security';
import { createStorageAccount } from '~/lib/storage-creation';
import { secureLogger } from '~/lib/secure-logger';

const StoragePermissionSchema = z.enum(['ACCESS', 'STORAGE_DEPOSIT', 'STORAGE_CAN_HOLD']);

type StoragePermission = z.infer<typeof StoragePermissionSchema>;

const CreateStorageFormSchema = z.object({
  name: z.string().trim().min(1, 'Storage name is required.').max(120, 'Storage name is too long.'),
  description: z
    .string()
    .trim()
    .max(280, 'Description must be 280 characters or less.')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  metadata: z
    .string()
    .trim()
    .max(1024, 'Metadata must be 1024 characters or less.')
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  permissions: z.array(StoragePermissionSchema).min(1, 'Select at least one permission.')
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
};

const CreateStorage: React.FC<CreateStorageProps> = ({ onBack, onCreated }) => {
  const { client, network } = useUserClient();
  const mountedRef = useMountedRef();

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

      const validationResult = CreateStorageFormSchema.safeParse({
        name: formState.name,
        description: formState.description,
        metadata: formState.metadata,
        permissions: selectedPermissions
      });

      if (!validationResult.success) {
        const nextErrors: FormErrors = {};
        for (const issue of validationResult.error.issues) {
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
        const { name, description, metadata, permissions } = validationResult.data;
        const storageAddress = await createStorageAccount({
          client,
          name,
          description: description ?? '',
          metadata: metadata ?? '',
          permissions
        });

        secureLogger.info('Storage account created', { storageAddress });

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

  return (
    <div className="developer-page contacts-page">
      <div className="contacts-navbar developer-navbar">
        <div className="contacts-navbar-left">
          {onBack ? (
            <BackButton onClick={onBack} icon={<ArrowLeft size={14} />}>
              Back
            </BackButton>
          ) : null}
        </div>
        <div className="contacts-navbar-center" />
        <div className="contacts-navbar-right">
          <div className="contacts-navbar-title">
            <HardDrive size={16} />
            <span>Create Storage</span>
          </div>
        </div>
      </div>

      <div className="developer-container">
        <div className="contacts-content developer-content developer-content--token-form developer-content--create-token token-form-page">
          <div className="token-form-layout">
            <div className="unified-page-header token-form-header">
              <h1>Create Storage</h1>
              <p>Provision a storage account using the KeetaNet SDK.</p>
            </div>

            <div className="token-form-body">
              <form id="createStorageForm" className="developer-form token-form" onSubmit={handleSubmit}>
                <div className="token-form-fields">
                  {errors.form ? (
                    <p className="field-error" role="alert">
                      {errors.form}
                    </p>
                  ) : null}

                  <div className="token-field-section">
                    <h3 className="send-section-title">Storage name</h3>
                    <div className={`tip-input-wrapper ${errors.name ? 'input-error' : ''}`}>
                      <input
                        value={formState.name}
                        onChange={(event) => updateField('name', event.target.value)}
                        placeholder="DEX Storage Account"
                        disabled={isSubmitting}
                        className={`tip-input ${errors.name ? 'input-error-text' : ''}`}
                        autoComplete="off"
                      />
                    </div>
                    {errors.name ? <p className="field-error">{errors.name}</p> : null}
                  </div>

                  <div className="token-field-section">
                    <h3 className="send-section-title">Description</h3>
                    <div className={`tip-input-wrapper ${errors.description ? 'input-error' : ''}`}>
                      <input
                        value={formState.description}
                        onChange={(event) => updateField('description', event.target.value)}
                        placeholder="Describe how this storage account will be used"
                        disabled={isSubmitting}
                        className={`tip-input ${errors.description ? 'input-error-text' : ''}`}
                        autoComplete="off"
                      />
                    </div>
                    {errors.description ? <p className="field-error">{errors.description}</p> : null}
                  </div>

                  <div className="token-field-section">
                    <h3 className="send-section-title">Metadata (optional)</h3>
                    <div className={`tip-input-wrapper ${errors.metadata ? 'input-error' : ''}`}>
                      <textarea
                        value={formState.metadata}
                        onChange={(event) => updateField('metadata', event.target.value)}
                        placeholder="Add structured metadata for dApps"
                        disabled={isSubmitting}
                        className={`tip-input ${errors.metadata ? 'input-error-text' : ''}`}
                        rows={4}
                      />
                    </div>
                    {errors.metadata ? <p className="field-error">{errors.metadata}</p> : null}
                  </div>

                  <div className="token-field-section">
                    <div className="send-section-header">
                      <h3 className="send-section-title">Default permissions</h3>
                    </div>
                    <div className="permissions-list">
                      {PERMISSION_OPTIONS.map((permission) => (
                        <div key={permission.id} className="permission-item">
                          <Checkbox
                            className="permission-checkbox"
                            checked={selectedPermissions.includes(permission.id)}
                            onCheckedChange={(value) => togglePermission(permission.id, value)}
                            disabled={isSubmitting}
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
                    {errors.permissions ? <p className="field-error">{errors.permissions}</p> : null}
                  </div>

                  {createdAddress ? (
                    <div className="journey-wallet-summary" role="status" aria-live="polite">
                      <div className="journey-wallet-address">
                        <CheckCircle2 size={16} className="mr-2" />
                        <span>Storage created:</span>
                      </div>
                      <div className="journey-wallet-address">{createdAddress}</div>
                      <div className="token-card-actions" style={{ marginTop: 8 }}>
                        <Button
                          type="button"
                          variant="surface"
                          size="compact"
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
                          size="compact"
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
                </div>
              </form>
            </div>

            <div className="pinned-actions token-form-actions">
              <div className="operation-fee-row">
                <span className="operation-fee-label">Operation Fee:</span>
                <span className="operation-fee-value">~0.001 KIS</span>
              </div>
              <ActionButton
                type="submit"
                form="createStorageForm"
                label={isSubmitting ? 'Creating...' : 'Create storage'}
                icon={isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <HardDrive size={16} />}
                variant="primary"
                fullWidth
                disabled={isSubmitting || !formState.name.trim()}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CreateStorage;
