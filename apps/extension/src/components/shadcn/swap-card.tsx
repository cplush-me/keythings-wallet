import * as React from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "~/lib/utils"
import { Spinner } from "./spinner"
import { Card } from "./card"

// Re-export TokenRow type reference - consumers should import from ~/types/token
export interface SwapCardProps {
	label: string
	token: any
	balance: string
	isInput?: boolean
	amount?: string
	amountLoading?: boolean
	tokenLoading?: boolean
	placeholder?: string
	secondaryText?: string | null
	onTokenClick: () => void
	onAmountChange?: (e: React.ChangeEvent<HTMLInputElement>) => void
	onMaxClick?: () => void
	renderTokenIcon: (token: any) => React.ReactNode
}

const SwapCard = React.forwardRef<HTMLDivElement, SwapCardProps>(
	(
		{
			label,
			token,
			balance,
			isInput = false,
			amount = "",
			amountLoading = false,
			tokenLoading = false,
			placeholder = "0",
			secondaryText = null,
			onTokenClick,
			onAmountChange,
			onMaxClick,
			renderTokenIcon
		},
		ref
	) => {
		return (
			<Card ref={ref} className="p-4 bg-surface">
				<div className="flex justify-between items-center mb-2">
					<span className="text-sm text-muted">{label}</span>
					{isInput && onMaxClick ? (
						<button
							type="button"
							className="text-sm text-accent hover:underline"
							onClick={onMaxClick}
						>
							{balance}
						</button>
					) : (
						<span className="text-sm text-muted">{balance}</span>
					)}
				</div>

				<div className="flex items-center gap-3">
					{isInput ? (
						<input
							className="flex-1 bg-transparent text-2xl font-medium outline-none placeholder:text-muted"
							type="text"
							inputMode="decimal"
							pattern="[0-9]*[.,]?[0-9]*"
							placeholder={placeholder}
							value={amount}
							onChange={onAmountChange}
						/>
					) : (
						<div className="flex-1">
							<span className="text-2xl font-medium">
								{amountLoading ? (
									<Spinner size="sm" aria-label="Fetching swap rate" />
								) : (
									amount || "0"
								)}
							</span>
						</div>
					)}

					<button
						type="button"
						className={cn(
							"flex items-center gap-2 rounded-full bg-bg px-3 py-2 text-sm font-medium transition-colors hover:bg-surface",
							tokenLoading && "opacity-50 cursor-not-allowed"
						)}
						onClick={onTokenClick}
						disabled={tokenLoading}
					>
						<div className="h-6 w-6 rounded-full overflow-hidden">
							{tokenLoading ? (
								<Spinner size="sm" aria-label="Loading tokens" />
							) : token ? (
								renderTokenIcon(token)
							) : null}
						</div>
						<span>{token?.ticker || "Select"}</span>
						<ChevronDown className="h-4 w-4 opacity-50" />
					</button>
				</div>

				{!isInput && !amountLoading && secondaryText && (
					<div className="mt-2">
						<span className="text-xs text-muted">{secondaryText}</span>
					</div>
				)}
			</Card>
		)
	}
)

SwapCard.displayName = "SwapCard"

export { SwapCard }
