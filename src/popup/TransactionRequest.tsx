import { Globe, Loader2, ShieldCheck, XCircle, Wallet, Send, Info, CreditCard } from 'lucide-react';
import type { FC } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useTokenService, processTokenMetadata, type TokenFieldType } from '~/lib/token-service';
import { formatTokenAmountWithCommas } from '~/lib/keeta-amount-utils';
import ActionButton from './components/ActionButton';
import type { ApprovalDecision } from '~/types/approvals';
import type { PendingTransactionRequest } from '~/types/dapp-requests';

const NETWORK_LABELS: Record<'test' | 'main', string> = {
  test: 'Keeta Test Network',
  main: 'Keeta Main Network'
};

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
    return{ display: 'Not connected' };
  }

  if (address.length <= 12) {
    return{ display: address, full: address };
  }

  return{
    display: `${address.slice(0, 6)}…${address.slice(-4)}`,
    full: address
  };
};

const truncateSendToAddress = (address: string): { display: string; full: string } => {
  if (address.length <= 20) {
    return{ display: address, full: address };
  }

  // Format: keeta_(first5 chars)...(last5 chars)
  const prefix = address.startsWith('keeta_') ? 'keeta_' : '';
  const addressPart = address.startsWith('keeta_') ? address.slice(6) : address;
  
  if (addressPart.length <= 10) {
    return{ display: address, full: address };
  }

  return{
    display: `${prefix}${addressPart.slice(0, 5)}...${addressPart.slice(-5)}`,
    full: address
  };
};

const formatAmountForDisplay = (amount: string): string => {
  // If it's already a decimal number, return as is
  if (/^\d+(\.\d+)?$/.test(amount)) {
    return amount;
  }
  
  // If it's a hex number, convert to decimal (no scaling assumptions)
  if (amount.startsWith('0x') || amount.startsWith('0X')) {
    try {
      const bigIntAmount = BigInt(amount);
      return bigIntAmount.toString();
    } catch {
      return amount; // Return original if conversion fails
    }
  }
  
  return amount;
};

export type TransactionRequestProps = {
  request: PendingTransactionRequest;
  network: 'test' | 'main';
  accountAddress: string | null;
  onDecision: (decision: ApprovalDecision) => void | Promise<void>;
  processingDecision: ApprovalDecision | null;
  isProcessing: boolean;
  errorMessage?: string | null;
  queueSize: number;
  queueIndex: number;
};

const TransactionRequest: FC<TransactionRequestProps> = ({
  request,
  network,
  accountAddress,
  onDecision,
  processingDecision,
  isProcessing,
  errorMessage,
  queueSize,
  queueIndex
}) => {
  const { transaction } = request;
  const { baseTokenAddress, getTokenMetadata } = useTokenService();
  const [baseTokenInfo, setBaseTokenInfo] = useState<{ decimalPlaces: number; fieldType: TokenFieldType; ticker: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!baseTokenAddress) {
        setBaseTokenInfo(null);
        return;
      }
      try {
        const processed = await processTokenMetadata(baseTokenAddress, undefined, undefined, baseTokenAddress, getTokenMetadata);
        if (!cancelled) {
          setBaseTokenInfo({ decimalPlaces: processed.decimalPlaces, fieldType: processed.fieldType, ticker: processed.ticker });
        }
      } catch {
        if (!cancelled) setBaseTokenInfo(null);
      }
    };
    void load();
    return() => {
      cancelled = true;
    };
  }, [baseTokenAddress, getTokenMetadata]);
  
  const originHost = extractHost(request.origin);
  const pagePath = extractPath(request.pageUrl);
  const formattedAddress = summariseAddress(accountAddress);
  const networkLabel = NETWORK_LABELS[network];
  const truncatedSendTo = truncateSendToAddress(transaction.to);

  const approvePending = isProcessing && processingDecision === 'approve';
  const rejectPending = isProcessing && processingDecision === 'reject';

  const handleApprove = () => onDecision('approve');
  const handleReject = () => onDecision('reject');

  const formattedFee = useMemo(() => {
    const gas = transaction.gasLimit;
    if (!gas) return null;
    try {
      const raw = BigInt(gas);
      const decimals = baseTokenInfo?.decimalPlaces ?? 0;
      const fieldType: TokenFieldType = baseTokenInfo?.fieldType ?? 'decimalPlaces';
      const ticker = baseTokenInfo?.ticker ?? '';
      const formatted = formatTokenAmountWithCommas(raw, decimals, fieldType);
      return`${formatted} ${ticker}`.trim();
    } catch {
      return String(gas);
    }
  }, [transaction.gasLimit, baseTokenInfo]);

  return(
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
            <CreditCard size={18} className="mr-2" />
            <span>Transaction request</span>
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
                  <p className="journey-subtitle">Confirm this transfer initiated by {originHost}.</p>
                </div>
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
                      <span className="connection-approval-secondary">{networkLabel}</span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <Send size={16} aria-hidden="true" />
                      <span>Send to</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary" title={truncatedSendTo.full}>
                        {truncatedSendTo.display}
                      </span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <span>Amount</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">
                        {formatAmountForDisplay(transaction.amount)} {transaction.token || 'KTA'}
                      </span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <span>Transaction fees</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">
                        {formattedFee ?? '—'}
                      </span>
                    </div>
                  </div>
                  {transaction.token ? (
                    <div className="connection-approval-row">
                      <div className="connection-approval-row-label">
                        <Info size={16} aria-hidden="true" />
                        <span>Token</span>
                      </div>
                      <div className="connection-approval-row-value">
                        <span className="connection-approval-primary" title={transaction.token}>
                          {transaction.token}
                        </span>
                      </div>
                    </div>
                  ) : null}
                  {transaction.data ? (
                    <div className="connection-approval-row">
                      <div className="connection-approval-row-label">
                        <Info size={16} aria-hidden="true" />
                        <span>Data</span>
                      </div>
                      <div className="connection-approval-row-value">
                        <span className="connection-approval-primary" title={transaction.data}>
                          {transaction.data}
                        </span>
                      </div>
                    </div>
                  ) : null}
                  {transaction.gasLimit ? (
                    <div className="connection-approval-row">
                      <div className="connection-approval-row-label">
                        <Info size={16} aria-hidden="true" />
                        <span>Gas limit</span>
                      </div>
                      <div className="connection-approval-row-value">
                        <span className="connection-approval-primary">{transaction.gasLimit}</span>
                      </div>
                    </div>
                  ) : null}
                  {transaction.nonce ? (
                    <div className="connection-approval-row">
                      <div className="connection-approval-row-label">
                        <Info size={16} aria-hidden="true" />
                        <span>Nonce</span>
                      </div>
                      <div className="connection-approval-row-value">
                        <span className="connection-approval-primary">{transaction.nonce}</span>
                      </div>
                    </div>
                  ) : null}
                </div>
                <p className="connection-approval-footnote">
                  Always verify the destination address and amount before approving a transaction. Only continue if you trust
                  this website.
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
                    label={approvePending ? 'Signing…' : 'Sign Transaction'}
                    icon={approvePending ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />}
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

export default TransactionRequest;

