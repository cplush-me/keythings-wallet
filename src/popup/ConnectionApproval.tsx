import { useMemo, useState, useEffect, type FC } from 'react';
import { Globe, Loader2, ShieldCheck, Wallet, XCircle, Link, User } from 'lucide-react';
import ActionButton from './components/ActionButton';
import type { PendingOriginApproval, ApprovalDecision } from '~/types/approvals';
import { getActiveWalletName } from '~/lib/wallet-info';
import { secureLogger } from '~/lib/secure-logger';

const NETWORK_LABELS: Record<'test' | 'main', string> = {
  test: 'Keeta Test Network',
  main: 'Keeta Main Network',
};

const formatAddress = (address: string | null | undefined): { display: string; full?: string } => {
  if (!address) {
    return { display: 'No wallet selected' };
  }

  if (address.length <= 12) {
    return { display: address, full: address };
  }

  return {
    display: `keeta…${address.slice(-5)}`,
    full: address,
  };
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

export type ConnectionApprovalProps = {
  approval: PendingOriginApproval;
  network: 'test' | 'main';
  accountAddress: string | null;
  onDecision: (decision: ApprovalDecision) => void | Promise<void>;
  processingDecision: ApprovalDecision | null;
  isProcessing: boolean;
  errorMessage?: string | null;
  queueSize: number;
  queueIndex: number;
};

const ConnectionApproval: FC<ConnectionApprovalProps> = ({
  approval,
  network,
  accountAddress,
  onDecision,
  processingDecision,
  isProcessing,
  errorMessage,
  queueSize,
  queueIndex,
}) => {
  const [walletName, setWalletName] = useState('Account 1');
  const originHost = useMemo(() => extractHost(approval.origin), [approval.origin]);
  const pagePath = useMemo(() => extractPath(approval.pageUrl), [approval.pageUrl]);
  const formattedAddress = useMemo(() => formatAddress(accountAddress), [accountAddress]);
  const networkLabel = NETWORK_LABELS[network];

  // Load wallet name from storage
  useEffect(() => {
    let mounted = true;
    const loadWalletName = async () => {
      try {
        const name = await getActiveWalletName();
        if (mounted) {
          setWalletName(name);
        }
      } catch (error) {
        secureLogger.warn('Failed to load wallet name:', error);
      }
    };

    void loadWalletName();
    return () => {
      mounted = false;
    };
  }, []);

  const handleApprove = () => onDecision('approve');
  const handleReject = () => onDecision('reject');

  const approvePending = isProcessing && processingDecision === 'approve';
  const rejectPending = isProcessing && processingDecision === 'reject';

  const requestedCapabilities = new Set(approval.requestedCapabilities ?? []);
  const includesTransact = requestedCapabilities.has('transact');
  const includesNetwork = requestedCapabilities.has('network');

  // Debug logging
  secureLogger.debug('[ConnectionApproval] Debug info:', {
    requestedCapabilities: approval.requestedCapabilities,
    includesTransact,
    includesNetwork,
    approvalReason: approval.reason
  });

  const approvalSummary = (() => {
    if (includesTransact && includesNetwork) {
      return (
        <>
          Allow <span className="connection-approval-site">{originHost}</span> to send transactions, switch networks, and view
          your wallet data.
        </>
      );
    }
    if (includesTransact) {
      return (
        <>
          Allow <span className="connection-approval-site">{originHost}</span> to send transactions and view your wallet data.
        </>
      );
    }
    if (includesNetwork) {
      return (
        <>
          Allow <span className="connection-approval-site">{originHost}</span> to request network changes and view your wallet
          data.
        </>
      );
    }
    return (
      <>
        Allow <span className="connection-approval-site">{originHost}</span> to view your wallet data.
      </>
    );
  })();

  const approvalFootnote = (() => {
    if (includesTransact && includesNetwork) {
      return (
        <>
          Approving grants this site transaction access, network switching, and read-only visibility. Only continue if you trust
          this website.
        </>
      );
    }
    if (includesTransact) {
      return (
        <>
          Approving grants this site read and transaction access to your wallet. Only continue if you trust this website.
        </>
      );
    }
    if (includesNetwork) {
      return (
        <>
          Approving lets this site request network switches and view your wallet address. Only continue if you trust this
          website.
        </>
      );
    }
    return (
      <>
        Approving grants this site read-only access to your wallet address. Only continue if you trust this website.
      </>
    );
  })();

  return (
    <div className="journey card card--full connection-approval">
      <div className="journey-navbar">
        <div className="journey-navbar-left" />
        <div className="journey-navbar-center" />
        <div className="journey-navbar-right">
          <div className="journey-navbar-title">
            <Link size={18} className="mr-2" />
            <span>Connection request</span>
          </div>
          {queueSize > 1 ? (
            <div className="connection-approval-queue" aria-live="polite">
              <span>
                Request {queueIndex + 1} of {queueSize}
              </span>
            </div>
          ) : null}
        </div>
      </div>
      <div className="journey-stage">
        <div className="journey-panel journey-panel--current">
          <section className="journey-section connection-approval-section" aria-label="Approve website connection request">
            <div className="connection-approval-layout">
              <div className="connection-approval-content">
                <div className="journey-header">
                  <h2 className="journey-title">
                    Approve connection?
                  </h2>
                  <p className="journey-subtitle">{approvalSummary}</p>
                </div>
                <div className="connection-approval-card" role="group" aria-labelledby="connection-details-heading">
                  <h3 id="connection-details-heading" className="connection-approval-heading">
                    Connection Details
                  </h3>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <Globe size={16} aria-hidden="true" />
                      <span>Website</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary" title={approval.origin}>
                        {originHost}
                      </span>
                      {pagePath ? <span className="connection-approval-secondary">{pagePath}</span> : null}
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <Wallet size={16} aria-hidden="true" />
                      <span>Your Wallet</span>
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
                      <User size={16} aria-hidden="true" />
                      <span>Wallet Name</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">{walletName}</span>
                    </div>
                  </div>
                </div>
                <p className="connection-approval-footnote">{approvalFootnote}</p>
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
                    label={approvePending ? 'Approving…' : 'Approve'}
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

export default ConnectionApproval;
