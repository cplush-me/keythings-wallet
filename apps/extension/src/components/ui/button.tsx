import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '~/lib/utils';

const buttonVariants = cva(
	'keeta-button',
	{
		variants: {
			variant: {
				primary: 'keeta-button--primary',
				surface: 'keeta-button--surface',
				ghost: 'keeta-button--ghost',
				danger: 'keeta-button--danger'
			},
			size: {
				default: '',
				compact: 'keeta-button--compact',
				icon: 'keeta-button--icon'
			}
		},
		defaultVariants: {
			variant: 'surface',
			size: 'default'
		}
	}
);

export interface ButtonProps
	extends React.ButtonHTMLAttributes<HTMLButtonElement>,
	VariantProps<typeof buttonVariants> {
	fullWidth?: boolean;
	leadingIcon?: React.ReactNode;
	trailingIcon?: React.ReactNode;
	loading?: boolean;
	loadingLabel?: string;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
	(
		{
			className,
			variant,
			size,
			fullWidth = false,
			type = 'button',
			leadingIcon,
			trailingIcon,
			loading = false,
			loadingLabel: _loadingLabel = 'Loading',
			children,
			disabled,
			...rest
		},
		ref
	) => {
		const isDisabled = disabled || loading;

		return (
			<button
				ref={ref}
				type={type}
				className={cn(
					buttonVariants({ variant, size }),
					fullWidth && 'w-full max-w-none',
					loading && 'keeta-button--loading',
					className
				)}
				aria-busy={loading || undefined}
				disabled={isDisabled}
				{...rest}
			>
				{loading ? (
					<span className="keeta-spinner keeta-spinner--sm keeta-button__spinner" aria-hidden="true">
						<span className="keeta-spinner__circle" aria-hidden="true" />
					</span>
				) : (
					leadingIcon
				)}
				<span className="keeta-button__label">{children}</span>
				{!loading ? trailingIcon : null}
			</button>
		);
	}
);

Button.displayName = 'Button';

export { Button };
