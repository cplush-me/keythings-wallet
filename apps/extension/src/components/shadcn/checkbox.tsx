"use client"

import * as React from "react"
import * as CheckboxPrimitive from "@radix-ui/react-checkbox"
import { Check } from "lucide-react"
import { cn } from "~/lib/utils"

export interface CheckboxProps
	extends Omit<React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>, 'onCheckedChange'> {
	label?: React.ReactNode
	description?: React.ReactNode
	onCheckedChange?: (checked: boolean) => void
}

const Checkbox = React.forwardRef<
	React.ElementRef<typeof CheckboxPrimitive.Root>,
	CheckboxProps
>(({ className, label, onCheckedChange, ...props }, ref) => {
	const checkbox = (
		<CheckboxPrimitive.Root
			ref={ref}
			className={cn(
				"peer h-4 w-4 shrink-0 rounded-sm border border-accent shadow focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-accent data-[state=checked]:text-white",
				className
			)}
			onCheckedChange={(c) => onCheckedChange?.(c === true)}
			{...props}
		>
			<CheckboxPrimitive.Indicator
				className={cn("flex items-center justify-center text-current")}
			>
				<Check className="h-4 w-4" />
			</CheckboxPrimitive.Indicator>
		</CheckboxPrimitive.Root>
	)

	if (!label && !props.description) return checkbox

	return (
		<label className="flex items-start gap-3 cursor-pointer">
			{checkbox}
			<div className="flex flex-col gap-1.5 pt-0.5">
				{label && (
					<div className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">
						{label}
					</div>
				)}
				{props.description && (
					<p className="text-sm text-muted">{props.description}</p>
				)}
			</div>
		</label>
	)
})
Checkbox.displayName = CheckboxPrimitive.Root.displayName

export { Checkbox }
