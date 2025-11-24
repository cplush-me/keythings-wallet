import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Coffee } from 'lucide-react';
import { Button, Input } from '~/components/ui';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import ActionButton from './components/ActionButton';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import { secureLogger } from '~/lib/secure-logger';
import { parseDecimalStringToBigInt } from '~/lib/keeta-amount-utils';
import { warmupClient } from '~/lib/operation-fee-calculator';

export const KEYTHINGS_TIP_ADDRESS =
  'keeta_aab54c5hvzaam3d47sqk36p2nskzenlnyz5mbwehzqkv33emcphtcurc65fcw4a';

const QUICK_AMOUNTS = ['1', '10', '100'];

type BuyCoffeeProps = {
  onBack: () => void;
  onSubmitTip: (amount: string) => void;
  client?: KeetaNet.UserClient;
  baseTokenAddress?: string;
};

const formatAddress = (value: string): string =>
  value.length > 24 ? `${value.slice(0, 18)}…${value.slice(-6)}` : value;

const sanitizeAmount = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed) return '';

  const normalized = trimmed.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  if (!normalized) return '';

  const [whole, ...rest] = normalized.split('.');
  const combinedFractional = rest.join('');
  const safeWhole = (whole || '0').replace(/^0+(?=\d)/, '') || '0';
  if (combinedFractional.length === 0) {
    return safeWhole;
  }

  const safeFractional = combinedFractional.slice(0, 9);
  return `${safeWhole}.${safeFractional}`.replace(/\.$/, '');
};

export default function BuyCoffee({ onBack, onSubmitTip, client, baseTokenAddress: _baseTokenAddress }: BuyCoffeeProps) {
  const [selectedQuickAmount, setSelectedQuickAmount] = useState<string | null>(null);
  const [customAmount, setCustomAmount] = useState('');
  const [copied, setCopied] = useState(false);
  const copyTimeoutRef = useRef<number | null>(null);

  const selectedAmount = useMemo(() => {
    const custom = customAmount.trim();
    if (custom) {
      return custom;
    }
    return selectedQuickAmount ?? '';
  }, [customAmount, selectedQuickAmount]);

  const hasValidAmount = useMemo(() => {
    if (!selectedAmount) return false;
    const value = Number(selectedAmount);
    return Number.isFinite(value) && value > 0;
  }, [selectedAmount]);

  // Parse amount for fee calculation
  const amountBigInt = useMemo(() => {
    if (!selectedAmount) {
      return undefined;
    }

    try {
      return parseDecimalStringToBigInt(selectedAmount, 9, 'decimalPlaces');
    } catch (error) {
      secureLogger.warn('Failed to parse tip amount for fee calculation', error);
      return undefined;
    }
  }, [selectedAmount]);

  useEffect(() => {
    let cancelled = false;

    const prepareClient = async () => {
      if (!client) {
        return;
      }

      try {
        await warmupClient(client);
      } catch (error) {
        secureLogger.warn('BuyCoffee: warmupClient failed', error);
      }

      if (cancelled) {
        return;
      }
    };

    void prepareClient();

    return () => {
      cancelled = true;
    };
  }, [client]);

  const canQuoteFee = Boolean(
    client &&
    client.account &&
    amountBigInt !== undefined,
  );

  const { feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
    client,
    operation: 'send',
    amount: amountBigInt,
    recipient: KEYTHINGS_TIP_ADDRESS,
    enabled: canQuoteFee,
    requireTokenAccount: false,
    requireSigner: false,
  });

  useEffect(() => {
    if (feeError) {
      secureLogger.debug('Tip fee quote failed');
    }
  }, [feeError]);

  const handleQuickAmountClick = (amount: string) => {
    setSelectedQuickAmount(amount);
    setCustomAmount('');
  };

  const handleCustomAmountChange: React.ChangeEventHandler<HTMLInputElement> = (event) => {
    const sanitized = sanitizeAmount(event.target.value);
    setCustomAmount(sanitized);
    setSelectedQuickAmount(null);
  };

  const handleSubmit = () => {
    if (!hasValidAmount) return;
    onSubmitTip(selectedAmount);
  };

  const handleCopyAddress = async () => {
    try {
      await copyTextToClipboardSecure(KEYTHINGS_TIP_ADDRESS);
      setCopied(true);
      if (copyTimeoutRef.current) {
        window.clearTimeout(copyTimeoutRef.current);
      }
      copyTimeoutRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimeoutRef.current = null;
      }, 2000);
    } catch (error) {
      secureLogger.warn('Failed to copy tip address', error);
    }
  };

  useEffect(
    () => () => {
      if (copyTimeoutRef.current) {
        window.clearTimeout(copyTimeoutRef.current);
        copyTimeoutRef.current = null;
      }
    },
    [],
  );

  const formId = 'tip-form';

  return (
    <div className="contacts-page tip-page token-form-page">
      <div className="contacts-navbar tip-navbar">
        <div className="contacts-navbar-left">
          <button type="button" className="back-chip" onClick={onBack}>
            <ArrowLeft size={14} />
            <span>Back</span>
          </button>
        </div>
        <div className="contacts-navbar-center" />
        <div className="contacts-navbar-right">
          <div className="contacts-navbar-title">
            <Coffee size={16} />
            <span>Send a tip</span>
          </div>
        </div>
      </div>

      <div className="contacts-content tip-content">
        <div className="token-form-layout">
          <div className="unified-page-header token-form-header">
            <h1>Send a tip</h1>
            <p>Support keythings.xyz with a quick KTA tip</p>
          </div>

          <div className="token-form-body">
            <form id={formId} className="token-form" onSubmit={(e) => { e.preventDefault(); handleSubmit(); }}>
              <div className="token-form-fields">
                <div className="token-field-section">
                  <h3 id="tip-recipient-heading" className="send-section-title">
                    Tip recipient
                  </h3>
                  <div className="tip-recipient-card">
                    <div className="tip-recipient-avatar">
                      <Coffee size={20} />
                    </div>
                    <div className="tip-recipient-details">
                      <span className="tip-recipient-name">keythings.xyz</span>
                      <Button type="button" className="tip-recipient-address" onClick={handleCopyAddress} variant="surface" size="compact">
                        {formatAddress(KEYTHINGS_TIP_ADDRESS)}
                      </Button>
                    </div>
                    <div className="tip-recipient-copy" aria-live="polite">
                      {copied ? 'Copied!' : 'Tap to copy'}
                    </div>
                  </div>
                </div>

                <div className="token-field-section">
                  <h3 id="tip-quick-amounts-heading" className="send-section-title">
                    Quick amounts
                  </h3>
                  <div className="tip-quick-amounts">
                    {QUICK_AMOUNTS.map((amount) => {
                      const isActive = selectedQuickAmount === amount && !customAmount;
                      return (
                        <Button
                          key={amount}
                          type="button"
                          className={`tip-quick-amount${isActive ? ' tip-quick-amount--active' : ''}`}
                          onClick={() => handleQuickAmountClick(amount)}
                          variant="surface"
                          size="compact"
                        >
                          {amount} KTA
                        </Button>
                      );
                    })}
                  </div>
                </div>

                <div className="token-field-section">
                  <h3 id="tip-custom-amount-heading" className="send-section-title">
                    Custom amount
                  </h3>
                  <div className="tip-input-wrapper">
                    <Input
                      type="text"
                      inputMode="decimal"
                      pattern="[0-9]*[.,]?[0-9]*"
                      placeholder="Enter custom amount"
                      className="tip-input"
                      value={customAmount}
                      onChange={handleCustomAmountChange}
                    />
                    <span className="tip-input-suffix">KTA</span>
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
                  ? 'Add amount to see fee'
                  : feeLoading
                    ? <span className="btn-spinner" role="status" aria-label="Calculating fee" />
                    : feeError
                      ? '—'
                      : (feeKta ?? '—')}
              </span>
            </div>
            <ActionButton
              type="submit"
              form={formId}
              label={`Tip ${selectedAmount || '0'} KTA`}
              icon={<Coffee size={18} />}
              variant="primary"
              fullWidth
              disabled={!hasValidAmount}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
