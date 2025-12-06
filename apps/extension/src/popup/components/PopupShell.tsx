import React from 'react';
import { ArrowLeft } from 'lucide-react';
import './PopupShellAction.css';

interface PopupShellProps {
	title?: string;
	titleIcon?: React.ReactNode;
	onBack?: () => void;
	children: React.ReactNode;
	className?: string;
	subtitle?: string;
}

export const PopupShell: React.FC<PopupShellProps> = ({
	title,
	titleIcon,
	onBack,
	children,
	className,
	subtitle
}) => {
	const isSidePanel = React.useMemo(() => {
		if (typeof window === 'undefined') return false;
		return new URLSearchParams(window.location.search).get('view') === 'sidepanel';
	}, []);

	return(
		<div className={`popup-shell-action ${isSidePanel ? 'popup-shell-action--sidepanel' : ''} ${className || ''}`}>
			{/* Universal Navbar */}
			{(title || onBack) && (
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
						{title && (
							<div className="popup-page-title">
								<div className="popup-page-title-main">
									{titleIcon && <span className="popup-title-icon">{titleIcon}</span>}
									{title && <span>{title}</span>}
								</div>
								{subtitle && <span className="popup-page-subtitle">{subtitle}</span>}
							</div>
						)}
					</div>
				</header>
			)}

			{/* Scrollable Content */}
			<div className="popup-shell-action-content">
				{children}
			</div>
		</div>
	);
};
