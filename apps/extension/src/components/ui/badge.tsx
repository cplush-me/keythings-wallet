import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '~/lib/utils';

const badgeVariants = cva(
	'keeta-badge',
	{
		variants: {
			variant: {
				neutral: 'keeta-badge--neutral',
				success: 'keeta-badge--success',
				warning: 'keeta-badge--warning',
				danger: 'keeta-badge--danger'
			}
		},
		defaultVariants: {
			variant: 'neutral'
		}
	}
);

export interface BadgeProps
	extends React.HTMLAttributes<HTMLSpanElement>,
	VariantProps<typeof badgeVariants> { }

const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
	({ className, variant, ...rest }, ref) => {
		return(
			<span
				ref={ref}
				className={cn(badgeVariants({ variant }), className)}
				{...rest}
			/>
		);
	}
);

Badge.displayName = 'Badge';

export { Badge };
