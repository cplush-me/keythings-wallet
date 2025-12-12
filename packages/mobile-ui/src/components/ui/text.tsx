import React from 'react';
import { Text as RNText, type TextProps as RNTextProps } from 'react-native';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

const textVariants = cva('', {
	variants: {
		variant: {
			default: 'text-foreground',
			muted: 'text-foreground-muted',
			subtle: 'text-foreground-subtle',
			brand: 'text-brand-500',
			error: 'text-error',
			success: 'text-success'
		},
		size: {
			xs: 'text-xs',
			sm: 'text-sm',
			base: 'text-base',
			lg: 'text-lg',
			xl: 'text-xl',
			'2xl': 'text-2xl',
			'3xl': 'text-3xl',
			'4xl': 'text-4xl'
		},
		weight: {
			normal: 'font-normal',
			medium: 'font-medium',
			semibold: 'font-semibold',
			bold: 'font-bold'
		}
	},
	defaultVariants: {
		variant: 'default',
		size: 'base',
		weight: 'normal'
	}
});

export interface TextProps extends RNTextProps, VariantProps<typeof textVariants> {
	className?: string;
	children?: React.ReactNode;
}

export function Text({
	children,
	variant,
	size,
	weight,
	className,
	...props
}: TextProps) {
	return (
		<RNText
			className={cn(textVariants({ variant, size, weight }), className)}
			{...props}
		>
			{children}
		</RNText>
	);
}

// Convenience components
export function Heading({
	className,
	size = '2xl',
	weight = 'bold',
	...props
}: TextProps) {
	return <Text size={size} weight={weight} className={className} {...props} />;
}

export function Label({
	className,
	size = 'sm',
	variant = 'muted',
	weight = 'medium',
	...props
}: TextProps) {
	return (
		<Text
			size={size}
			variant={variant}
			weight={weight}
			className={className}
			{...props}
		/>
	);
}
