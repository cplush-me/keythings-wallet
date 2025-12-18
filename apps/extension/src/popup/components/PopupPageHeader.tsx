import React from 'react';


interface PopupPageHeaderProps {
	title: React.ReactNode;
	subtitle?: React.ReactNode;
	children?: React.ReactNode;
	className?: string;
}

export const PopupPageHeader: React.FC<PopupPageHeaderProps> = ({
	title,
	subtitle,
	children,
	className = ''
}) => {
	return (
		<div className={`popup-page-header ${className}`}>
			<div className="popup-page-header-text">
				{typeof title === 'string' ? <h1>{title}</h1> : title}
				{subtitle && <div className="popup-page-header-subtitle">{subtitle}</div>}
			</div>
			{children && <div className="popup-page-header-actions">{children}</div>}
		</div>
	);
};
