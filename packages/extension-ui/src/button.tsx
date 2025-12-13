import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "./lib/utils"

const buttonVariants = cva(
	"inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
	{
		variants: {
			variant: {
				default:
					"keeta-button keeta-button--primary",
				primary:
					"keeta-button keeta-button--primary",
				destructive:
					"keeta-button keeta-button--danger",
				danger:
					"keeta-button keeta-button--danger",
				outline:
					"keeta-button keeta-button--ghost",
				secondary:
					"keeta-button keeta-button--surface",
				surface:
					"keeta-button keeta-button--surface",
				ghost: "keeta-button keeta-button--ghost",
				link: "text-accent underline-offset-4 hover:underline"
			},
			size: {
				default: "min-h-10",
				compact: "min-h-8 px-3"
			}
		},
		defaultVariants: {
			variant: "default",
			size: "default"
		}
	}
)

export interface ButtonProps
	extends React.ButtonHTMLAttributes<HTMLButtonElement>,
	VariantProps<typeof buttonVariants> {
	asChild?: boolean
	loading?: boolean
	loadingLabel?: string
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
	({ className, variant, size, asChild = false, loading, loadingLabel, children, disabled, ...props }, ref) => {
		const Comp = asChild ? Slot : "button"
		return (
			<Comp
				className={cn(buttonVariants({ variant, size, className }))}
				ref={ref}
				disabled={disabled || loading}
				aria-busy={loading}
				{...props}
			>
				{loading && (
					<svg
						xmlns="http://www.w3.org/2000/svg"
						width="24"
						height="24"
						viewBox="0 0 24 24"
						fill="none"
						stroke="currentColor"
						strokeWidth="2"
						strokeLinecap="round"
						strokeLinejoin="round"
						className={cn("mr-2 h-4 w-4 animate-spin keeta-spinner")}
					>
						<path d="M21 12a9 9 0 1 1-6.219-8.56" />
					</svg>
				)}
				{loading && loadingLabel ? loadingLabel : children}
			</Comp>
		)
	}
)
Button.displayName = "Button"

export { Button, buttonVariants }
