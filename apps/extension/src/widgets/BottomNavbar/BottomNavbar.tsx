import React, { type ReactNode } from 'react';
import { cn } from '~/shared/lib/cn';

interface BottomNavbarProps {
	children: ReactNode;
	className?: string;
}

export function BottomNavbar({ children, className }: BottomNavbarProps) {
	return (
		<nav className={cn('bottom-navbar', className)}>
			{children}
		</nav>
	);
}
