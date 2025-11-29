import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Flame, Loader2 } from 'lucide-react';
import { Button, Input } from '~/components/ui';
import ActionButton from './ActionButton';
import { formatSupplyAmount } from '~/lib/token-supply';
import type { TokenFieldType } from '~/types/token';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import type * as KeetaNet from '@keetanetwork/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';

interface BurnTokensPageProps {
  selectedToken: {
    address: string;
    name?: string;
    ticker?: string;
    decimalPlaces?: number;
    fieldType?: TokenFieldType;
  };
  supplyState: {
    total: bigint;
    unallocated: bigint;
    decimalPlaces: number;
    fieldType: TokenFieldType;
  } | null;
  client?: KeetaNet.UserClient;
  onBack: () => void;
  onConfirm: (amount: bigint) => Promise<void>;
}

export const BurnTokensPage: React.FC<BurnTokensPageProps> = ({
  selectedToken,
  supplyState,
  client,
  onBack,
  onConfirm
}) => {
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedTokenAddress = selectedToken?.address;


  const decimals = supplyState?.decimalPlaces || selectedToken?.decimalPlaces || 8;
  
  // Parse amount for fee calculation
  const amountBigInt = useMemo(() => {
    if (!amount) return undefined;
    
    const userAmount = parseFloat(amount);
    if (isNaN(userAmount) || userAmount <= 0) return undefined;
    
    // Convert to the smallest unit by multiplying by 10^decimals
    const decimalMultiplier = BigInt(10) ** BigInt(decimals);
    const parsed = BigInt(Math.floor(userAmount * Number(decimalMultiplier)));
    
    
    return parsed;
  }, [amount, decimals]);
  
  const { feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
    client,
    operation: 'burn',
    tokenAddress: selectedTokenAddress,
    amount: amountBigInt
  });
  const maxAmount = supplyState?.unallocated || 0n;
  const fieldType: TokenFieldType = supplyState?.fieldType ?? selectedToken?.fieldType ?? 'decimalPlaces';
  const tokenSymbol = selectedToken?.ticker?.toString() || 'tokens';
  const _tokenName = selectedToken?.name || tokenSymbol.toUpperCase();
  const tokenAddress = selectedToken?.address;
  const _shortAddress = tokenAddress
    ? `${tokenAddress.slice(0, 8)}…${tokenAddress.slice(-6)}`
    : '';

  useEffect(() => {
    setAmount('');
    setError('');
    setIsLoading(false);
    // Focus the input when the page loads
    setTimeout(() => inputRef.current?.focus(), 100);
  }, []);

  const handlePercentageClick = (percentage: number) => {
    if (maxAmount === 0n) return;
    
    const decimalMultiplier = BigInt(10) ** BigInt(decimals);
    const percentageAmount = (maxAmount * BigInt(percentage)) / 100n;
    const userAmount = Number(percentageAmount) / Number(decimalMultiplier);
    
    setAmount(userAmount.toString());
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Parse the user input as a decimal number
    const userAmount = parseFloat(amount);
    if (isNaN(userAmount) || userAmount <= 0) {
      setError('Amount must be greater than 0');
      return;
    }

    // Convert to the smallest unit by multiplying by 10^decimals
    const decimalMultiplier = BigInt(10) ** BigInt(decimals);
    const rawAmount = BigInt(Math.floor(userAmount * Number(decimalMultiplier)));
    
    if (rawAmount <= 0n) {
      setError('Amount must be greater than 0');
      return;
    }

    if (maxAmount && rawAmount > maxAmount) {
      // Convert maxAmount back to user-friendly format for error message
      const maxUserAmount = Number(maxAmount) / Number(decimalMultiplier);
      setError(`Amount cannot exceed ${maxUserAmount.toFixed(decimals)} ${tokenSymbol}`);
      return;
    }

    setIsLoading(true);
    try {
      await onConfirm(rawAmount);
      onBack(); // Go back to supply page after successful burn
    } catch (err) {
      // Error is already handled by the parent component's alert
      secureLogger.error('Burn operation error:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onBack();
    }
  };

  const formId = 'burnTokensForm';

  return(
    <div className="developer-container">
      <div className="contacts-content developer-content developer-content--token-form developer-content--burn-tokens token-form-page">
        <div className="token-form-layout">
          <div className="unified-page-header token-form-header">
            <h1>Burn Tokens</h1>
            <p>Permanently destroy tokens from the supply</p>
          </div>

          {/* Token Supply Summary */}
          {supplyState && (
            <div className="token-supply-summary-card">
              <div className="token-supply-summary">
                <div className="token-supply-summary-row">
                  <span className="token-supply-summary-label">Total Supply</span>
                  <span className="token-supply-summary-value">
                    {(() => {
                      const s = supplyState;
                      if (!s) return'0';
                      return formatSupplyAmount(s.total || 0n, s.decimalPlaces, s.fieldType);
                    })()}
                  </span>
                </div>
                <div className="token-supply-summary-divider"></div>
                <div className="token-supply-summary-subrow">
                  <span className="token-supply-summary-sub-label">Distributed</span>
                  <span className="token-supply-summary-sub-value">
                    {(() => {
                      const s = supplyState;
                      if (!s) return'0';
                      const total = s.total || 0n;
                      const distributed = total - s.unallocated;
                      const formattedDistributed = formatSupplyAmount(distributed, s.decimalPlaces, s.fieldType);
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
                      const s = supplyState;
                      if (!s) return'0';
                      const total = s.total || 0n;
                      const formattedUnallocated = formatSupplyAmount(s.unallocated, s.decimalPlaces, s.fieldType);
                      const unallocatedPercent = total > 0n
                        ? `${Number((s.unallocated * 10000n) / total) / 100}%`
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
                  {maxAmount && (
                    <div className="token-input-max-hint-section">
                      <span
                        className="token-input-max-hint clickable-max"
                        onClick={() => {
                          const maxUserAmount = Number(maxAmount) / Number(BigInt(10) ** BigInt(decimals));
                          setAmount(maxUserAmount.toString());
                          setError('');
                        }}
                      >
                        Maximum: {formatSupplyAmount(maxAmount, decimals, fieldType)} {tokenSymbol}
                      </span>
                    </div>
                  )}

                  <div className="send-amount-input-container">
                    <Input
                      type="text"
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        setError('');
                      }}
                      className={`send-amount-input ${error ? 'input-error-text' : ''}`}
                      placeholder="0.00"
                      ref={inputRef}
                      disabled={isLoading}
                      autoComplete="off"
                      inputMode="decimal"
                    />
                    <div className="send-token-selector">
                      <span className="send-token-symbol">{tokenSymbol}</span>
                    </div>
                  </div>

                  {error && <p className="field-error">{error}</p>}

                  {maxAmount > 0n && (
                    <div className="token-percentage-buttons">
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(10)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        -10%
                      </Button>
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(25)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        -25%
                      </Button>
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(50)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        -50%
                      </Button>
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(100)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        -100%
                      </Button>
                    </div>
                  )}

                  <div className="token-field-hint">
                    <span className="token-field-hint-icon">ℹ</span>
                    Tokens will be permanently destroyed and removed from the supply.
                  </div>
                </div>
              </div>
            </form>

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
                        : (feeKta ?? '—')}
                </span>
              </div>
              <ActionButton
                type="submit"
                form={formId}
                label={isLoading ? 'Burning...' : 'Confirm Burn'}
                icon={isLoading ? <Loader2 size={16} className="animate-spin" /> : <Flame size={16} />}
                variant="danger"
                fullWidth
                disabled={isLoading || !!error || !amount}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
