import * as React from "react"
import { ArrowLeft } from "lucide-react"
import { cn } from "./lib/utils"
import { Button } from "./button"

export interface BackButtonProps
	extends React.ButtonHTMLAttributes<HTMLButtonElement> {
	icon?: React.ReactNode
}

const BackButton = React.forwardRef<HTMLButtonElement, BackButtonProps>(
	({ className, icon, children, ...props }, ref) => {
		return (
			<Button
				ref={ref}
				variant="ghost"
				className={cn(
					"h-10 min-w-10 px-0 hover:bg-transparent text-muted hover:text-foreground font-medium gap-1.5 border-none",
					className
				)}
				{...props}
			>
				{icon ?? <ArrowLeft className="h-4 w-4" />}
				{children && <span className="text-sm">{children}</span>}
			</Button>
		)
	}
)

BackButton.displayName = "BackButton"

export { BackButton }
