import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Flame, Loader2 } from 'lucide-react';
import { Button, Input } from '@keythings/extension-ui';
import ActionButton from './ActionButton';
import { formatSupplyAmount } from '~/features/tokens/model/token-supply';
import { parseDecimalStringToBigInt } from '~/lib/keeta-amount-utils';
import type { TokenFieldType } from '~/types/token';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import type * as KeetaNet from '~/lib/platform/keetanet-client';
import { PopupShellAction } from './PopupShellAction';
import { PopupPageHeader } from './PopupPageHeader';
import { showToast } from '~/lib/ui-store';
import { secureLogger } from '~/lib/secure-logger';

interface BurnTokensPageProps {
	selectedToken: {
		address: string;
		name?: string;
		ticker?: string;
		decimalPlaces?: number;
		fieldType?: TokenFieldType;
	};
	supplyState: {
		total: bigint;
		unallocated: bigint;
		decimalPlaces: number;
		fieldType: TokenFieldType;
	} | null;
	client?: KeetaNet.UserClient;
	isNativeToken?: boolean;
	onBack: () => void;
	onConfirm: (amount: bigint) => Promise<void>;
}

export const BurnTokensPage: React.FC<BurnTokensPageProps> = ({
	selectedToken,
	supplyState,
	client,
	isNativeToken,
	onBack,
	onConfirm
}) => {
	const [amount, setAmount] = useState('');
	const [error, setError] = useState('');
	const [isLoading, setIsLoading] = useState(false);
	const inputRef = useRef<HTMLInputElement>(null);

	const selectedTokenAddress = selectedToken?.address;

	const decimals = supplyState?.decimalPlaces || selectedToken?.decimalPlaces || 8;

	secureLogger.debug('BurnTokensPage - supply state', {
		total: supplyState?.total?.toString(),
		unallocated: supplyState?.unallocated?.toString(),
		decimalPlaces: decimals,
		fieldType: supplyState?.fieldType
	});

	// Parse amount for fee calculation
	const amountBigInt = useMemo(() => {
		if (!amount) return undefined;

		const sanitizedAmount = amount.replace(/,/g, '').trim();
		if (!sanitizedAmount) return undefined;

		try {
			return parseDecimalStringToBigInt(sanitizedAmount, decimals);
		} catch {
			return undefined;
		}
	}, [amount, decimals]);

	const { fee, feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
		client,
		operation: 'burn',
		tokenAddress: selectedTokenAddress,
		amount: amountBigInt
	});
	
	const rawMaxAmount = supplyState?.unallocated || 0n;
	
	// If native token, we must reserve balance for fee
	const maxAmount = useMemo(() => {
		if (!isNativeToken) return rawMaxAmount;
		const feeAmount = BigInt(fee || '0');
		return rawMaxAmount > feeAmount ? rawMaxAmount - feeAmount : 0n;
	}, [rawMaxAmount, isNativeToken, fee]);

	const fieldType: TokenFieldType = supplyState?.fieldType ?? selectedToken?.fieldType ?? 'decimalPlaces';
	const tokenSymbol = selectedToken?.ticker?.toString() || 'tokens';
	const _tokenName = selectedToken?.name || tokenSymbol.toUpperCase();
	const tokenAddress = selectedToken?.address;
	const _shortAddress = tokenAddress
		? `${tokenAddress.slice(0, 8)}…${tokenAddress.slice(-6)}`
		: '';

	useEffect(() => {
		setAmount('');
		setError('');
		setIsLoading(false);
		// Focus the input when the page loads
		setTimeout(() => inputRef.current?.focus(), 100);
	}, []);

	const handlePercentageClick = (percentage: number) => {
		if (maxAmount === 0n) return;

		const percentageBigInt = (maxAmount * BigInt(percentage)) / 100n;
		const formattedAmount = formatSupplyAmount(percentageBigInt, decimals, fieldType);
		setAmount(formattedAmount);
		setError('');
	};

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();

		const sanitizedAmount = amount.replace(/,/g, '').trim();
		if (!sanitizedAmount) {
			setError('Amount is required');
			return;
		}

		let rawAmount: bigint;
		try {
			rawAmount = parseDecimalStringToBigInt(sanitizedAmount, decimals);
		} catch {
			setError('Invalid amount format');
			return;
		}

		if (rawAmount <= 0n) {
			setError('Amount must be greater than 0');
			return;
		}

		if (maxAmount !== undefined && rawAmount > maxAmount) {
			const maxUserAmount = formatSupplyAmount(maxAmount, decimals, fieldType);
			// For native token, explain why the max is lower (fee reservation)
			const errorMessage = isNativeToken 
				? `Amount cannot exceed ${maxUserAmount} ${tokenSymbol} (reserving fee)`
				: `Amount cannot exceed ${maxUserAmount} ${tokenSymbol}`;
			setError(errorMessage);
			showToast(errorMessage, 'error');
			return;
		}

		secureLogger.debug('Burn submission', {
			displayAmount: amount,
			rawAmount: rawAmount.toString(),
			decimals,
			maxAmount: maxAmount.toString()
		});

		setIsLoading(true);
		try {
			await onConfirm(rawAmount);
			onBack();
		} catch (err) {
			secureLogger.error('Burn operation error:', err);
		} finally {
			setIsLoading(false);
		}
	};

	const handleKeyDown = (e: React.KeyboardEvent) => {
		if (e.key === 'Escape') {
			onBack();
		}
	};

	const formId = 'burnTokensForm';

	const footer = (
		<>
			<div className="operation-fee-row">
				<span className="operation-fee-label">Operation Fee:</span>
				<span className="operation-fee-value">
					{!isFeeEnabled
						? '-'
						: feeLoading
							? <span className="btn-spinner" role="status" aria-label="Calculating fee" />
							: feeError
								? 'Error'
								: (feeKta ?? '—')}
				</span>
			</div>
			<ActionButton
				type="submit"
				form={formId}
				label={isLoading ? 'Burning...' : 'Confirm Burn'}
				icon={isLoading ? <Loader2 size={16} className="animate-spin" /> : <Flame size={16} />}
				variant="danger"
				fullWidth
				disabled={isLoading || !!error || !amount}
			/>
		</>
	);

	return (
		<PopupShellAction
			title="Burn Tokens"
			titleIcon={<Flame size={16} />}
			onBack={onBack}
			footer={footer}
			className="token-form-page"
		>
			<div className="token-form-layout">
				<PopupPageHeader
					title="Burn Tokens"
					subtitle="Permanently destroy tokens from the unallocated supply"
				/>

				{/* Token Supply Summary */}
				{supplyState && (
					<div className="token-supply-summary-card">
						<div className="token-supply-summary">
							<div className="token-supply-summary-row">
								<span className="token-supply-summary-label">Total Supply</span>
								<span className="token-supply-summary-value">
									{(() => {
										const s = supplyState;
										if (!s) return '0';
										return formatSupplyAmount(s.total || 0n, s.decimalPlaces, s.fieldType);
									})()}
								</span>
							</div>
							<div className="token-supply-summary-divider"></div>
							<div className="token-supply-summary-subrow">
								<span className="token-supply-summary-sub-label">Distributed</span>
								<span className="token-supply-summary-sub-value">
									{(() => {
										const s = supplyState;
										if (!s) return '0';
										const total = s.total || 0n;
										const distributed = total - s.unallocated;
										const formattedDistributed = formatSupplyAmount(distributed, s.decimalPlaces, s.fieldType);
										const distributedPercent = total > 0n
											? `${Number((distributed * 10000n) / total) / 100}%`
											: '0%';
										return `${formattedDistributed} (${distributedPercent})`;
									})()}
								</span>
							</div>
							<div className="token-supply-summary-subrow">
								<span className="token-supply-summary-sub-label">Unallocated</span>
								<span className="token-supply-summary-sub-value">
									{(() => {
										const s = supplyState;
										if (!s) return '0';
										const total = s.total || 0n;
										const formattedUnallocated = formatSupplyAmount(s.unallocated, s.decimalPlaces, s.fieldType);
										const unallocatedPercent = total > 0n
											? `${Number((s.unallocated * 10000n) / total) / 100}%`
											: '0%';
										return `${formattedUnallocated} (${unallocatedPercent})`;
									})()}
								</span>
							</div>
						</div>
					</div>
				)}

				<div className="token-form-body">
					<form
						id={formId}
						onSubmit={handleSubmit}
						onKeyDown={handleKeyDown}
						className="developer-form token-form"
					>
						<div className="token-form-fields">
							<div className="token-field-section">
								{maxAmount && (
									<div className="token-input-max-hint-section">
										<span
											className="token-input-max-hint clickable-max"
											onClick={() => {
												const maxUserAmount = formatSupplyAmount(maxAmount, decimals, fieldType);
												setAmount(maxUserAmount);
												setError('');
											}}
										>
											Maximum: {formatSupplyAmount(maxAmount, decimals, fieldType)} {tokenSymbol}
										</span>
									</div>
								)}

								<div className="send-amount-input-container">
									<Input
										type="text"
										value={amount}
										onChange={(e) => {
											setAmount(e.target.value);
											setError('');
										}}
										className={`send-amount-input ${error ? 'input-error-text' : ''}`}
										placeholder="0.00"
										ref={inputRef}
										disabled={isLoading}
										autoComplete="off"
										inputMode="decimal"
									/>
									<div className="send-token-selector">
										<span className="send-token-symbol">{tokenSymbol}</span>
									</div>
								</div>

								{error && <p className="field-error">{error}</p>}

								{maxAmount > 0n && (
									<div className="token-percentage-buttons">
										<Button
											type="button"
											onClick={() => handlePercentageClick(10)}
											className="token-percentage-btn"
											variant="surface"

										>
											-10%
										</Button>
										<Button
											type="button"
											onClick={() => handlePercentageClick(25)}
											className="token-percentage-btn"
											variant="surface"

										>
											-25%
										</Button>
										<Button
											type="button"
											onClick={() => handlePercentageClick(50)}
											className="token-percentage-btn"
											variant="surface"

										>
											-50%
										</Button>
										<Button
											type="button"
											onClick={() => handlePercentageClick(100)}
											className="token-percentage-btn"
											variant="surface"

										>
											-100%
										</Button>
									</div>
								)}

								<div className="token-field-hint">
									<span className="token-field-hint-icon">ℹ</span>
									Tokens will be permanently destroyed and removed from the supply.
								</div>
							</div>
						</div>
					</form>
				</div>
			</div>
		</PopupShellAction>
	);
};
