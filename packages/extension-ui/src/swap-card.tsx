import * as React from "react"
import { ChevronDown } from "lucide-react"
import { cn } from "./lib/utils"
import { Spinner } from "./spinner"
import { Card } from "./card"

// Re-export TokenRow type reference - consumers should import from ~/types/token
export interface SwapCardProps extends React.HTMLAttributes<HTMLDivElement> {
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
			className,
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
			renderTokenIcon,
			...props
		},
		ref
	) => {
		return (
			<Card ref={ref} className={cn("swap-card", className)} {...props}>
				<div className="swap-card-header">
					<span className="swap-label">{label}</span>
					{isInput && onMaxClick ? (
						<button
							type="button"
							className="swap-balance swap-balance--clickable"
							onClick={onMaxClick}
						>
							{balance}
						</button>
					) : (
						<span className="swap-balance">{balance}</span>
					)}
				</div>

				<div className="swap-input-row">
					{isInput ? (
						<input
							className="swap-amount-input"
							type="text"
							inputMode="decimal"
							pattern="[0-9]*[.,]?[0-9]*"
							placeholder={placeholder}
							value={amount}
							onChange={onAmountChange}
						/>
					) : (
						<div className="swap-amount-display-wrapper">
							<span className="swap-amount-display">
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
							"swap-token-pill",
							tokenLoading && "opacity-50 cursor-not-allowed"
						)}
						onClick={onTokenClick}
						disabled={tokenLoading}
					>
						<div className="swap-token-icon">
							{tokenLoading ? (
								<Spinner size="sm" aria-label="Loading tokens" />
							) : token ? (
								renderTokenIcon(token)
							) : null}
						</div>
						<span className="swap-token-symbol">{token?.ticker || "Select"}</span>
						<ChevronDown className="swap-token-chevron" />
					</button>
				</div>

				{!isInput && !amountLoading && secondaryText && (
					<div className="swap-footer-row">
						<span className="swap-conversion-rate">{secondaryText}</span>
					</div>
				)}
			</Card>
		)
	}
)

SwapCard.displayName = "SwapCard"

export { SwapCard }
