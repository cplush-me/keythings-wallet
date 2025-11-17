import { Globe, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import type { FC } from 'react';
import type { ApprovalDecision } from '~/types/approvals';
import type { PendingSwitchNetworkRequest } from '~/types/dapp-requests';
import ActionButton from './components/ActionButton';
import { secureLogger } from '~/lib/secure-logger';

const NETWORK_LABELS: Record<'test' | 'main', string> = {
  test: 'Keeta Test Network',
  main: 'Keeta Main Network',
};

const formatOriginHost = (origin: string): string => {
  try {
    return new URL(origin).host;
  } catch {
    return origin;
  }
};

export type NetworkSwitchRequestProps = {
  request: PendingSwitchNetworkRequest;
  network: 'test' | 'main';
  accountAddress: string | null;
  onDecision: (decision: ApprovalDecision) => void | Promise<void>;
  processingDecision: ApprovalDecision | null;
  isProcessing: boolean;
  errorMessage?: string | null;
  queueSize: number;
  queueIndex: number;
};

const NetworkSwitchRequest: FC<NetworkSwitchRequestProps> = ({
  request,
  network,
  accountAddress,
  onDecision,
  processingDecision,
  isProcessing,
  errorMessage,
  queueSize,
  queueIndex,
}) => {
  const targetLabel = NETWORK_LABELS[request.network];
  const currentLabel = NETWORK_LABELS[network];
  const originHost = formatOriginHost(request.origin);

  const approvePending = isProcessing && processingDecision === 'approve';
  const rejectPending = isProcessing && processingDecision === 'reject';

  secureLogger.debug('[NetworkSwitchRequest] Rendering network switch prompt', {
    origin: request.origin,
    targetNetwork: request.network,
    chainId: request.chainId,
  });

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
            <ShieldCheck size={18} className="mr-2" />
            <span>Network switch request</span>
          </div>
        </div>
      </div>
      <div className="journey-stage">
        <div className="journey-panel journey-panel--current">
          <section className="journey-section connection-approval-section" aria-label="Approve network switch request">
            <div className="connection-approval-layout">
              <div className="connection-approval-content">
                <div className="journey-header">
                  <h2 className="journey-title">Switch network?</h2>
                  <p className="journey-subtitle">
                    Allow <span className="connection-approval-site">{originHost}</span> to switch the wallet from
                    <span className="ml-1 font-semibold">{currentLabel}</span> to
                    <span className="ml-1 font-semibold">{targetLabel}</span> (chain ID {request.chainId}).
                  </p>
                </div>
                <div className="connection-approval-card" role="group" aria-label="Network switch details">
                  <h3 className="connection-approval-heading">Switch details</h3>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <Globe size={16} aria-hidden="true" />
                      <span>Website</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary" title={request.origin}>
                        {originHost}
                      </span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <span>Current network</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">{currentLabel}</span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <span>Requested network</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">{targetLabel}</span>
                      <span className="connection-approval-secondary">Chain ID {request.chainId}</span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <span>Account</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">{accountAddress ?? 'Wallet locked'}</span>
                    </div>
                  </div>
                </div>
                <p className="connection-approval-footnote">
                  Approving changes the active network for all connected dapps. Only continue if you trust this website and expect
                  the switch.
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
                    onClick={() => onDecision('reject')}
                  />
                  <ActionButton
                    label={approvePending ? 'Approving…' : 'Approve'}
                    icon={approvePending ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />}
                    variant="primary"
                    disabled={isProcessing}
                    onClick={() => onDecision('approve')}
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

NetworkSwitchRequest.displayName = 'NetworkSwitchRequest';

export default NetworkSwitchRequest;
