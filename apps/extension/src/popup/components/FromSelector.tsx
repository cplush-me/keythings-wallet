import React from 'react';
import { Wallet } from 'lucide-react';
import { cn } from '~/lib/utils';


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
		<div className={cn('token-card send-from-card', className)}>
			<div className="token-card-icon send-from-card-icon" aria-hidden="true">
				{avatarUrl ? (
					<img src={avatarUrl} alt="" />
				) : (
					<div className="token-card-fallback send-from-card-fallback">
						<Wallet size={18} />
					</div>
				)}
			</div>
			<div className="token-card-meta">
				<span className="token-card-name">{displayName}</span>
				<div className="send-from-card-address">
					<Wallet size={12} className="send-from-card-address-icon" aria-hidden="true" />
					<span className="send-from-card-address-text">{address}</span>
				</div>
			</div>
		</div>
	);
};
