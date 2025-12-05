import React from 'react';
import { ArrowLeft } from 'lucide-react';
import './PopupShellAction.css';

interface PopupShellActionProps {
	title?: string;
	subtitle?: React.ReactNode;
	titleIcon?: React.ReactNode;
	onBack?: () => void;
	footer?: React.ReactNode;
	children: React.ReactNode;
	className?: string;
}

export const PopupShellAction: React.FC<PopupShellActionProps> = ({
	title,
	subtitle,
	titleIcon,
	onBack,
	footer,
	children,
	className
}) => {
	// Detect sidepanel mode
	const isSidePanel = React.useMemo(() => {
		if (typeof window === 'undefined') return false;
		return new URLSearchParams(window.location.search).get('view') === 'sidepanel';
	}, []);

	// If in sidepanel mode, render children directly (bypass shell)
	if (isSidePanel) {
		return<>{children}</>;
	}

	return(
		<div className={`popup-shell-action ${className || ''}`}>
			{/* Universal Navbar */}
			{(title || subtitle || onBack) && (
				<header className="popup-shell-action-navbar">
					<div className="popup-shell-action-navbar-left">
						{onBack && (
							<button onClick={onBack} className="popup-back-button" type="button">
								<ArrowLeft size={16} />
								<span>Back</span>
							</button>
						)}
					</div>
					<div className="popup-shell-action-navbar-right">
						{(title || subtitle) && (
							<div className="popup-page-title">
								<div className="popup-page-title-main">
									{titleIcon && <span className="popup-title-icon">{titleIcon}</span>}
									{title && <span>{title}</span>}
								</div>
								{subtitle ? <p className="popup-page-subtitle">{subtitle}</p> : null}
							</div>
						)}
					</div>
				</header>
			)}

			{/* Scrollable Content */}
			<div className="popup-shell-action-content">
				{children}
			</div>

			{/* Pinned Footer */}
			{footer && (
				<footer className="popup-shell-action-footer">
					<div className="pinned-actions pinned-actions--footer token-form-actions">
						<div className="pinned-actions-inner">
							{footer}
						</div>
					</div>
				</footer>
			)}
		</div>
	);
};
