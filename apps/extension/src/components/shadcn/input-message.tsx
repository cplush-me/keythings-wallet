import * as React from "react"
import { cn } from "~/lib/utils"

export interface InputMessageProps extends React.HTMLAttributes<HTMLParagraphElement> {
	tone?: "info" | "danger"
}

const InputMessage = React.forwardRef<HTMLParagraphElement, InputMessageProps>(
	({ className, tone = "info", ...props }, ref) => (
		<p
			ref={ref}
			className={cn(
				"text-xs mt-1",
				tone === "danger" ? "text-danger" : "text-muted",
				className
			)}
			{...props}
		/>
	)
)

InputMessage.displayName = "InputMessage"

export { InputMessage }
