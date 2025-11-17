import { Globe, Loader2, ShieldCheck, UserCircle, Wallet, XCircle } from 'lucide-react';
import type { FC } from 'react';
import ActionButton from './components/ActionButton';
import type { ApprovalDecision } from '~/types/approvals';
import type { PendingSetInfoRequest } from '~/types/dapp-requests';
import { safeParseJson } from '~/lib/safe-json';
import { z } from 'zod';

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

export type SetInfoRequestProps = {
  request: PendingSetInfoRequest;
  accountAddress: string | null;
  onDecision: (decision: ApprovalDecision) => void | Promise<void>;
  processingDecision: ApprovalDecision | null;
  isProcessing: boolean;
  errorMessage?: string | null;
  queueSize: number;
  queueIndex: number;
};

const SetInfoRequest: FC<SetInfoRequestProps> = ({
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

  const infoFields: Array<{ label: string; value: string | null }> = [];
  
  if (request.info.name && typeof request.info.name === 'string') {
    infoFields.push({ label: 'Name', value: request.info.name });
  }
  
  if (request.info.description && typeof request.info.description === 'string') {
    infoFields.push({ label: 'Description', value: request.info.description });
  }
  
  if (request.info.metadata && typeof request.info.metadata === 'string') {
    // Metadata is base64-encoded JSON, show a truncated version
    try {
      const base64Decoded = atob(request.info.metadata);
      const MetadataSchema = z.object({
        icon: z.object({
          imageData: z.string().optional(),
        }).optional(),
      }).passthrough();
      
      const parseResult = safeParseJson(base64Decoded, MetadataSchema, 'SetInfoRequest.metadata');
      if (parseResult.success) {
        const decoded = parseResult.data;
        if (decoded.icon && decoded.icon.imageData) {
          infoFields.push({ label: 'Icon', value: 'Image data included' });
        } else {
          infoFields.push({ label: 'Metadata', value: 'Custom metadata' });
        }
      } else {
        infoFields.push({ label: 'Metadata', value: 'Custom metadata' });
      }
    } catch {
      infoFields.push({ label: 'Metadata', value: 'Custom metadata' });
    }
  }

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
            <UserCircle size={18} className="mr-2" />
            <span>Profile update request</span>
          </div>
        </div>
      </div>
      <div className="journey-stage">
        <div className="journey-panel journey-panel--current">
          <section className="journey-section connection-approval-section" aria-label="Approve profile update request">
            <div className="connection-approval-layout">
              <div className="connection-approval-content">
                <div className="journey-header">
                  <h2 className="journey-title">Review profile update</h2>
                  <p className="journey-subtitle">Confirm this profile update initiated by {originHost}.</p>
                </div>
                <div className="connection-approval-card" role="group" aria-labelledby="profile-details-heading">
                  <h3 id="profile-details-heading" className="connection-approval-heading">
                    Profile details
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
                      <span>Account</span>
                    </div>
                    <div className="connection-approval-row-value">
                      <span className="connection-approval-primary" title={formattedAddress.full}>
                        {formattedAddress.display}
                      </span>
                    </div>
                  </div>
                  {infoFields.map((field, index) => (
                    <div key={index} className="connection-approval-row">
                      <div className="connection-approval-row-label">
                        <span>{field.label}</span>
                      </div>
                      <div className="connection-approval-row-value">
                        <span className="connection-approval-primary">{field.value}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="connection-approval-footnote">
                  Only approve if you intend to update your profile information. This will save the data on-chain and consume network fees.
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
                    label={approvePending ? 'Updating…' : 'Update profile'}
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

export default SetInfoRequest;

