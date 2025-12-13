import * as React from "react"
import { cn } from "./lib/utils"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input"> & { invalid?: boolean; descriptionId?: string; errorId?: string }>(
	({ className, type, invalid, descriptionId, errorId, "aria-describedby": ariaDescribedBy, ...props }, ref) => {
		const describedBy = [ariaDescribedBy, descriptionId, errorId].filter(Boolean).join(" ") || undefined
		return (
			<input
				type={type}
				className={cn(
					"flex h-10 w-full rounded-md border border-border bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-text placeholder:text-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
					className,
					invalid && "border-danger focus-visible:ring-danger"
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
