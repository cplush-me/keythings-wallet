import { Database, FileText, Globe, Loader2, ShieldCheck, Wallet, XCircle } from 'lucide-react';
import type { FC } from 'react';

import ActionButton from './components/ActionButton';
import type { ApprovalDecision } from '~/types/approvals';
import type { PendingCreateStorageAccountRequest } from '~/types/dapp-requests';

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

const normalisePermissions = (permissions: string[]): string[] =>
  permissions.map((permission) => permission.replace(/^STORAGE_/, '').replace(/_/g, ' ').toLowerCase());

export type CreateStorageAccountRequestProps = {
  request: PendingCreateStorageAccountRequest;
  accountAddress: string | null;
  onDecision: (decision: ApprovalDecision) => void | Promise<void>;
  processingDecision: ApprovalDecision | null;
  isProcessing: boolean;
  errorMessage?: string | null;
  queueSize: number;
  queueIndex: number;
};

const CreateStorageAccountRequest: FC<CreateStorageAccountRequestProps> = ({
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

  const readablePermissions = normalisePermissions(request.permissions);
  const hasMetadata = request.metadata && request.metadata.trim().length > 0;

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
            <span>Storage creation request</span>
          </div>
        </div>
      </div>
      <div className="journey-stage">
        <div className="journey-panel journey-panel--current">
          <section className="journey-section connection-approval-section" aria-label="Approve storage creation request">
            <div className="connection-approval-layout">
              <div className="connection-approval-content">
                <div className="journey-header">
                  <h2 className="journey-title">Review storage account creation</h2>
                  <p className="journey-subtitle">Storage deployment from {originHost}.</p>
                </div>
                <div className="connection-approval-card" role="group" aria-labelledby="storage-details-heading">
                  <h3 id="storage-details-heading" className="connection-approval-heading">
                    Storage details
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
                      <Database size={16} aria-hidden="true" />
                      <span>Name</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">{request.name}</span>
                    </div>
                  </div>
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <span>Description</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary">
                        {request.description && request.description.trim().length > 0
                          ? request.description
                          : 'No description provided'}
                      </span>
                    </div>
                  </div>
                  {hasMetadata ? (
                    <div className="connection-approval-row">
                      <div className="connection-approval-row-label">
                        <FileText size={16} aria-hidden="true" />
                        <span>Metadata</span>
                      </div>
                      <div className="connection-approval-row-value">
                        <span className="connection-approval-primary metadata-text">
                          {request.metadata}
                        </span>
                      </div>
                    </div>
                  ) : null}
                  <div className="connection-approval-row">
                    <div className="connection-approval-row-label">
                      <ShieldCheck size={16} aria-hidden="true" />
                      <span>Default permissions</span>
                    </div>
                    <div className="connection-approval-row-value permissions-container">
                      {readablePermissions.length === 0 ? (
                        <span className="connection-approval-secondary">No default permissions</span>
                      ) : (
                        readablePermissions.map((permission) => (
                          <span
                            key={permission}
                            aria-label={`Permission ${permission}`}
                            className="permission-badge"
                          >
                            {permission}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>
                <p className="connection-approval-footnote">
                  Only approve if you trust this dApp.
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
                    onClick={handleReject}
                    disabled={rejectPending}
                    data-testid="create-storage-request-reject"
                  />
                  <ActionButton
                    label={approvePending ? 'Approving…' : 'Approve'}
                    icon={approvePending ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />}
                    onClick={handleApprove}
                    disabled={approvePending}
                    data-testid="create-storage-request-approve"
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

export default CreateStorageAccountRequest;

