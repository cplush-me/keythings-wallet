import React from 'react';
import { View, type ViewProps } from 'react-native';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

const cardVariants = cva('rounded-2xl', {
	variants: {
		variant: {
			default: 'bg-background-secondary border border-border',
			elevated: 'bg-background-elevated',
			ghost: 'bg-transparent'
		},
		padding: {
			default: 'p-4',
			sm: 'p-3',
			lg: 'p-6',
			none: ''
		}
	},
	defaultVariants: {
		variant: 'default',
		padding: 'default'
	}
});

export interface CardProps extends ViewProps, VariantProps<typeof cardVariants> {
	className?: string;
}

export function Card({
	children,
	variant,
	padding,
	className,
	...props
}: CardProps) {
	return (
		<View className={cn(cardVariants({ variant, padding }), className)} {...props}>
			{children}
		</View>
	);
}

export function CardHeader({
	children,
	className,
	...props
}: ViewProps & { className?: string }) {
	return (
		<View className={cn('mb-3', className)} {...props}>
			{children}
		</View>
	);
}

export function CardContent({
	children,
	className,
	...props
}: ViewProps & { className?: string }) {
	return (
		<View className={cn('', className)} {...props}>
			{children}
		</View>
	);
}

export function CardFooter({
	children,
	className,
	...props
}: ViewProps & { className?: string }) {
	return (
		<View className={cn('mt-3 flex-row items-center', className)} {...props}>
			{children}
		</View>
	);
}
