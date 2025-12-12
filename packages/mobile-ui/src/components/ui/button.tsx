import React from 'react';
import { Pressable, Text, type PressableProps } from 'react-native';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

const buttonVariants = cva(
	'flex-row items-center justify-center rounded-xl active:opacity-80',
	{
		variants: {
			variant: {
				default: 'bg-brand-500',
				secondary: 'bg-background-tertiary',
				outline: 'border border-border bg-transparent',
				ghost: 'bg-transparent',
				destructive: 'bg-error'
			},
			size: {
				default: 'h-12 px-6',
				sm: 'h-10 px-4',
				lg: 'h-14 px-8',
				icon: 'h-12 w-12'
			}
		},
		defaultVariants: {
			variant: 'default',
			size: 'default'
		}
	}
);

const buttonTextVariants = cva('font-semibold', {
	variants: {
		variant: {
			default: 'text-white',
			secondary: 'text-foreground',
			outline: 'text-foreground',
			ghost: 'text-foreground',
			destructive: 'text-white'
		},
		size: {
			default: 'text-base',
			sm: 'text-sm',
			lg: 'text-lg',
			icon: 'text-base'
		}
	},
	defaultVariants: {
		variant: 'default',
		size: 'default'
	}
});

export interface ButtonProps
	extends PressableProps,
	VariantProps<typeof buttonVariants> {
	children?: React.ReactNode;
	className?: string;
	textClassName?: string;
}

export function Button({
	children,
	variant,
	size,
	className,
	textClassName,
	disabled,
	...props
}: ButtonProps) {
	return (
		<Pressable
			className={cn(
				buttonVariants({ variant, size }),
				disabled && 'opacity-50',
				className
			)}
			disabled={disabled}
			{...props}
		>
			{typeof children === 'string' ? (
				<Text className={cn(buttonTextVariants({ variant, size }), textClassName)}>
					{children}
				</Text>
			) : (
				children
			)}
		</Pressable>
	);
}
