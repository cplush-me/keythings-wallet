import React from 'react';
import { ChevronDown } from 'lucide-react';
import type { TokenRow } from '~/types/token';
import { Spinner } from './spinner';

export interface SwapCardProps {
	label: string;
	token: TokenRow | null;
	balance: string;
	isInput?: boolean;
	amount?: string;
	amountLoading?: boolean;
	tokenLoading?: boolean; // Shows spinner on token selector when loading
	placeholder?: string;
	secondaryText?: string | null;
	onTokenClick: () => void;
	onAmountChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
	onMaxClick?: () => void;
	renderTokenIcon: (token: TokenRow) => React.ReactNode;
}

export const SwapCard = React.forwardRef<HTMLDivElement, SwapCardProps>(({
	label,
	token,
	balance,
	isInput = false,
	amount = '',
	amountLoading = false,
	tokenLoading = false,
	placeholder = '0',
	secondaryText = null,
	onTokenClick,
	onAmountChange,
	onMaxClick,
	renderTokenIcon
}, ref) => {
	return(
		<div ref={ref} className="swap-card">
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
							{amountLoading ? <Spinner size="sm" aria-label="Fetching swap rate" /> : amount || '0'}
						</span>
					</div>
				)}
				<button
					type="button"
					className="swap-token-pill"
					onClick={onTokenClick}
					disabled={tokenLoading}
				>
					<div className="swap-token-icon">
						{tokenLoading ? (
							<Spinner size="sm" aria-label="Loading tokens" />
						) : token ? renderTokenIcon(token) : null}
					</div>
					<span className="swap-token-symbol">{token?.ticker || 'Select'}</span>
					<ChevronDown size={16} className="swap-token-chevron" />
				</button>
			</div>

			<div className="swap-footer-row">
				{!isInput && !amountLoading && secondaryText && (
					<span className="swap-conversion-rate">{secondaryText}</span>
				)}
			</div>
		</div>
	);
});

SwapCard.displayName = 'SwapCard';

