import React, { type ReactNode } from 'react';
import { cn } from '~/shared/lib/cn';

interface PopupShellProps {
	children: ReactNode;
	className?: string;
}

export function PopupShell({ children, className }: PopupShellProps) {
	return (
		<div className={cn('popup-shell', className)}>
			{children}
		</div>
	);
}
