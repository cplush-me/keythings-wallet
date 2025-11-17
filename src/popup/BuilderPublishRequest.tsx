import { Globe, Loader2, ShieldAlert, XCircle, Wallet, Send, ArrowDownToLine, Settings } from 'lucide-react';
import type { FC } from 'react';
import { useEffect, useMemo, useState } from 'react';

import ActionButton from './components/ActionButton';
import type { ApprovalDecision } from '~/types/approvals';
import type {
  BuilderSummaryWarning,
  BuilderTokenMetadata,
  BuilderTransferSummary,
  PendingBuilderPublishRequest,
} from '~/types/dapp-requests';
import { processTokenMetadata, useTokenService } from '~/lib/token-service';
import type { TokenMetadata } from '~/lib/keeta-provider';
import { getTokenIconFromMetadata, formatTokenAmountWithCommas } from '~/lib/keeta-amount-utils';
import { secureLogger } from '~/lib/secure-logger';

const extractHost = (origin: string): string => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
};

const extractPath = (pageUrl: string | null): string | null => {
  if (!pageUrl) {
    return null;
  }

  try {
    const url = new URL(pageUrl);
    const suffix = `${url.pathname}${url.search}${url.hash}`;
    return suffix.length > 0 ? suffix : null;
  } catch {
    return pageUrl;
  }
};

const summariseAddress = (address: string | null | undefined): { display: string; full?: string } => {
  if (!address) {
    return { display: 'Not connected' };
  }

  if (address.length <= 12) {
    return { display: address, full: address };
  }

  return {
    display: `${address.slice(0, 6)}…${address.slice(-4)}`,
    full: address,
  };
};

const truncateAddress = (address: string): { display: string; full: string } => {
  if (address.length <= 20) {
    return { display: address, full: address };
  }

  const prefix = address.startsWith('keeta_') ? 'keeta_' : '';
  const addressPart = address.startsWith('keeta_') ? address.slice(6) : address;
  
  if (addressPart.length <= 10) {
    return { display: address, full: address };
  }

  return {
    display: `${prefix}${addressPart.slice(0, 5)}...${addressPart.slice(-5)}`,
    full: address,
  };
};

const formatAmount = (amount: string, decimals: number, fieldType: 'decimalPlaces' | 'decimals' = 'decimals'): string => {
  try {
    const rawAmount = BigInt(amount);
    
    if (decimals === 0) {
      return rawAmount.toString();
    }

    if (fieldType === 'decimalPlaces') {
      // decimalPlaces: divide by 10^decimalPlaces
      // Example: 14896999999 with decimalPlaces=9 → 14.896999999
      const divisor = BigInt(10) ** BigInt(decimals);
      const quotient = rawAmount / divisor;
      const remainder = rawAmount % divisor;

      if (remainder === 0n) {
        return quotient.toString();
      }

      // Format with proper decimal places
      const remainderStr = remainder.toString().padStart(decimals, '0');
      const displayFractional = remainderStr.replace(/0+$/, '');

      if (displayFractional === '') {
        return quotient.toString();
      }

      return `${quotient}.${displayFractional}`;
    } else {
      // decimals: divide by 10^decimals
      const divisor = BigInt(10) ** BigInt(decimals);
      const quotient = rawAmount / divisor;
      const remainder = rawAmount % divisor;

      if (remainder === 0n) {
        return quotient.toString();
      }

      const remainderStr = remainder.toString().padStart(decimals, '0');
      const displayFractional = remainderStr.replace(/0+$/, '');

      if (displayFractional === '') {
        return quotient.toString();
      }

      return `${quotient}.${displayFractional}`;
    }
  } catch {
    return amount;
  }
};

type DisplayTokenInfo = {
  ticker: string;
  name: string;
  icon: string | null;
  decimals: number;
  fieldType: 'decimalPlaces' | 'decimals';
};

// Helper function to process token metadata for display
const processTokenForDisplay = async (
  tokenAddress: string | undefined,
  tokenMetadata: BuilderTokenMetadata | null,
  baseTokenAddress: string | undefined,
  getTokenMetadata?: (address: string) => Promise<TokenMetadata | null>
): Promise<DisplayTokenInfo | null> => {
  if (!tokenAddress && baseTokenAddress) {
    tokenAddress = baseTokenAddress;
  }
  if (!tokenAddress) {
    return null;
  }

  try {
    // Process token metadata using the same logic as Dashboard
    const processedData = await processTokenMetadata(
      tokenAddress,
      tokenMetadata?.fullMetadata ?? tokenMetadata?.metadata ?? undefined,
      null,
      baseTokenAddress,
      getTokenMetadata
    );

    // Get token icon if available
    const iconMetadata = tokenMetadata?.fullMetadata ?? tokenMetadata?.metadata ?? null;
    const icon = iconMetadata
      ? getTokenIconFromMetadata(iconMetadata)
      : null;

    return {
      ticker: processedData.ticker,
      name: processedData.name,
      icon: icon as string | null,
      decimals: processedData.decimals,
      fieldType: processedData.fieldType,
    };
  } catch (error) {
    secureLogger.warn('Failed to process token metadata', error);
    return null;
  }
};

// Removed unused helper to satisfy linting rules

export type BuilderPublishRequestProps = {
  request: PendingBuilderPublishRequest;
  accountAddress: string | null;
  onDecision: (decision: ApprovalDecision) => void | Promise<void>;
  processingDecision: ApprovalDecision | null;
  isProcessing: boolean;
  errorMessage?: string | null;
  queueSize: number;
  queueIndex: number;
};

const BuilderPublishRequest: FC<BuilderPublishRequestProps> = ({
  request,
  accountAddress,
  onDecision,
  processingDecision,
  isProcessing,
  errorMessage,
  queueSize,
  queueIndex,
}) => {
  const originHost = extractHost(request.origin);
  const pagePath = extractPath(request.pageUrl);
  const formattedAddress = summariseAddress(accountAddress);
  const approvePending = isProcessing && processingDecision === 'approve';
  const rejectPending = isProcessing && processingDecision === 'reject';
  const { baseTokenAddress, getTokenMetadata } = useTokenService();

  const transfers = useMemo<BuilderTransferSummary[]>(() => {
    if (request.summary.transfers.length > 0) {
      return request.summary.transfers;
    }

    const sendTransfers: BuilderTransferSummary[] = request.summary.sendOperations.map((op, index) => ({
      id: index,
      type: 'send',
      amount: op.amount,
      token: op.token,
      from: null,
      to: op.to,
      tokenMetadata: op.tokenMetadata ?? null,
    }));

    const receiveTransfers: BuilderTransferSummary[] = request.summary.receiveOperations.map((op, index) => ({
      id: request.summary.sendOperations.length + index,
      type: 'receive',
      amount: op.amount,
      token: op.token,
      from: op.from,
      to: op.to ?? null,
      tokenMetadata: op.tokenMetadata ?? null,
    }));

    return [...sendTransfers, ...receiveTransfers];
  }, [request.summary]);

  const [processedTokens, setProcessedTokens] = useState<Record<string, DisplayTokenInfo>>({});

  useEffect(() => {
    const processAllTokens = async () => {
      const tokenPromises: Array<Promise<[string, DisplayTokenInfo | null]>> = [];
      const seen = new Set<string>();

      transfers.forEach((transfer) => {
        if (transfer.token && !seen.has(transfer.token)) {
          seen.add(transfer.token);
          tokenPromises.push(
            processTokenForDisplay(transfer.token, transfer.tokenMetadata ?? null, baseTokenAddress, getTokenMetadata).then((result) => [transfer.token!, result]),
          );
        }
      });

      const feeToken = request.summary.networkFee?.token;
      const feeTargetToken = feeToken ?? baseTokenAddress;
      if (feeTargetToken && !seen.has(feeTargetToken)) {
        seen.add(feeTargetToken);
        tokenPromises.push(processTokenForDisplay(feeTargetToken, null, baseTokenAddress, getTokenMetadata).then((result) => [feeTargetToken, result]));
      }

      try {
        const results = await Promise.all(tokenPromises);
        const tokenMap: Record<string, DisplayTokenInfo> = {};
        results.forEach(([tokenAddress, tokenData]) => {
          if (tokenData) {
            tokenMap[tokenAddress] = tokenData;
          }
        });
        setProcessedTokens(tokenMap);
      } catch (error) {
        secureLogger.warn('Failed to process some token metadata', error);
      }
    };

    void processAllTokens();
  }, [request.summary, transfers, baseTokenAddress, getTokenMetadata]);

  const handleApprove = () => onDecision('approve');
  const handleReject = () => onDecision('reject');

  const networkFee = request.summary.networkFee;
  const warnings = request.summary.warnings;

  return (
    <div className="journey card card--full connection-approval">
      <div className="journey-navbar">
        <div className="journey-navbar-left">
          {queueSize > 1 ? (
            <div className="connection-approval-queue" aria-live="polite">
              <span>
                Request {queueIndex + 1} of {queueSize}
              </span>
            </div>
          ) : null}
        </div>
        <div className="journey-navbar-center" />
        <div className="journey-navbar-right">
          <div className="journey-navbar-title">
            <ShieldAlert size={18} className="mr-2" />
            <span>Transaction approval required</span>
          </div>
        </div>
      </div>
      <div className="journey-stage">
        <div className="journey-panel journey-panel--current">
          <section className="journey-section connection-approval-section" aria-label="Approve transaction request">
            <div className="connection-approval-layout">
              <div className="connection-approval-content">
                <div className="journey-header">
                  <h2 className="journey-title">Review transaction</h2>
                  <p className="journey-subtitle">Confirm this multi-operation transfer initiated by {originHost}.</p>
                </div>
                {warnings.length > 0 ? (
                  <div className="journey-validation-message journey-validation-message--warning" role="alert">
                    <ShieldAlert size={16} className="mr-2 inline" aria-hidden="true" />
                    <div className="inline-block">
                      {warnings.map((warning: BuilderSummaryWarning, index) => (
                        <div key={`${warning.code}-${index}`}>
                          {warning.message}
                          {warning.token ? ` (Token: ${truncateAddress(warning.token).display})` : ''}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="connection-approval-card" role="group" aria-labelledby="transaction-details-heading">
                  <h3 id="transaction-details-heading" className="connection-approval-heading">
                    Transaction details
                  </h3>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <Globe size={16} aria-hidden="true" />
                      <span>Website</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary" title={request.origin}>
                        {originHost}
                      </span>
                      {pagePath ? <span className="connection-approval-secondary">{pagePath}</span> : null}
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <Wallet size={16} aria-hidden="true" />
                      <span>Your wallet</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary" title={formattedAddress.full}>
                        {formattedAddress.display}
                      </span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <span>Total operations</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">{request.summary.totalOperations}</span>
                    </div>
                  </div>
                  {transfers.map((transfer, idx) => {
                    const icon = transfer.type === 'send' ? <Send size={16} /> : <ArrowDownToLine size={16} />;
                    const label = transfer.type === 'send' ? `Transfer #${idx + 1}` : `Deposit #${idx + 1}`;
                    const counterpartLabel = transfer.type === 'send' ? 'To' : 'From';
                    const counterpartAddress = transfer.type === 'send' ? transfer.to : transfer.from;
                    const counterpart = counterpartAddress ? truncateAddress(counterpartAddress) : null;
                    const tokenData = transfer.token ? processedTokens[transfer.token] : undefined;
                    const tokenTicker = tokenData?.ticker || 'Unknown';
                    const decimals = tokenData?.decimals ?? transfer.tokenMetadata?.decimals ?? 0;
                    const fieldType = (tokenData?.fieldType as 'decimalPlaces' | 'decimals' | undefined) ?? transfer.tokenMetadata?.fieldType ?? 'decimals';

                    return (
                      <div key={`transfer-${idx}`} className="connection-approval-row">
                        <div className="connection-approval-row__icon" aria-hidden="true">
                          {icon}
                        </div>
                        <div className="connection-approval-row__content">
                          <div className="connection-approval-row__title">{label}</div>
                          <div className="connection-approval-row__description">
                            {transfer.token ? (
                              <span>
                                {formatAmount(transfer.amount, decimals, fieldType)} {tokenTicker}
                              </span>
                            ) : (
                              <span>{transfer.amount}</span>
                            )}
                          </div>
                          <div className="connection-approval-row__details">
                            {counterpart ? (
                              <div className="connection-approval-row__detail">
                                <span className="connection-approval-row__label">{`${counterpartLabel}:`}</span>
                                <span title={counterpart.full}>{counterpart.display}</span>
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {request.summary.otherOperations.length > 0 && (
                    <div className="connection-approval-row">
                      <div className="connection-approval-row-label">
                        <Settings size={16} aria-hidden="true" />
                        <span>Other operations</span>
                      </div>
                      <div className="connection-approval-row-value">
                        <span className="connection-approval-primary">{request.summary.otherOperations.length}</span>
                      </div>
                    </div>
                  )}
                  {networkFee && (
                    <div className="connection-approval-row">
                      <div className="connection-approval-row-label">
                        <Globe size={16} aria-hidden="true" />
                        <span>Network fee</span>
                      </div>
                      <div className="connection-approval-row-value">
                        <span className="connection-approval-primary">
                          {(() => {
                            const feeToken = networkFee.token ?? baseTokenAddress;
                            const tokenData = feeToken ? processedTokens[feeToken] : undefined;
                            const decimals = tokenData?.decimals ?? networkFee.decimals ?? 0;
                            const fieldType = (tokenData?.fieldType as 'decimalPlaces' | 'decimals' | undefined) ?? networkFee.fieldType ?? 'decimals';
                            const ticker = tokenData?.ticker ?? networkFee.ticker ?? '';
                            let formatted = networkFee.formatted;
                            try {
                              formatted = formatTokenAmountWithCommas(BigInt(networkFee.amount), decimals, fieldType);
                            } catch {
                              formatted = networkFee.formatted;
                            }
                            return `${formatted} ${ticker}`.trim();
                          })()}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
                <p className="connection-approval-footnote">
                  Verify addresses and amounts before approving. Only proceed if you trust this website.
                </p>
              </div>
              <div className="connection-approval-footer">
                {errorMessage ? (
                  <div className="journey-validation-message journey-validation-message--error">{errorMessage}</div>
                ) : null}
                <div className="transaction-actions-row">
                  <ActionButton
                    label={rejectPending ? 'Rejecting…' : 'Reject'}
                    icon={rejectPending ? <Loader2 size={18} className="animate-spin" /> : <XCircle size={18} />}
                    variant="surface"
                    disabled={isProcessing}
                    onClick={handleReject}
                  />
                  <ActionButton
                    label={approvePending ? 'Approving…' : 'Approve Transaction'}
                    icon={approvePending ? <Loader2 size={18} className="animate-spin" /> : <ShieldAlert size={18} />}
                    variant="primary"
                    disabled={isProcessing}
                    onClick={handleApprove}
                  />
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

export default BuilderPublishRequest;

