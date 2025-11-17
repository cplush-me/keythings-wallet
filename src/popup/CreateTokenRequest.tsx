import { Globe, Loader2, ShieldCheck, Sparkles, Wallet, XCircle, Hash, Layers, Lock } from 'lucide-react';
import type { FC } from 'react';
import ActionButton from './components/ActionButton';
import type { ApprovalDecision } from '~/types/approvals';
import type { PendingCreateTokenRequest } from '~/types/dapp-requests';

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

const formatSupply = (value: string): string => {
  const cleaned = value.replace(/[^0-9]/g, '');
  if (cleaned.length === 0) {
    return value;
  }

  return cleaned.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
};

export type CreateTokenRequestProps = {
  request: PendingCreateTokenRequest;
  accountAddress: string | null;
  onDecision: (decision: ApprovalDecision) => void | Promise<void>;
  processingDecision: ApprovalDecision | null;
  isProcessing: boolean;
  errorMessage?: string | null;
  queueSize: number;
  queueIndex: number;
};

const CreateTokenRequest: FC<CreateTokenRequestProps> = ({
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

  const handleApprove = () => onDecision('approve');
  const handleReject = () => onDecision('reject');

  const displaySymbol = request.symbol && request.symbol.trim().length > 0 ? request.symbol : '—';
  const displaySupply = formatSupply(request.initialSupply);
  const accessLabel = request.accessMode === 'private' ? 'Private (restricted)' : 'Public (anyone can hold)';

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
            <Sparkles size={18} className="mr-2" />
            <span>Token creation request</span>
          </div>
        </div>
      </div>
      <div className="journey-stage">
        <div className="journey-panel journey-panel--current">
          <section className="journey-section connection-approval-section" aria-label="Approve token creation request">
            <div className="connection-approval-layout">
              <div className="connection-approval-content">
                <div className="journey-header">
                  <h2 className="journey-title">Review token creation</h2>
                  <p className="journey-subtitle">Confirm this token deployment initiated by {originHost}.</p>
                </div>
                <div className="connection-approval-card" role="group" aria-labelledby="token-details-heading">
                  <h3 id="token-details-heading" className="connection-approval-heading">
                    Token details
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
                      <Hash size={16} aria-hidden="true" />
                      <span>Name</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">{request.name}</span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <Layers size={16} aria-hidden="true" />
                      <span>Symbol</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">{displaySymbol}</span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <span>Decimals</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">{request.decimals}</span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <Sparkles size={16} aria-hidden="true" />
                      <span>Initial supply</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">{displaySupply}</span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <Lock size={16} aria-hidden="true" />
                      <span>Access</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">{accessLabel}</span>
                    </div>
                  </div>
                </div>
                <p className="connection-approval-footnote">
                  Only approve if you intend to deploy this token and understand that token creation consumes network fees.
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
                    label={approvePending ? 'Creating…' : 'Create token'}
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

export default CreateTokenRequest;

