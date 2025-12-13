import React from 'react';
import { Wallet } from 'lucide-react';
import { Card } from '@keythings/extension-ui';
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
		<Card className={cn("flex items-center p-3 gap-3 sm:p-4", className)}>
			<div className="flex-shrink-0">
				{avatarUrl ? (
					<img
						src={avatarUrl}
						alt="Profile"
						className="w-10 h-10 rounded-full object-cover border border-border/50"
						style={{ width: '2.5rem', height: '2.5rem' }}
					/>
				) : (
					<div
						className="w-10 h-10 rounded-full bg-accent/10 flex items-center justify-center text-accent"
						style={{ width: '2.5rem', height: '2.5rem' }}
					>
						<Wallet size={20} />
					</div>
				)}
			</div>
			<div className="flex flex-col min-w-0">
				<span className="text-sm font-medium leading-none text-foreground truncate">
					{displayName}
				</span>
				<div className="flex items-center gap-1.5 text-muted-foreground mt-1">
					<Wallet size={12} className="opacity-70" />
					<span className="text-xs font-mono opacity-90">{address}</span>
				</div>
			</div>
		</Card>
	);
};
