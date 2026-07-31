import { Globe, Loader2, ShieldCheck, XCircle, Wallet, Send, Info, CreditCard } from 'lucide-react';
import type { FC } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { useTokenService } from '~/lib/use-token-service';
import { processTokenMetadata, type TokenFieldType } from '~/lib/token-service';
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
			const formatted = formatTokenAmountWithCommas(raw, decimals);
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
									<h2 className="journey-title">Review Transaction</h2>
									<p className="journey-subtitle">Double check the details before approving.</p>
								</div>
								<div className="send-review-container" role="group" aria-labelledby="transaction-details-heading">
									<section className="send-review-section">
										<div className="send-review-list">
											{/* Website */}
											<div className="send-review-list-item">
												<span className="send-review-label">
													<Globe size={14} />
													Website
												</span>
												<div className="send-review-value-group">
													<span className="send-review-value" title={request.origin}>
														{originHost}
													</span>
													{pagePath ? <span className="send-review-subvalue">{pagePath}</span> : null}
												</div>
											</div>

											{/* From (Your wallet) */}
											<div className="send-review-list-item">
												<span className="send-review-label">
													<Wallet size={14} />
													From
												</span>
												<div className="send-review-value-group">
													<span className="send-review-value">Your Wallet</span>
													<div className="send-review-address">
														<Wallet size={14} className="wallet-icon" />
														<span className="send-review-subvalue" title={formattedAddress.full}>
															{formattedAddress.display}
														</span>
													</div>
												</div>
											</div>

											{/* To */}
											<div className="send-review-list-item">
												<span className="send-review-label">
													<Send size={14} />
													To
												</span>
												<div className="send-review-value-group">
													<span className="send-review-value" title={truncatedSendTo.full}>
														{truncatedSendTo.display}
													</span>
													<span className="send-review-subvalue">{networkLabel}</span>
												</div>
											</div>

											{/* Token */}
											{transaction.token ? (
												<div className="send-review-list-item">
													<span className="send-review-label">
														<Info size={14} />
														Token Name
													</span>
													<div className="send-review-value-group">
														<span className="send-review-value" title={transaction.token}>
															{transaction.token}
														</span>
													</div>
												</div>
											) : null}

											{/* Amount */}
											<div className="send-review-list-item">
												<span className="send-review-label">
													<CreditCard size={14} />
													Amount
												</span>
												<div className="send-review-value-group">
													<span className="send-review-value send-review-value--number">
														{formatAmountForDisplay(transaction.amount)}
													</span>
													<span className="send-review-subvalue">
														{transaction.token || 'KTA'}
													</span>
												</div>
											</div>

											{/* Network Fee */}
											<div className="send-review-list-item">
												<span className="send-review-label">
													<Info size={14} />
													Network Fee
												</span>
												<div className="send-review-value-group">
													<span className="send-review-value">
														{formattedFee ?? '—'}
													</span>
												</div>
											</div>

											{/* Data (optional) */}
											{transaction.data ? (
												<div className="send-review-list-item">
													<span className="send-review-label">
														<Info size={14} />
														Data
													</span>
													<div className="send-review-value-group">
														<span className="send-review-subvalue" title={transaction.data}>
															{transaction.data.length > 20 ? `${transaction.data.slice(0, 20)}...` : transaction.data}
														</span>
													</div>
												</div>
											) : null}
										</div>
									</section>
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
										label={approvePending ? 'Signing…' : 'Sign & Send'}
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

