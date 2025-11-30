import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Send, Loader2, UserRoundPlus, ChevronDown, ArrowLeft, Plus } from 'lucide-react';
import { Button, Input } from '~/components/ui';
import ActionButton from './ActionButton';
import { formatSupplyAmount } from '~/lib/token-supply';
import { parseDecimalStringToBigInt } from '~/lib/keeta-amount-utils';
import { getContacts, type ContactRecord } from '~/lib/contacts';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import { useTokenService, processTokenMetadata, type TokenFieldType } from '~/lib/token-service';
import { formatTokenAmountWithCommas } from '~/lib/keeta-amount-utils';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';
import { sanitizeAndReportInput, sanitizeUserInput, detectAndReportFormTampering } from '~/lib/ui-security';
import { useFocusTrap } from '~/lib/use-focus-trap';
import { createDistributionFormSchema } from '~/lib/validation/distribution';
import { securityMonitor } from '~/lib/security-monitor';

interface DistributeTokensPageProps {
  selectedToken: {
    address: string;
    ticker?: string;
    decimalPlaces?: number;
  };
  supplyState: {
    total: bigint;
    unallocated: bigint;
    decimalPlaces: number;
    fieldType: TokenFieldType;
  } | null;
  client?: KeetaNet.UserClient;
  onBack: () => void;
  onConfirm: (recipient: string, amount: bigint) => Promise<void>;
  onNavigateToAddContact?: (prefillAddress?: string) => void;
}

export const DistributeTokensPage: React.FC<DistributeTokensPageProps> = ({
  selectedToken,
  supplyState,
  client,
  onBack,
  onConfirm,
  onNavigateToAddContact
}) => {
  const [recipient, setRecipient] = useState('');
  const [recipientName, setRecipientName] = useState<string | undefined>();
  const [amount, setAmount] = useState('');
  const [formErrors, setFormErrors] = useState<{ recipient?: string; amount?: string; general?: string }>({});
  const [isLoading, setIsLoading] = useState(false);
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [isContactMenuOpen, setContactMenuOpen] = useState(false);
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);
  const recipientRef = useRef<HTMLInputElement>(null);
  const contactMenuRef = useRef<HTMLDivElement | null>(null);
  const pendingSubmissionRef = useRef<{ recipient: string; amount: string } | null>(null);

  const selectedTokenAddress = selectedToken?.address;
  const { baseTokenAddress, getTokenMetadata } = useTokenService();
  const [baseTokenInfo, setBaseTokenInfo] = useState<{ decimalPlaces: number; fieldType: TokenFieldType; ticker: string } | null>(null);

  const decimals = supplyState?.decimalPlaces || selectedToken?.decimalPlaces || 8;
  const supplyFieldType: TokenFieldType = supplyState?.fieldType ?? 'decimalPlaces';
  const maxAmount = supplyState?.unallocated || 0n;
  const tokenSymbol = selectedToken?.ticker?.toString() || 'tokens';

  const sanitizeRecipientValue = useCallback((value: string) => {
    return sanitizeUserInput(value, { mode: 'address', maxLength: 128 }).trim();
  }, []);

  const sanitizeAmountValue = useCallback((value: string) => {
    return sanitizeUserInput(value, { mode: 'numeric', maxLength: 64 }).replace(/,/g, '').trim();
  }, []);

  const sanitizedRecipient = useMemo(() => sanitizeRecipientValue(recipient), [recipient, sanitizeRecipientValue]);
  const sanitizedAmount = useMemo(() => sanitizeAmountValue(amount), [amount, sanitizeAmountValue]);

  const amountBigInt = useMemo(() => {
    if (!sanitizedAmount) {
      return undefined;
    }

    try {
      return parseDecimalStringToBigInt(sanitizedAmount, decimals, supplyFieldType);
    } catch (error) {
      secureLogger.debug('Distribution amount parsing failed for fee quote', error);
      return undefined;
    }
  }, [sanitizedAmount, decimals, supplyFieldType]);

  useFocusTrap(contactMenuRef, isContactMenuOpen, 'distribute-tokens.contact-menu');

  const distributionSchema = useMemo(
    () =>
      createDistributionFormSchema({
        decimalPlaces: decimals,
        fieldType: supplyFieldType,
        maxAmount,
        formatMaxAmount: (value) => formatSupplyAmount(value, decimals, supplyFieldType),
        maxAmountMessage: (formatted) => `Amount cannot exceed ${formatted} ${tokenSymbol}`,
        addressValidator: (value) => {
          KeetaNet.lib.Account.fromPublicKeyString(value);
        }
      }),
    [decimals, supplyFieldType, maxAmount, tokenSymbol]
  );

  const { fee, feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
    client,
    operation: 'distribute',
    tokenAddress: selectedTokenAddress,
    amount: amountBigInt,
    recipient: sanitizedRecipient || undefined
  });

  // Load base token metadata for proper fee formatting
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!client) {
        setBaseTokenInfo(null);
        return;
      }
      try {
        const tokenAddr = baseTokenAddress || (client.baseToken?.publicKeyString?.toString?.() as string | undefined) || '';
        if (!tokenAddr) {
          setBaseTokenInfo(null);
          return;
        }
        const processed = await processTokenMetadata(tokenAddr, undefined, undefined, tokenAddr, getTokenMetadata);
        if (!cancelled) {
          setBaseTokenInfo({ decimalPlaces: processed.decimalPlaces, fieldType: processed.fieldType, ticker: processed.ticker });
        }
      } catch {
        if (!cancelled) setBaseTokenInfo(null);
      }
    };
    void load();
    return() => { cancelled = true; };
  }, [client, baseTokenAddress, getTokenMetadata]);

  const displayFee = useMemo(() => {
    if (feeLoading || feeError) return null;
    // Prefer recomputing from raw fee using base token metadata
    try {
      if (!baseTokenInfo) return feeKta;
      const raw = BigInt(fee);
      const formatted = formatTokenAmountWithCommas(raw, baseTokenInfo.decimalPlaces, baseTokenInfo.fieldType);
      return`${formatted} ${baseTokenInfo.ticker}`.trim();
    } catch {
      return feeKta;
    }
  }, [fee, feeLoading, feeError, feeKta, baseTokenInfo]);

  // Contact loading logic
  const loadContacts = useCallback(async () => {
    setIsLoadingContacts(true);
    try {
      const list = await getContacts();
      setContacts(list);
    } catch (error) {
      secureLogger.warn('Unable to load contacts', error);
    } finally {
      setIsLoadingContacts(false);
    }
  }, []);

  const toggleContactMenu = useCallback(() => {
    setContactMenuOpen((open) => {
      const next = !open;
      if (next) {
        void loadContacts();
      }
      if (!next) {
        setFormErrors((prev) => ({ ...prev, recipient: undefined, general: undefined }));
      }
      return next;
    });
  }, [loadContacts]);

  const handleSelectContact = useCallback((contact: ContactRecord) => {
    const sanitizedAddress = sanitizeRecipientValue(contact.address);
    setRecipient(sanitizedAddress);
    setRecipientName(contact.name);
    setFormErrors((prev) => ({ ...prev, recipient: undefined, general: undefined }));
    setContactMenuOpen(false);
  }, [sanitizeRecipientValue]);

  const shortAddress = (value: string): string =>
    value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

  useEffect(() => {
    setRecipient('');
    setRecipientName(undefined);
    setAmount('');
    setFormErrors({});
    setIsLoading(false);
    // Focus the recipient input when the page loads
    setTimeout(() => recipientRef.current?.focus(), 100);
  }, []);

  const handlePercentageClick = (percentage: number) => {
    if (maxAmount === 0n) return;

    const formattedAmount = formatSupplyAmount(maxAmount, decimals, supplyFieldType);
    const numericAmount = parseFloat(formattedAmount.replace(/,/g, ''));
    const percentageAmount = (numericAmount * percentage) / 100;

    const sanitizedValue = sanitizeAmountValue(percentageAmount.toString());
    setAmount(sanitizedValue);
    setFormErrors((prev) => ({ ...prev, amount: undefined, general: undefined }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const sanitizedForm = {
      recipient: sanitizeRecipientValue(recipient),
      amount: sanitizeAmountValue(amount)
    };

    const tampered = detectAndReportFormTampering({ recipient, amount }, sanitizedForm, 'distribute-tokens.form');
    if (tampered) {
      setRecipient(sanitizedForm.recipient);
      setAmount(sanitizedForm.amount);
    }

    if (!sanitizedForm.recipient) {
      setFormErrors({ recipient: 'Recipient address is required' });
      return;
    }

    if (!sanitizedForm.amount) {
      setFormErrors({ amount: 'Amount is required' });
      return;
    }

    try {
      const result = distributionSchema.safeParse(sanitizedForm);

      if (!result.success) {
        const firstIssue = result.error.issues[0];
        if (firstIssue) {
          const field = firstIssue.path[0];
          if (field === 'recipient') {
            setFormErrors({ recipient: firstIssue.message });
          } else if (field === 'amount') {
            setFormErrors({ amount: firstIssue.message });
          } else {
            setFormErrors({ general: firstIssue.message });
          }
        } else {
          setFormErrors({ general: 'Unable to validate form input.' });
        }
        return;
      }

      const { recipient: safeRecipient, amount: rawAmount } = result.data;
      setRecipient(safeRecipient);
      setAmount(sanitizedForm.amount);
      setFormErrors({});
      pendingSubmissionRef.current = { recipient: safeRecipient, amount: sanitizedForm.amount };

      setIsLoading(true);
      await onConfirm(safeRecipient, rawAmount);
      onBack(); // Go back to supply page after successful distribution
    } catch (error) {
      secureLogger.warn('Amount parsing error', error);
      setFormErrors({ general: 'Unable to interpret the amount provided' });
    } finally {
      pendingSubmissionRef.current = null;
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isLoading || !pendingSubmissionRef.current) {
      return;
    }

    const expected = pendingSubmissionRef.current;
    if (recipient !== expected.recipient || amount !== expected.amount) {
      securityMonitor.logEvent('unauthorized_access', 'high', 'Distribute form mutated during submission', {
        context: 'distribute-tokens'
      });
      pendingSubmissionRef.current = null;
      setIsLoading(false);
      setFormErrors({
        general: 'Form data changed during submission. Please review and try again.'
      });
    }
  }, [amount, isLoading, recipient]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onBack();
    }
  };

  const formId = 'distributeTokensForm';

  return(
    <div className="developer-container">
      <div className="contacts-content developer-content developer-content--token-form developer-content--distribute-tokens token-form-page">
        <div className="token-form-layout">
          <div className="unified-page-header token-form-header">
            <h1>Distribute Tokens</h1>
            <p>Send tokens from the supply to a recipient address</p>
          </div>

          {/* Token Supply Summary */}
          {supplyState && (
            <div className="token-supply-summary-card">
              <div className="token-supply-summary">
                <div className="token-supply-summary-row">
                  <span className="token-supply-summary-label">Total Supply</span>
                  <span className="token-supply-summary-value">
                    {formatSupplyAmount(supplyState.total || 0n, supplyState.decimalPlaces, supplyState.fieldType)}
                  </span>
                </div>
                <div className="token-supply-summary-divider"></div>
                <div className="token-supply-summary-subrow">
                  <span className="token-supply-summary-sub-label">Distributed</span>
                  <span className="token-supply-summary-sub-value">
                    {(() => {
                      const total = supplyState.total || 0n;
                      const distributed = total - supplyState.unallocated;
                      const formattedDistributed = formatSupplyAmount(distributed, supplyState.decimalPlaces, supplyState.fieldType);
                      const distributedPercent = total > 0n
                        ? `${Number((distributed * 10000n) / total) / 100}%`
                        : '0%';
                      return`${formattedDistributed} (${distributedPercent})`;
                    })()}
                  </span>
                </div>
                <div className="token-supply-summary-subrow">
                  <span className="token-supply-summary-sub-label">Unallocated</span>
                  <span className="token-supply-summary-sub-value">
                    {(() => {
                      const total = supplyState.total || 0n;
                      const formattedUnallocated = formatSupplyAmount(supplyState.unallocated, supplyState.decimalPlaces, supplyState.fieldType);
                      const unallocatedPercent = total > 0n
                        ? `${Number((supplyState.unallocated * 10000n) / total) / 100}%`
                        : '0%';
                      return`${formattedUnallocated} (${unallocatedPercent})`;
                    })()}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="token-form-body">
            <form
              id={formId}
              onSubmit={handleSubmit}
              onKeyDown={handleKeyDown}
              className="developer-form token-form"
            >
              <div className="token-form-fields">
                <div className="token-field-section">
                  <div className="send-section-header">
                    <span className="token-field-label">Recipient Address</span>
                    <Button 
                      type="button" 
                      className="send-contacts-button" 
                      onClick={toggleContactMenu}
                      disabled={isLoading}
                      variant="surface"
                      size="compact"
                    >
                      <UserRoundPlus size={16} />
                      <span>Contacts</span>
                      <ChevronDown size={14} />
                    </Button>
                  </div>
                  <div className={`send-input-wrapper ${formErrors.recipient && !recipient.trim() ? 'input-error' : ''}`}>
                    <Input
                      type="text"
                      value={recipient}
                      onChange={(e) => {
                        const sanitizedValue = sanitizeAndReportInput(e.target.value, 'distribute-tokens.recipient', {
                          mode: 'address',
                          maxLength: 128
                        }).trim();
                        setRecipient(sanitizedValue);
                        setRecipientName(undefined); // Clear contact name when manually typing
                        setFormErrors((prev) => ({ ...prev, recipient: undefined, general: undefined }));
                      }}
                      className={`send-input ${formErrors.recipient ? 'input-error-text' : ''}`}
                      placeholder="Enter Keeta address here"
                      ref={recipientRef}
                      disabled={isLoading}
                      autoComplete="off"
                    />
                    {formErrors.recipient ? <p className="field-error">{formErrors.recipient}</p> : null}
                    {recipientName && (
                      <div className="send-recipient-name">
                        {recipientName}
                      </div>
                    )}
                  </div>
                </div>

                <div className="token-field-section">
                  {maxAmount && (
                    <div className="token-input-max-hint-section">
                      <span
                        className="token-input-max-hint clickable-max"
                        onClick={() => {
                          const maxUserAmount = formatSupplyAmount(maxAmount, decimals, supplyFieldType);
                          const sanitizedValue = sanitizeAmountValue(maxUserAmount);
                          setAmount(sanitizedValue);
                          setFormErrors((prev) => ({ ...prev, amount: undefined, general: undefined }));
                        }}
                      >
                        Maximum: {formatSupplyAmount(maxAmount, decimals, supplyFieldType)} {tokenSymbol}
                      </span>
                    </div>
                  )}

                  <div className="send-amount-input-container">
                    <Input
                      type="text"
                      value={amount}
                      onChange={(e) => {
                        const sanitizedValue = sanitizeAndReportInput(e.target.value, 'distribute-tokens.amount', {
                          mode: 'numeric',
                          maxLength: 64
                        })
                          .replace(/,/g, '')
                          .trim();
                        setAmount(sanitizedValue);
                        setFormErrors((prev) => ({ ...prev, amount: undefined, general: undefined }));
                      }}
                      className={`send-amount-input ${formErrors.amount ? 'input-error-text' : ''}`}
                      placeholder="0.00"
                      disabled={isLoading}
                      autoComplete="off"
                      inputMode="decimal"
                    />
                    <div className="send-token-selector">
                      <span className="send-token-symbol">{tokenSymbol}</span>
                    </div>
                  </div>

                  {formErrors.amount ? <p className="field-error">{formErrors.amount}</p> : null}
                  {formErrors.general ? <p className="field-error">{formErrors.general}</p> : null}

                  {maxAmount > 0n && (
                    <div className="token-percentage-buttons">
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(10)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        10%
                      </Button>
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(25)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        25%
                      </Button>
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(50)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        50%
                      </Button>
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(100)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        100%
                      </Button>
                    </div>
                  )}

                  <div className="token-field-hint">
                    <span className="token-field-hint-icon">ℹ</span>
                    Tokens will be sent from the unallocated supply to the recipient.
                  </div>
                </div>
              </div>
            </form>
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
                      ? 'Error'
                      : (displayFee ?? feeKta ?? '—')}
              </span>
            </div>
            <ActionButton
              type="submit"
              form={formId}
              label={isLoading ? 'Distributing...' : 'Confirm Distribution'}
              icon={isLoading ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              variant="primary"
              fullWidth
              disabled={
                isLoading ||
                !sanitizedRecipient ||
                !sanitizedAmount ||
                Boolean(formErrors.recipient) ||
                Boolean(formErrors.amount) ||
                Boolean(formErrors.general)
              }
            />
          </div>
        </div>

        {/* Contact Menu */}
        {isContactMenuOpen && (
          <div className="send-contacts-menu-backdrop" onClick={toggleContactMenu}>
            <div
              className="send-contacts-menu"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              ref={contactMenuRef}
            >
              <div className="send-contacts-menu-header">
                <h3 className="send-contacts-menu-title">Select Contact</h3>
                <Button 
                  type="button" 
                  className="send-contacts-menu-close" 
                  onClick={toggleContactMenu} 
                  aria-label="Close contact menu"
                  variant="ghost"
                  size="compact"
                >
                  <ArrowLeft size={16} />
                </Button>
              </div>
              <div className="send-contacts-menu-content">
                {isLoadingContacts ? (
                  <div className="send-contacts-loading">Loading contacts...</div>
                ) : (
                  <ul className="send-contacts-menu-list">
                    {/* Add Contact Row */}
                    <li>
                      <Button
                        type="button"
                        className="send-contacts-menu-item send-contacts-menu-item--add"
                        onClick={() => onNavigateToAddContact?.()}
                        variant="surface"
                      >
                        <div className="send-contacts-menu-avatar">
                          <Plus size={16} />
                        </div>
                        <div className="send-contacts-menu-info">
                          <span className="send-contacts-menu-name">Add a new contact</span>
                        </div>
                      </Button>
                    </li>
                    {/* Existing Contacts */}
                    {contacts.map((contact) => (
                      <li key={contact.address}>
                        <Button
                          type="button"
                          className="send-contacts-menu-item"
                          onClick={() => handleSelectContact(contact)}
                          variant="surface"
                        >
                          <div className="send-contacts-menu-avatar">
                            <UserRoundPlus size={16} />
                          </div>
                          <div className="send-contacts-menu-info">
                            <span className="send-contacts-menu-name">{contact.name}</span>
                            <span className="send-contacts-menu-address">{shortAddress(contact.address)}</span>
                          </div>
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
