import React from 'react';
import { BackButton } from '@keythings/extension-ui';


interface PopupShellActionProps {
	title?: string;
	titleIcon?: React.ReactNode;
	onBack?: () => void;
	/** Optional progress percentage (0-100) rendered as the navbar bottom border */
	progress?: number;
	footer?: React.ReactNode;
	children: React.ReactNode;
	className?: string;
	noPadding?: boolean;
	rightActions?: React.ReactNode;
}

export const PopupShellAction: React.FC<PopupShellActionProps> = ({
	title,
	titleIcon,
	onBack,
	progress,
	footer,
	children,
	className,
	noPadding,
	rightActions
}) => {
	const isSidePanel = React.useMemo(() => {
		if (typeof window === 'undefined') return false;
		return new URLSearchParams(window.location.search).get('view') === 'sidepanel';
	}, []);

	const progressValue = React.useMemo(() => {
		if (typeof progress !== 'number' || Number.isNaN(progress)) {
			return null;
		}

		return Math.max(0, Math.min(100, progress));
	}, [progress]);

	return (
		<div className={`popup-shell-action ${isSidePanel ? 'popup-shell-action--sidepanel' : ''} ${className || ''}`}>
			{/* Universal Navbar */}
			{(title || onBack || rightActions) && (
				<header
					className="popup-shell-action-navbar"
					data-has-progress={progressValue !== null}
				>
					<div className="popup-shell-action-navbar-left">
						{onBack && (
							<BackButton onClick={onBack} className="popup-back-button">
								Back
							</BackButton>
						)}
					</div>
					<div className="popup-shell-action-navbar-right">
						{(title || titleIcon) && (
							<div className="popup-page-title">
								<div className="popup-page-title-main">
									{titleIcon && <span className="popup-title-icon">{titleIcon}</span>}
									{title && <span>{title}</span>}
								</div>
							</div>
						)}
						{rightActions ? <div className="popup-title-actions">{rightActions}</div> : null}
					</div>
					{progressValue !== null ? (
						<div
							className="popup-shell-action-progress"
							role="progressbar"
							aria-valuemin={0}
							aria-valuemax={100}
							aria-valuenow={Math.round(progressValue)}
						>
							<div
								className="popup-shell-action-progress-indicator"
								style={{ width: `${progressValue}%` }}
							/>
						</div>
					) : null}
				</header>
			)}

			{/* Scrollable Content */}
			<div className={`popup-shell-action-content ${noPadding ? 'popup-shell-action-content--no-padding' : ''}`}>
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
