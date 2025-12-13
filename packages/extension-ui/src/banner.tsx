import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { X, Info, AlertTriangle, CheckCircle, XCircle } from "lucide-react"
import { cn } from "./lib/utils"

const bannerVariants = cva(
	"relative w-full rounded-lg border px-4 py-3 text-sm [&>svg+div]:translate-y-[-3px] [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4 [&>svg]:text-foreground [&>svg~*]:pl-7",
	{
		variants: {
			variant: {
				info: "bg-surface border-border text-text",
				success: "border-success/50 text-success bg-success/10 [&>svg]:text-success",
				warning: "border-warning/50 text-warning bg-warning/10 [&>svg]:text-warning",
				danger: "border-danger/50 text-danger bg-danger/10 [&>svg]:text-danger"
			}
		},
		defaultVariants: {
			variant: "info"
		}
	}
)

const variantIcons = {
	info: Info,
	success: CheckCircle,
	warning: AlertTriangle,
	danger: XCircle
}

export interface BannerProps
	extends React.HTMLAttributes<HTMLDivElement>,
	VariantProps<typeof bannerVariants> {
	title?: string
	description?: string
	onClose?: () => void
}

const Banner = React.forwardRef<HTMLDivElement, BannerProps>(
	({ className, variant = "info", title, description, children, onClose, ...props }, ref) => {
		const Icon = variantIcons[variant ?? "info"]
		const role = variant === "danger" || variant === "warning" ? "alert" : "status"

		return (
			<div
				ref={ref}
				role={role}
				className={cn(bannerVariants({ variant }), className)}
				{...props}
			>
				<Icon className="h-4 w-4" />
				<div className="flex-1">
					{title && <div className="font-medium leading-none tracking-tight">{title}</div>}
					{description && <div className="text-sm opacity-90 mt-1">{description}</div>}
					{children}
				</div>
				{onClose && (
					<button
						type="button"
						onClick={onClose}
						className="absolute right-2 top-2 rounded-md p-1 opacity-70 hover:opacity-100 transition-opacity"
						aria-label="Dismiss"
					>
						<X className="h-4 w-4" />
					</button>
				)}
			</div>
		)
	}
)

Banner.displayName = "Banner"

export { Banner, bannerVariants }
