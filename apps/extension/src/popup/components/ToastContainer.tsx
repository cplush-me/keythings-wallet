/**
 * ToastContainer - Renders toast notifications from ui-store
 *
 * Place this component once at the root of your app (e.g., in App.tsx)
 * to display toast notifications managed via showToast/dismissToast.
 *
 * Each toast row is a collapsible grid shell (see ToastContainer.css) so
 * the stack reflows smoothly when a toast leaves; entry animation comes
 * from @starting-style, so no enter class is needed.
 */
import React, { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, AlertTriangle, Info, X } from 'lucide-react';
import { useUIStore, dismissToast, type Toast, type ToastType } from '~/lib/ui-store';
import './ToastContainer.css';

/** Keep in sync with the .toast-shell transition duration in ToastContainer.css */
const EXIT_ANIMATION_MS = 240;

const TOAST_ICONS: Record<ToastType, React.ReactNode> = {
	success: <CheckCircle2 size={18} className="toast-icon toast-icon-success" />,
	error: <XCircle size={18} className="toast-icon toast-icon-error" />,
	warning: <AlertTriangle size={18} className="toast-icon toast-icon-warning" />,
	info: <Info size={18} className="toast-icon toast-icon-info" />
};

interface ToastItemProps {
	toast: Toast;
	onDismiss: (id: string) => void;
}

function ToastItem({ toast, onDismiss }: ToastItemProps) {
	const [isExiting, setIsExiting] = useState(false);

	// Handle exit animation before actual removal
	const handleDismiss = () => {
		setIsExiting(true);
		setTimeout(() => {
			onDismiss(toast.id);
		}, EXIT_ANIMATION_MS);
	};

	// Auto-dismiss when duration expires (animation handled here)
	useEffect(() => {
		if (!toast.duration || toast.duration <= 0) {
			return;
		}

		const exitTimer = setTimeout(() => {
			setIsExiting(true);
		}, Math.max(0, toast.duration - EXIT_ANIMATION_MS));

		return () => {
			clearTimeout(exitTimer);
		};
	}, [toast.duration]);

	return (
		<div className={`toast-shell${isExiting ? ' toast-exit' : ''}`}>
			<div className="toast-clip">
				<div
					className={`toast-item toast-${toast.type}`}
					role="alert"
					aria-live="polite"
				>
					{TOAST_ICONS[toast.type]}
					<span className="toast-message">{toast.message}</span>
					<button
						type="button"
						className="toast-dismiss"
						onClick={handleDismiss}
						aria-label="Dismiss notification"
					>
						<X size={14} />
					</button>
				</div>
			</div>
		</div>
	);
}

export function ToastContainer() {
	const toasts = useUIStore((s) => s.toasts);

	if (toasts.length === 0) {
		return null;
	}

	return (
		<div className="toast-container" aria-label="Notifications">
			{toasts.map((toast) => (
				<ToastItem key={toast.id} toast={toast} onDismiss={dismissToast} />
			))}
		</div>
	);
}

export default ToastContainer;
