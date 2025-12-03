import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '~/lib/utils';

const cardVariants = cva(
	'rounded-md border border-glass-border bg-glass-surface shadow-sm backdrop-blur-md',
	{
		variants: {
			padded: {
				true: 'p-md',
				false: ''
			}
		},
		defaultVariants: {
			padded: true
		}
	}
);

export interface CardProps
	extends React.HTMLAttributes<HTMLDivElement>,
	VariantProps<typeof cardVariants> { }

const Card = React.forwardRef<HTMLDivElement, CardProps>(
	({ className, padded, ...rest }, ref) => {
		return(
			<div
				ref={ref}
				className={cn(cardVariants({ padded }), className)}
				{...rest}
			/>
		);
	}
);

Card.displayName = 'Card';

export { Card };
