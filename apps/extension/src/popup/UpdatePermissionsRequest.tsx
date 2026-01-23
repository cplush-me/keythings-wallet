import { Globe, Loader2, ShieldCheck, UserCircle, Wallet, XCircle } from 'lucide-react';
import type { FC } from 'react';

import ActionButton from './components/ActionButton';
import type { ApprovalDecision } from '~/types/approvals';
import type { PendingUpdatePermissionsRequest } from '~/types/dapp-requests';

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
		full: address
	};
};

const normalisePermissions = (permissions: string[]): string[] =>
	permissions.map((permission) => permission.replace(/^STORAGE_/, '').replace(/_/g, ' ').toLowerCase());

export type UpdatePermissionsRequestProps = {
	request: PendingUpdatePermissionsRequest;
	accountAddress: string | null;
	onDecision: (decision: ApprovalDecision) => void | Promise<void>;
	processingDecision: ApprovalDecision | null;
	isProcessing: boolean;
	errorMessage?: string | null;
	queueSize: number;
	queueIndex: number;
};

const UpdatePermissionsRequest: FC<UpdatePermissionsRequestProps> = ({
	request,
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
	const approvePending = isProcessing && processingDecision === 'approve';
	const rejectPending = isProcessing && processingDecision === 'reject';

	const handleApprove = () => onDecision('approve');
	const handleReject = () => onDecision('reject');

	const readablePermissions = normalisePermissions(request.permissions);
	const isTargetSet = typeof request.target === 'string';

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
						<span>Update permissions request</span>
					</div>
				</div>
			</div>
			<div className="journey-stage">
				<div className="journey-panel journey-panel--current">
					<section className="journey-section connection-approval-section" aria-label="Approve permissions update request">
						<div className="connection-approval-layout">
							<div className="connection-approval-content">
								<div className="journey-header">
									<h2 className="journey-title">Review permissions update</h2>
									<p className="journey-subtitle">Update account permissions from {originHost}.</p>
								</div>
								<div className="connection-approval-card" role="group" aria-labelledby="permissions-details-heading">
									<h3 id="permissions-details-heading" className="connection-approval-heading">
										Permissions details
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
											<UserCircle size={16} aria-hidden="true" />
											<span>Account</span>
										</div>
										<div className="connection-approval-row-value">
											<span className="connection-approval-primary" title={request.account}>
												{summariseAddress(request.account).display}
											</span>
										</div>
									</div>
									{isTargetSet ? (
										<div className="connection-approval-row">
											<div className="connection-approval-row-label">
												<span>Target</span>
											</div>
											<div className="connection-approval-row-value">
												<span className="connection-approval-primary" title={request.target}>
													{summariseAddress(request.target).display}
												</span>
											</div>
										</div>
									) : null}
									<div className="connection-approval-row">
										<div className="connection-approval-row-label">
											<ShieldCheck size={16} aria-hidden="true" />
											<span>New permissions</span>
										</div>
										<div className="connection-approval-row-value permissions-container">
											{readablePermissions.length === 0 ? (
												<span className="connection-approval-secondary">No permissions</span>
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
										data-testid="update-permissions-request-reject"
									/>
									<ActionButton
										label={approvePending ? 'Approving…' : 'Approve'}
										icon={approvePending ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />}
										onClick={handleApprove}
										disabled={approvePending}
										data-testid="update-permissions-request-approve"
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

export default UpdatePermissionsRequest;
