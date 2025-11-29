import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Plus, Loader2 } from 'lucide-react';
import { Button, Input } from '~/components/ui';
import ActionButton from './ActionButton';
import { formatSupplyAmount } from '~/lib/token-supply';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import type * as KeetaNet from '@keetanetwork/keetanet-client';
import type { TokenFieldType } from '~/types/token';
import { secureLogger } from '~/lib/secure-logger';

interface MintTokensPageProps {
  selectedToken: {
    address: string;
    ticker?: string;
    decimalPlaces?: number;
  };
  supplyState: {
    total: bigint;
    unallocated: bigint;
    decimalPlaces: number;
    fieldType: string;
  } | null;
  client?: KeetaNet.UserClient;
  onBack: () => void;
  onConfirm: (amount: bigint) => Promise<void>;
}

export const MintTokensPage: React.FC<MintTokensPageProps> = ({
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
  const tokenSymbol = selectedToken?.ticker?.toString() || 'tokens';
  const totalSupply = supplyState?.total || 0n;

  // Parse amount for fee calculation
  const amountBigInt = useMemo(() => {
    if (!amount) return undefined;
    
    const userAmount = parseFloat(amount);
    if (isNaN(userAmount) || userAmount <= 0) return undefined;
    
    // Convert to the smallest unit by multiplying by 10^decimals
    const decimalMultiplier = BigInt(10) ** BigInt(decimals);
    return BigInt(Math.floor(userAmount * Number(decimalMultiplier)));
  }, [amount, decimals]);
  
  const { feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
    client,
    operation: 'mint',
    tokenAddress: selectedTokenAddress,
    amount: amountBigInt
  });

  const handlePercentageClick = (percentage: number) => {
    if (totalSupply === 0n) return;
    
    const decimalMultiplier = BigInt(10) ** BigInt(decimals);
    const percentageAmount = (totalSupply * BigInt(percentage)) / 100n;
    const userAmount = Number(percentageAmount) / Number(decimalMultiplier);
    
    setAmount(userAmount.toString());
    setError('');
  };

  useEffect(() => {
    setAmount('');
    setError('');
    setIsLoading(false);
    // Focus the input when the page loads
    setTimeout(() => inputRef.current?.focus(), 100);
  }, []);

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

    setIsLoading(true);
    try {
      await onConfirm(rawAmount);
      onBack(); // Go back to supply page after successful mint
    } catch (err) {
      // Error is already handled by the parent component's alert
      secureLogger.error('Mint operation error:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onBack();
    }
  };

  const formId = 'mintTokensForm';

  return(
    <div className="developer-container">
      <div className="contacts-content developer-content developer-content--token-form developer-content--mint-tokens token-form-page">
        <div className="token-form-layout">
          <div className="unified-page-header token-form-header">
            <h1>Mint Tokens</h1>
            <p>Create new tokens and add them to the supply</p>
          </div>

          {/* Token Supply Summary */}
          {supplyState && (
            <div className="token-supply-summary-card">
              <div className="token-supply-summary">
                <div className="token-supply-summary-row">
                  <span className="token-supply-summary-label">Total Supply</span>
                  <span className="token-supply-summary-value">
                    {formatSupplyAmount(supplyState.total, supplyState.decimalPlaces, supplyState.fieldType as TokenFieldType)}
                  </span>
                </div>
                <div className="token-supply-summary-divider"></div>
                <div className="token-supply-summary-subrow">
                  <span className="token-supply-summary-sub-label">Distributed</span>
                  <span className="token-supply-summary-sub-value">
                    {(() => {
                      const distributed = supplyState.total - (supplyState.unallocated || 0n);
                      const formattedDistributed = formatSupplyAmount(distributed, supplyState.decimalPlaces, supplyState.fieldType as TokenFieldType);
                      const distributedPercent = supplyState.total > 0n
                        ? `${Number((distributed * 10000n) / supplyState.total) / 100}%`
                        : '0%';
                      return`${formattedDistributed} (${distributedPercent})`;
                    })()}
                  </span>
                </div>
                <div className="token-supply-summary-subrow">
                  <span className="token-supply-summary-sub-label">Unallocated</span>
                  <span className="token-supply-summary-sub-value">
                    {(() => {
                      const unallocated = supplyState.unallocated || 0n;
                      const formattedUnallocated = formatSupplyAmount(unallocated, supplyState.decimalPlaces, supplyState.fieldType as TokenFieldType);
                      const unallocatedPercent = supplyState.total > 0n
                        ? `${Number((unallocated * 10000n) / supplyState.total) / 100}%`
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
                  {totalSupply > 0n && (
                    <div className="token-input-max-hint-section">
                      <span className="token-input-max-hint">
                        Current: {formatSupplyAmount(totalSupply, decimals, 'decimalPlaces')} {tokenSymbol}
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

                  {totalSupply > 0n && (
                    <div className="token-percentage-buttons">
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(10)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        +10%
                      </Button>
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(33)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        +33%
                      </Button>
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(50)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        +50%
                      </Button>
                      <Button
                        type="button"
                        onClick={() => handlePercentageClick(100)}
                        className="token-percentage-btn"
                        variant="surface"
                        size="compact"
                      >
                        +100%
                      </Button>
                    </div>
                  )}

                  <div className="token-field-hint">
                    <span className="token-field-hint-icon">ℹ</span>
                    New tokens will be added to your token account balance.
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
                      : (feeKta ?? '—')}
              </span>
            </div>
            <ActionButton
              type="submit"
              form={formId}
              label={isLoading ? 'Minting...' : 'Confirm Mint'}
              icon={isLoading ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
              variant="primary"
              fullWidth
              disabled={isLoading || !!error || !amount}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
