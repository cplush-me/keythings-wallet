import React, { type ButtonHTMLAttributes } from 'react';
import { cn } from '~/shared/lib/cn';

interface ActionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
	variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
	size?: 'sm' | 'md' | 'lg';
	isLoading?: boolean;
}

export function ActionButton({
	children,
	className,
	variant = 'primary',
	size = 'md',
	isLoading = false,
	disabled,
	...props
}: ActionButtonProps) {
	return (
		<button
			className={cn('action-button', `variant-${variant}`, `size-${size}`, className)}
			disabled={disabled || isLoading}
			{...props}
		>
			{isLoading ? <span className="loading-spinner" /> : children}
		</button>
	);
}
