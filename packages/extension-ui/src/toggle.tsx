"use client"

import * as React from "react"
import * as SwitchPrimitives from "@radix-ui/react-switch"
import { cn } from "./lib/utils"

export interface ToggleProps
	extends Omit<React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>, "checked" | "onCheckedChange"> {
	checked: boolean
	onCheckedChange: (checked: boolean) => void
}

/**
 * Track and knob both follow the theme: the previous hardcoded #93C5FD /
 * #172554 pair ignored every token and read as a foreign blue against the
 * accent colour used everywhere else.
 */
const Toggle = React.forwardRef<
	React.ElementRef<typeof SwitchPrimitives.Root>,
	ToggleProps
>(({ className, checked, onCheckedChange, ...props }, ref) => (
	<SwitchPrimitives.Root
		className={cn(
			"peer inline-flex h-[22px] w-10 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent p-0 transition-colors",
			"focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg",
			"disabled:cursor-not-allowed disabled:opacity-50",
			"data-[state=checked]:bg-accent data-[state=unchecked]:bg-[var(--toggle-track-off-bg)]",
			className
		)}
		checked={checked}
		onCheckedChange={onCheckedChange}
		{...props}
		ref={ref}
	>
		<SwitchPrimitives.Thumb
			className={cn(
				"pointer-events-none block h-[18px] w-[18px] rounded-full bg-white shadow-md ring-0 transition-transform",
				"data-[state=checked]:translate-x-[18px] data-[state=unchecked]:translate-x-0"
			)}
		/>
	</SwitchPrimitives.Root>
))

Toggle.displayName = "Toggle"

// Also export as Switch for shadcn compatibility
const Switch = Toggle

export { Toggle, Switch }
