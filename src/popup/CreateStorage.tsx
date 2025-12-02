import React from 'react';
import { ArrowLeft, CheckCircle2, HardDrive, Loader2 } from 'lucide-react';
import { z } from 'zod';
import { Button, Checkbox, Input, Textarea } from '~/components/ui';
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
        return[...prev, permission];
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

  return(
    <div className="add-contact-page">
      <div className="add-contact-navbar">
        <div className="add-contact-navbar-left">
          {onBack ? (
            <Button type="button" className="back-chip" onClick={onBack} variant="ghost" size="compact">
              <ArrowLeft size={14} />
              <span>Back</span>
            </Button>
          ) : null}
        </div>
        <div className="add-contact-navbar-center" />
        <div className="add-contact-navbar-right">
          <div className="add-contact-navbar-title">
            <HardDrive size={16} />
            <span>Create Storage</span>
          </div>
        </div>
      </div>

      <div className="contacts-content">
        <div className="unified-page-header">
          <h1>Create Storage</h1>
          <p>Provision a storage account using the KeetaNet SDK.</p>
        </div>

        <section className="add-contact-section">
          <form className="add-contact-form" id="createStorageForm" onSubmit={handleSubmit} noValidate>
            {errors.form ? (
              <div className="add-contact-form-error" role="alert">
                {errors.form}
              </div>
            ) : null}

            <div className="add-contact-label">
              <label htmlFor="storage-name">Storage name</label>
              <Input
                id="storage-name"
                type="text"
                className="add-contact-input"
                value={formState.name}
                onChange={(event) => updateField('name', event.target.value)}
                placeholder="DEX Storage Account"
                disabled={isSubmitting}
              />
              {errors.name ? (
                <span className="add-contact-field-error" role="alert">
                  {errors.name}
                </span>
              ) : null}
            </div>

            <div className="add-contact-label">
              <label htmlFor="storage-description">Description</label>
              <Input
                id="storage-description"
                type="text"
                className="add-contact-input"
                value={formState.description}
                onChange={(event) => updateField('description', event.target.value)}
                placeholder="Describe how this storage account will be used"
                disabled={isSubmitting}
              />
              {errors.description ? (
                <span className="add-contact-field-error" role="alert">
                  {errors.description}
                </span>
              ) : null}
            </div>

            <div className="add-contact-label">
              <label htmlFor="storage-metadata">Metadata (optional)</label>
              <Textarea
                id="storage-metadata"
                className="add-contact-textarea"
                value={formState.metadata}
                onChange={(event) => updateField('metadata', event.target.value)}
                placeholder="Add structured metadata for dApps"
                disabled={isSubmitting}
                rows={4}
              />
              {errors.metadata ? (
                <span className="add-contact-field-error" role="alert">
                  {errors.metadata}
                </span>
              ) : null}
            </div>

            <div className="add-contact-label">
              <label>Default permissions</label>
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
              {errors.permissions ? (
                <span className="add-contact-field-error" role="alert">
                  {errors.permissions}
                </span>
              ) : null}
            </div>

            {createdAddress ? (
              <div className="journey-wallet-summary" role="status" aria-live="polite" style={{ marginTop: 16 }}>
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

            <div className="mt-2 mb-2">
              <span className="text-sm text-muted-foreground">Operation Fee: ~0.001 KIS</span>
            </div>

            <Button
              type="submit"
              className="add-contact-submit"
              disabled={isSubmitting || !formState.name.trim()}
              variant="primary"
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Creating...</span>
                </>
              ) : (
                <>
                  <HardDrive size={16} />
                  <span>Create storage</span>
                </>
              )}
            </Button>
          </form>
        </section>
      </div>
    </div>
  );
};

export default CreateStorage;
