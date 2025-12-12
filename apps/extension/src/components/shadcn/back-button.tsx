import * as React from "react"
import { ArrowLeft } from "lucide-react"
import { cn } from "~/lib/utils"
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
				size="sm"
				className={cn("gap-1", className)}
				{...props}
			>
				{icon ?? <ArrowLeft className="h-4 w-4" />}
				{children && <span>{children}</span>}
			</Button>
		)
	}
)

BackButton.displayName = "BackButton"

export { BackButton }
