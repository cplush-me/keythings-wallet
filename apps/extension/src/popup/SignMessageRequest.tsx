import { AlertTriangle, ClipboardList, Globe, Loader2, ShieldCheck, XCircle, Wallet, FileSignature } from 'lucide-react';
import type { FC } from 'react';
import ActionButton from './components/ActionButton';
import type { ApprovalDecision } from '~/types/approvals';
import type { PendingSignMessageRequest, PendingSignBlockRequest } from '~/types/dapp-requests';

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

export type SignMessageRequestProps = {
	request: PendingSignMessageRequest | PendingSignBlockRequest;
	network: 'test' | 'main';
	accountAddress: string | null;
	onDecision: (decision: ApprovalDecision) => void | Promise<void>;
	processingDecision: ApprovalDecision | null;
	isProcessing: boolean;
	errorMessage?: string | null;
	queueSize: number;
	queueIndex: number;
};

const SignMessageRequest: FC<SignMessageRequestProps> = ({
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
	const originHost = extractHost(request.origin);
	const pagePath = extractPath(request.pageUrl);
	const formattedAddress = summariseAddress(accountAddress);
	const networkLabel = NETWORK_LABELS[network];
	const isBlockRequest = request.requestType === 'signBlock';
	// Only block payloads are ever truncated; message signing has its own limit.
	const isTruncated = request.requestType === 'signBlock' && request.truncated === true;
	const title = isBlockRequest ? 'Sign block' : 'Sign message';
	const subtitle = isBlockRequest
		? `Review the block provided by ${originHost} before signing.`
		: `Review the message provided by ${originHost} before signing.`;
	const messageLabel = isBlockRequest ? 'Block payload' : 'Message';
	const approveLabel = isBlockRequest ? 'Sign block' : 'Sign message';

	const approvePending = isProcessing && processingDecision === 'approve';
	const rejectPending = isProcessing && processingDecision === 'reject';

	const handleApprove = () => onDecision('approve');
	const handleReject = () => onDecision('reject');

	return(
		<div className="journey card card--full connection-approval">
			<div className="journey-navbar">
				<div className="journey-navbar-left" />
				<div className="journey-navbar-center" />
				<div className="journey-navbar-right">
					<div className="journey-navbar-title">
						<FileSignature size={18} className="mr-2" />
						<span>Signature request</span>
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
					<section className="journey-section connection-approval-section" aria-label="Approve signature request">
						<div className="connection-approval-layout">
							<div className="connection-approval-content">
								<div className="journey-header">
									<h2 className="journey-title">{title}</h2>
									<p className="journey-subtitle">{subtitle}</p>
								</div>
								<div className="connection-approval-card" role="group" aria-labelledby="signature-details-heading">
									<h3 id="signature-details-heading" className="connection-approval-heading">
										Signature details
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
									<div className="connection-approval-row connection-approval-row--stacked">
										<div className="connection-approval-row-label">
											<ClipboardList size={16} aria-hidden="true" />
											<span>{messageLabel}</span>
										</div>
										<div className="connection-approval-row-value connection-approval-row-value--message">
											<pre className="signature-message" aria-label="Message to sign">
												{request.message}
											</pre>
										</div>
									</div>
									{isTruncated ? (
										<div className="connection-approval-row connection-approval-row--stacked" role="alert">
											<div className="connection-approval-row-label">
												<AlertTriangle size={16} aria-hidden="true" />
												<span>Payload is too large to display in full</span>
											</div>
											<div className="connection-approval-row-value">
												<span className="connection-approval-secondary">
													Only the beginning of this block is shown above. You would be signing content you cannot see —
													reject unless you have another way to verify exactly what {originHost} is asking you to sign.
												</span>
											</div>
										</div>
									) : null}
								</div>
								<p className="connection-approval-footnote">
									Signing allows this website to prove ownership of your wallet address. Never sign payloads you do not fully
									understand.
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
										label={approvePending ? 'Signing…' : approveLabel}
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

export default SignMessageRequest;

