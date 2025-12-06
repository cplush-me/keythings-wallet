import React from 'react';
import './PopupPageHeader.css';

interface PopupPageHeaderProps {
    title: string;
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
                <h1>{title}</h1>
                {subtitle && <div className="popup-page-header-subtitle">{subtitle}</div>}
            </div>
            {children && <div className="popup-page-header-actions">{children}</div>}
        </div>
    );
};
