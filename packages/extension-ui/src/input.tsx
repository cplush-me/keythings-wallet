import * as React from "react"
import { cn } from "./lib/utils"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input"> & { invalid?: boolean; descriptionId?: string; errorId?: string }>(
	({ className, type, invalid, descriptionId, errorId, "aria-describedby": ariaDescribedBy, ...props }, ref) => {
		const describedBy = [ariaDescribedBy, descriptionId, errorId].filter(Boolean).join(" ") || undefined
		return (
			<input
				type={type}
				className={cn(
					"flex h-10 w-full rounded-[10px] border border-glass-border bg-glass-overlay px-3 py-2 text-sm shadow-sm backdrop-blur-[4px] transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50",
					className,
					invalid && "border-destructive focus-visible:ring-destructive"
				)}
				ref={ref}
				aria-invalid={invalid}
				aria-describedby={describedBy}
				{...props}
			/>
		)
	}
)
Input.displayName = "Input"

export { Input }
