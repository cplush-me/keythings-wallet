"use client"

import * as React from "react"
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group"
import { Circle } from "lucide-react"
import { cn } from "./lib/utils"

const RadioGroup = React.forwardRef<
	React.ElementRef<typeof RadioGroupPrimitive.Root>,
	React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Root>
>(({ className, ...props }, ref) => {
	return (
		<RadioGroupPrimitive.Root
			className={cn("grid gap-2", className)}
			{...props}
			ref={ref}
		/>
	)
})
RadioGroup.displayName = RadioGroupPrimitive.Root.displayName

const RadioGroupItem = React.forwardRef<
	React.ElementRef<typeof RadioGroupPrimitive.Item>,
	React.ComponentPropsWithoutRef<typeof RadioGroupPrimitive.Item>
>(({ className, ...props }, ref) => {
	return (
		<RadioGroupPrimitive.Item
			ref={ref}
			className={cn(
				"aspect-square h-4 w-4 rounded-full border border-primary text-primary shadow focus:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
				className
			)}
			{...props}
		>
			<RadioGroupPrimitive.Indicator className="flex items-center justify-center">
				<Circle className="h-2.5 w-2.5 fill-primary text-primary" />
			</RadioGroupPrimitive.Indicator>
		</RadioGroupPrimitive.Item>
	)
})
RadioGroupItem.displayName = RadioGroupPrimitive.Item.displayName

// Compatibility wrapper for existing Radio API
export interface RadioProps
	extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "type" | "checked" | "onChange"> {
	checked: boolean
	onCheckedChange: (checked: boolean) => void
	label?: React.ReactNode
	description?: React.ReactNode
	error?: React.ReactNode
}

const Radio = React.forwardRef<HTMLLabelElement, RadioProps>(
	({ checked, onCheckedChange, label, description, error, className, disabled, id, ...props }, ref) => {
		const generatedId = React.useId()
		const controlId = id ?? generatedId

		return (
			<label
				ref={ref}
				className={cn(
					"flex items-start gap-3 cursor-pointer",
					disabled && "opacity-50 cursor-not-allowed",
					className
				)}
				htmlFor={controlId}
			>
				<button
					type="button"
					role="radio"
					id={controlId}
					aria-checked={checked}
					disabled={disabled}
					onClick={() => onCheckedChange(!checked)}
					className={cn(
						"mt-0.5 aspect-square h-4 w-4 rounded-full border border-primary text-primary shadow focus:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
						checked && "bg-primary"
					)}
					{...props}
				>
					{checked && (
						<span className="flex items-center justify-center">
							<Circle className="h-2 w-2 fill-primary-foreground text-primary-foreground" />
						</span>
					)}
				</button>
				<span className="flex flex-col gap-0.5">
					{label && <span className="text-sm font-medium leading-none">{label}</span>}
					{description && <span className="text-xs text-muted">{description}</span>}
					{error && <span className="text-xs text-danger" role="alert">{error}</span>}
				</span>
			</label>
		)
	}
)
Radio.displayName = "Radio"

export { RadioGroup, RadioGroupItem, Radio }
