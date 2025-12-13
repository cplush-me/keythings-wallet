import * as React from "react"
import { Loader2 } from "lucide-react"
import { cn } from "./lib/utils"

export interface SpinnerProps extends React.HTMLAttributes<HTMLSpanElement> {
	size?: "sm" | "md"
	"aria-label"?: string
}

const Spinner = React.forwardRef<HTMLSpanElement, SpinnerProps>(
	({ className, size = "md", "aria-label": ariaLabel = "Loading", ...props }, ref) => {
		const sizeClasses = {
			sm: "h-4 w-4",
			md: "h-6 w-6"
		}

		return (
			<span
				ref={ref}
				role="status"
				aria-label={ariaLabel}
				className={cn("inline-flex items-center justify-center keeta-spinner", className)}
				{...props}
			>
				<Loader2 className={cn("animate-spin text-accent", sizeClasses[size])} aria-hidden="true" />
			</span>
		)
	}
)

Spinner.displayName = "Spinner"

export { Spinner }
