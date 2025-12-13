import React from 'react';
import { Wallet } from 'lucide-react';


export interface FromSelectorProps {
	walletName: string;
	address: string;
	className?: string;
	profileName?: string;
	avatarUrl?: string;
}

/**
 * FromSelector - A reusable component for displaying the "From" wallet information
 * in the Send Token flow
 */
export const FromSelector: React.FC<FromSelectorProps> = ({
	walletName,
	address,
	className = '',
	profileName,
	avatarUrl
}) => {
	const displayName = profileName || walletName;

	return (
		<div className={`send-from-card ${className}`}>
			<div className="send-from-avatar">
				{avatarUrl ? (
					<img src={avatarUrl} alt="Profile" className="send-from-avatar-image" />
				) : (
					<Wallet size={20} />
				)}
			</div>
			<div className="send-from-info">
				<span className="send-from-name">{displayName}</span>
				<div className="send-from-address-container">
					<Wallet size={14} className="wallet-icon" />
					<span className="send-from-address">{address}</span>
				</div>
			</div>
		</div>
	);
};
