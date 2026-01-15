import React from 'react';
import { cn } from '~/shared/lib/cn';

interface NetworkStatusBannerProps {
	className?: string;
}

export function NetworkStatusBanner({ className }: NetworkStatusBannerProps) {
	return (
		<div className={cn('network-status-banner', className)}>
			<div className="network-status-indicator" />
			<span className="network-status-text">Connected</span>
		</div>
	);
}
