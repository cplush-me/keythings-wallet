import React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '~/lib/utils';

const skeletonVariants = cva(
	'keeta-skeleton',
	{
		variants: {
			rounded: {
				true: 'keeta-skeleton--rounded',
				false: ''
			}
		},
		defaultVariants: {
			rounded: false
		}
	}
);

export interface SkeletonProps
	extends React.HTMLAttributes<HTMLDivElement>,
	VariantProps<typeof skeletonVariants> { }

const Skeleton = React.forwardRef<HTMLDivElement, SkeletonProps>(
	({ className, rounded, ...rest }, ref) => {
		return(
			<div
				ref={ref}
				className={cn(skeletonVariants({ rounded }), className)}
				{...rest}
			/>
		);
	}
);

Skeleton.displayName = 'Skeleton';

export { Skeleton };
