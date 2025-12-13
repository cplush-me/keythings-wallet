import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "./lib/utils"

const iconButtonVariants = cva(
	"inline-flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
	{
		variants: {
			variant: {
				surface: "bg-surface text-text hover:bg-surface/80",
				ghost: "hover:bg-surface hover:text-text",
				primary: "bg-primary text-primary-foreground hover:bg-primary/90",
				danger: "bg-danger text-primary-foreground hover:bg-danger/90"
			},
			size: {
				sm: "h-8 w-8",
				md: "h-9 w-9"
			}
		},
		defaultVariants: {
			variant: "surface",
			size: "md"
		}
	}
)

export interface IconButtonProps
	extends React.ButtonHTMLAttributes<HTMLButtonElement>,
	VariantProps<typeof iconButtonVariants> { }

const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
	({ className, variant, size, type = "button", children, ...props }, ref) => {
		return (
			<button
				ref={ref}
				type={type}
				className={cn(iconButtonVariants({ variant, size, className }))}
				{...props}
			>
				{children}
			</button>
		)
	}
)

IconButton.displayName = "IconButton"

export { IconButton, iconButtonVariants }
