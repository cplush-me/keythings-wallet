import React, { useEffect } from 'react';
import { CheckCircle2, AlertTriangle } from 'lucide-react';

import AnimatedKeythingsLogo from './AnimatedKeythingsLogo';
import ActionButton from './ActionButton';

/**
 * TransactionOverlay - the centralized processing / result screen for
 * transaction-like actions (send, swap, token creation, withdrawals, ...).
 *
 * Replaces the per-screen copies of the processing-video + result markup.
 * Reuses the shared .send-processing / .send-result styling from
 * styles/pages/send.css; the processing visual is the animated brand logo
 * (AnimatedKeythingsLogo) instead of the old mp4 avatar.
 *
 * Status contract:
 * - `processing`: blocking wait state; no dismiss affordance by design.
 * - `success`: auto-dismisses after `autoDismissMs` (default 3000, 0 to
 *   disable) and dismisses on tap when `onDismiss` is provided.
 * - `error`: stays until the user presses Acknowledge (`onAcknowledge`,
 *   falling back to `onDismiss`). Never auto-dismisses.
 */
export type TransactionOverlayStatus = 'processing' | 'success' | 'error';

interface TransactionOverlayProps {
	status: TransactionOverlayStatus;
	title: string;
	description?: string;
	hint?: string;
	/** Override the success icon (e.g. a Clock for in-progress transfers). */
	icon?: React.ReactNode;
	onDismiss?: () => void;
	/** Success only. Default 3000; pass 0 to require a tap. */
	autoDismissMs?: number;
	onAcknowledge?: () => void;
	/** Extra content under the description (links, references, ...). */
	children?: React.ReactNode;
}

const SUCCESS_AUTO_DISMISS_MS = 3000;

export const TransactionOverlay: React.FC<TransactionOverlayProps> = ({
	status,
	title,
	description,
	hint,
	icon,
	onDismiss,
	autoDismissMs = SUCCESS_AUTO_DISMISS_MS,
	onAcknowledge,
	children
}) => {
	// Auto-dismiss applies to success only; errors always require acknowledgement
	useEffect(() => {
		if (status !== 'success' || !onDismiss || autoDismissMs <= 0) {
			return;
		}
		const timeoutId = window.setTimeout(onDismiss, autoDismissMs);
		return () => {
			window.clearTimeout(timeoutId);
		};
	}, [status, onDismiss, autoDismissMs]);

	if (status === 'processing') {
		return (
			<div className="send-processing" role="status" aria-live="polite">
				<div className="send-processing-content">
					<div className="send-processing-visual">
						<AnimatedKeythingsLogo variant="mark" className="transaction-overlay-logo" />
					</div>
					<h2 className="send-processing-title">{title}</h2>
					{description && <p className="send-processing-description">{description}</p>}
					{children}
				</div>
			</div>
		);
	}

	const isError = status === 'error';
	const handleAcknowledge = onAcknowledge ?? onDismiss;

	return (
		<div
			className="send-result"
			role="status"
			aria-live="polite"
			onClick={!isError && onDismiss ? onDismiss : undefined}
		>
			{isError
				? <AlertTriangle size={48} className="send-result-icon send-result-icon--error" />
				: (icon ?? <CheckCircle2 size={48} className="send-result-icon" />)}
			<h3>{title}</h3>
			{description && <p>{description}</p>}
			{children}
			{hint && <p className="send-result-hint">{hint}</p>}
			{isError && handleAcknowledge && (
				<ActionButton
					label="Acknowledge"
					variant="primary"
					onClick={handleAcknowledge}
				/>
			)}
		</div>
	);
};

export default TransactionOverlay;
