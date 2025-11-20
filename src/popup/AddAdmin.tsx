import React, { useCallback, useState, useMemo, useEffect } from 'react';
import { Check, Loader2, UserRoundPlus, ChevronDown, ArrowLeft, Plus } from 'lucide-react';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';
import type { TokenAccount } from '~/lib/keeta-account-types';
import ActionButton from './components/ActionButton';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import { validateKeetaAddress } from '~/lib/input-validation';
import { getContacts, type ContactRecord } from '~/lib/contacts';
import {
  detectAndReportFormTampering,
  sanitizeAndReportInput,
  sanitizeUserInput,
} from '~/lib/ui-security';

const shortAddress = (value: string): string =>
  value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

type AddAdminProps = {
  onClose: () => void;
  userClient?: KeetaNet.UserClient;
  tokenAccount?: TokenAccount;
  onAdminAdded?: () => void;
  onNavigateToAddContact?: () => void;
};

type Permission = {
  id: string;
  label: string;
  description: string;
  checked: boolean;
};

const AddAdmin: React.FC<AddAdminProps> = ({
  onClose,
  userClient,
  tokenAccount,
  onAdminAdded,
  onNavigateToAddContact,
}) => {
  const [address, setAddress] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [isContactMenuOpen, setContactMenuOpen] = useState(false);
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);

  const [permissions, setPermissions] = useState<Permission[]>([
    {
      id: 'ADMIN',
      label: '',
      description: 'All Permission',
      checked: false,
    },
    {
      id: 'UPDATE_INFO',
      label: '',
      description: 'Can update token metadata and information',
      checked: false,
    },
    {
      id: 'DISTRIBUTE',
      label: '',
      description: 'Can distribute tokens to other accounts',
      checked: false,
    },
    {
      id: 'MINT_BURN',
      label: '',
      description: 'Can mint new tokens or burn existing tokens',
      checked: false,
    },
    {
      id: 'ADD_ACCESS',
      label: '',
      description: 'Can add accounts to access control list',
      checked: false,
    },
    {
      id: 'REMOVE_ACCESS',
      label: '',
      description: 'Can remove accounts from access control list',
      checked: false,
    },
  ]);

  // Load contacts
  useEffect(() => {
    const loadContacts = async () => {
      setIsLoadingContacts(true);
      try {
        const list = await getContacts();
        setContacts(list);
      } catch (error) {
        secureLogger.warn('Unable to load contacts', error);
        setContacts([]);
      } finally {
        setIsLoadingContacts(false);
      }
    };

    loadContacts();
  }, []);

  const toggleContactMenu = useCallback(() => {
    setContactMenuOpen(prev => !prev);
  }, []);

  const handleContactSelect = useCallback((contact: ContactRecord) => {
    const sanitizedAddress = sanitizeUserInput(contact.address, { mode: 'address' });
    setAddress(sanitizedAddress);
    setContactMenuOpen(false);
    setError(null);
  }, []);

  const handleNavigateToAddContact = useCallback(() => {
    setContactMenuOpen(false);
    if (onNavigateToAddContact) {
      onNavigateToAddContact();
    }
  }, [onNavigateToAddContact]);

  // Calculate operation fee
  const trimmedAddress = address.trim();
  const addressValidationError = (() => {
    if (!trimmedAddress) return 'Address is required.';
    try {
      validateKeetaAddress(trimmedAddress);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Invalid address format';
    }
  })();
  const isAddressValid = !addressValidationError;
  const tokenAccountAddress = tokenAccount?.publicKeyString.get();
  
  // Get selected permissions for fee calculation
  // Map UI permission IDs to Keeta SDK permission flags
  const keetaPermissions = useMemo(() => {
    return permissions
      .filter(p => p.checked)
      .map(p => {
        switch (p.id) {
          case 'ADMIN': return 'ADMIN';
          case 'UPDATE_INFO': return 'UPDATE_INFO';
          case 'DISTRIBUTE': return 'TOKEN_ADMIN_MODIFY_BALANCE';
          case 'MINT_BURN': return 'TOKEN_ADMIN_SUPPLY';
          case 'ADD_ACCESS': return 'PERMISSION_DELEGATE_ADD';
          case 'REMOVE_ACCESS': return 'PERMISSION_DELEGATE_REMOVE';
          default: return 'ADMIN';
        }
      });
  }, [permissions]);

  // Determine the adjust method based on permissions (same logic as actual operation)
  const adjustMethod = useMemo(() => {
    return keetaPermissions.includes('ADMIN') 
      ? KeetaNet.lib.Block.AdjustMethod.SET 
      : KeetaNet.lib.Block.AdjustMethod.ADD;
  }, [keetaPermissions]);

  const canQuoteFee = Boolean(userClient && tokenAccount && isAddressValid && keetaPermissions.length > 0);

  const { feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
    client: userClient,
    operation: 'updatePermissions',
    tokenAccount,
    tokenAddress: tokenAccountAddress,
    targetAccount: isAddressValid ? trimmedAddress : undefined,
    permissions: keetaPermissions,
    adjustMethod,
    enabled: canQuoteFee,
  });

  const handlePermissionChange = useCallback((permissionId: string, checked: boolean) => {
    setPermissions(prev => prev.map(perm => {
      if (perm.id === permissionId) {
        return { ...perm, checked };
      }
      // If Admin is checked, check all other permissions
      if (permissionId === 'ADMIN' && checked) {
        return { ...perm, checked: true };
      }
      // If Admin is unchecked, uncheck all other permissions
      if (permissionId === 'ADMIN' && !checked) {
        return { ...perm, checked: false };
      }
      return perm;
    }));
  }, []);


  const handleSave = useCallback(async () => {
    const sanitizedAddress = sanitizeUserInput(address, { mode: 'address' });
    const tampered = detectAndReportFormTampering({ address }, { address: sanitizedAddress }, 'add-admin.address');

    if (tampered) {
      setAddress(sanitizedAddress);
    }

    if (!sanitizedAddress.trim()) {
      setError('Please enter a Keeta address');
      return;
    }

    if (!userClient || !tokenAccount) {
      setError('Wallet not available');
      return;
    }

    const selectedPermissions = permissions.filter(p => p.checked);
    if (selectedPermissions.length === 0) {
      setError('Please select at least one permission');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // Validate the address format
      let targetAccount: ReturnType<typeof KeetaNet.lib.Account.fromPublicKeyString>;
      try {
        targetAccount = KeetaNet.lib.Account.fromPublicKeyString(sanitizedAddress.trim());
      } catch {
        setError('Invalid Keeta address format');
        return;
      }

       // Initialize builder
       const builder = userClient.initBuilder();
       
       // Update accounts context - use the explicit signer when available
       const signerAccount = userClient.signer ?? undefined;
       builder.updateAccounts({
         account: tokenAccount,
         ...(signerAccount ? { signer: signerAccount } : {}),
       });
      
       // Use the pre-mapped Keeta permissions from the memoized value

       // Check if we're trying to grant delegation permissions
       const hasDelegationPermissions = keetaPermissions.some(p =>
         p === 'PERMISSION_DELEGATE_ADD' || p === 'PERMISSION_DELEGATE_REMOVE'
       );
       
       // If granting delegation permissions, we must also grant ADMIN
       // Delegation flags cannot be re-granted unless the grantor is an admin
       if (hasDelegationPermissions && !keetaPermissions.includes('ADMIN')) {
         keetaPermissions.push('ADMIN');
       }

       // Add the permissions using the SDK
       // The account context should be the token account, not the user account
       // Use the same adjust method as the fee calculation
         
       builder.updatePermissions(
         targetAccount,
         new KeetaNet.lib.Permissions(keetaPermissions),
         tokenAccount,
         adjustMethod,
         { account: tokenAccount }
       );

      // Compute and publish the blocks
      await userClient.publishBuilder(builder);
      
      secureLogger.info('Added admin account', {
        address,
        permissions: selectedPermissions.map(p => p.id),
        keetaPermissions,
      });

      if (onAdminAdded) {
        onAdminAdded();
      }
      
      onClose();
    } catch (error) {
      secureLogger.error('Failed to add admin account', error);
      setError('Failed to add admin. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [address, permissions, userClient, tokenAccount, onAdminAdded, onClose, adjustMethod, keetaPermissions]);

  const handleFormSubmit = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    handleSave();
  }, [handleSave]);

  return (
    <div className="developer-container">
      <div className="contacts-content developer-content developer-content--token-form developer-content--add-admin token-form-page">
        <div className="token-form-layout">
          <div className="unified-page-header token-form-header">
            <h1>Add Permissions</h1>
            <p>Grant administrative permissions to a Keeta address</p>
          </div>
          
          <div className="token-form-body">
            <form className="token-form" id="addAdminForm" onSubmit={handleFormSubmit}>
              <div className="token-form-fields">
                <div className="token-field-section">
                  <div className="send-section-header">
                    <span className="token-field-label">Give permission to</span>
                    <button 
                      type="button" 
                      className="send-contacts-button" 
                      onClick={toggleContactMenu}
                      disabled={loading}
                    >
                      <UserRoundPlus size={16} />
                      <span>Contacts</span>
                      <ChevronDown size={14} />
                    </button>
                  </div>
                  <div className={`send-input-wrapper ${error && !address.trim() ? 'input-error' : ''}`}>
                    <input
                      type="text"
                      value={address}
                      onChange={(event) => {
                        const sanitized = sanitizeAndReportInput(event.target.value, 'add-admin.address', {
                          mode: 'address',
                        });
                        if (sanitized !== event.target.value) {
                          event.target.value = sanitized;
                        }
                        setAddress(sanitized);
                        setError(null);
                      }}
                      className={`send-input ${error && !address.trim() ? 'input-error-text' : ''}`}
                      placeholder="Enter Keeta address"
                      disabled={loading}
                      autoComplete="off"
                    />
                  </div>
                </div>

            <div className="token-field-section">
              <div className="permissions-list">
                {permissions.map((permission) => (
                  <div key={permission.id} className="permission-item">
                    <label className="permission-checkbox">
                      <input
                        type="checkbox"
                        checked={permission.checked}
                        onChange={(e) => handlePermissionChange(permission.id, e.target.checked)}
                        disabled={loading}
                      />
                      <span className="permission-checkmark">
                        <Check size={12} />
                      </span>
                      <div className="permission-content">
                        <div className="permission-description">{permission.description}</div>
                      </div>
                    </label>
                  </div>
                ))}
              </div>
            </div>

                {error && (
                  <div className="field-error">
                    {error}
                  </div>
                )}
              </div>
            </form>
          </div>

          {/* Contact Menu */}
          {isContactMenuOpen && (
            <div className="send-contacts-menu-backdrop" onClick={toggleContactMenu}>
              <div className="send-contacts-menu" role="dialog" onClick={(e) => e.stopPropagation()}>
                <div className="send-contacts-menu-header">
                  <h3 className="send-contacts-menu-title">Select Contact</h3>
                  <button 
                    type="button" 
                    className="send-contacts-menu-close" 
                    onClick={toggleContactMenu} 
                    aria-label="Close contact menu"
                  >
                    <ArrowLeft size={16} />
                  </button>
                </div>
                <div className="send-contacts-menu-content">
                  {isLoadingContacts ? (
                    <div className="send-contacts-loading">Loading contacts...</div>
                  ) : (
                    <ul className="send-contacts-menu-list">
                      {/* Add Contact Row */}
                      <li>
                        <button
                          type="button"
                          className="send-contacts-menu-item send-contacts-menu-item--add"
                          onClick={handleNavigateToAddContact}
                        >
                          <div className="send-contacts-menu-avatar">
                            <Plus size={16} />
                          </div>
                          <div className="send-contacts-menu-info">
                            <span className="send-contacts-menu-name">Add a new contact</span>
                          </div>
                        </button>
                      </li>
                      {/* Existing Contacts */}
                      {contacts.map((contact) => (
                        <li key={contact.address}>
                          <button
                            type="button"
                            className="send-contacts-menu-item"
                            onClick={() => handleContactSelect(contact)}
                          >
                            <div className="send-contacts-menu-avatar">
                              <UserRoundPlus size={16} />
                            </div>
                              <div className="send-contacts-menu-info">
                                <span className="send-contacts-menu-name">{contact.name}</span>
                                <span className="send-contacts-menu-address">{shortAddress(contact.address)}</span>
                              </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="pinned-actions token-form-actions">
            <div className="operation-fee-row">
              <span className="operation-fee-label">Operation Fee:</span>
              <span className="operation-fee-value">
                {!isFeeEnabled
                  ? 'Add address and permissions'
                  : feeLoading
                    ? <span className="btn-spinner" role="status" aria-label="Calculating fee" />
                    : feeError
                      ? 'Error'
                      : (feeKta ?? '—')}
              </span>
            </div>
            <ActionButton
              type="submit"
              form="addAdminForm"
              label={loading ? 'Saving...' : 'Save'}
              icon={loading ? <Loader2 size={16} className="animate-spin" /> : undefined}
              variant="primary"
              fullWidth
              disabled={loading || !address.trim() || permissions.every(p => !p.checked)}
              onClick={handleSave}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default AddAdmin;
