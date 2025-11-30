import React from 'react';
import { Wallet, ChevronDown } from 'lucide-react';
import '../pages/send.css';

export interface PayoutMethodData {
    id: string;
    label: string;
    subtitle?: string;
    iconUrl?: string;
}

export interface PayoutMethodSelectorProps {
    payoutMethod: PayoutMethodData;
    onClick?: () => void;
    className?: string;
    compact?: boolean;
}

/**
 * PayoutMethodSelector - A reusable pill-shaped component for selecting payout methods
 * Supports both normal and compact variants
 * Note: Label should be managed by parent component for consistent spacing
 */
export const PayoutMethodSelector: React.FC<PayoutMethodSelectorProps> = ({
    payoutMethod,
    onClick,
    className = '',
    compact = false
}) => {
    return (
        <button
            type="button"
            className={`send-payout-selector ${compact ? 'send-payout-selector--compact' : ''} ${className}`}
            onClick={onClick}
        >
            <div className="send-payout-selector-main">
                <div className="send-payout-selector-icon" aria-hidden="true">
                    {payoutMethod.iconUrl ? (
                        <img
                            src={payoutMethod.iconUrl}
                            alt=""
                            className="send-payout-selector-icon-image"
                        />
                    ) : (
                        <Wallet size={compact ? 14 : 16} />
                    )}
                </div>
                <div className="send-payout-selector-text">
                    <span className="send-payout-selector-title">{payoutMethod.label}</span>
                    {payoutMethod.subtitle && !compact && (
                        <span className="send-payout-selector-subtitle">{payoutMethod.subtitle}</span>
                    )}
                </div>
            </div>
            {!compact && <ChevronDown size={14} />}
        </button>
    );
};
