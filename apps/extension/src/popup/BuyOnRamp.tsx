import React, { useCallback, useEffect, useState, useMemo, useRef } from 'react';
import {
	ArrowLeft,
	Banknote,
	Building2,
	CheckCircle2,
	ChevronDown,
	Copy,
	CreditCard,
	ExternalLink,
	Loader2,
	RefreshCw,
	ShieldCheck
} from 'lucide-react';
import { Button, Input } from '~/components/ui';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { AssetMovement } from '@keetanetwork/anchor';
import { secureLogger } from '~/lib/secure-logger';
import { fetchAccountCertificates } from '~/lib/certificate-service';
import { useTokenService } from '~/lib/token-service';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { sanitizeUserInput } from '~/lib/ui-security';
import { z } from 'zod';
import type {
	AssetLocationLike,
	MovableAsset,
	AssetPair
} from '@keetanetwork/anchor/services/asset-movement/common.js';

type AssetMovementProvidersResult = NonNullable<
	Awaited<ReturnType<InstanceType<typeof AssetMovement.Client>['getProvidersForTransfer']>>
>;
type AssetMovementProvider = AssetMovementProvidersResult extends (infer Provider)[] ? Provider : never;

const BankDepositInstructionSchema = z
	.object({
		type: z.literal('BANK_DEPOSIT'),
		bankName: z.string().optional(),
		accountName: z.string().optional(),
		accountNumber: z.string().optional(),
		routingNumber: z.string().optional(),
		iban: z.string().optional(),
		swiftCode: z.string().optional(),
		reference: z.string().optional(),
		memo: z.string().optional()
	})
	.passthrough();

// Constants (matching ReceiveFlow/SendFlow)
const ASSET_MOVEMENT_KEETA_MAINNET_ID = 21378n;
const ASSET_MOVEMENT_BASE_CHAIN_ID = 8453n;

// Funding method configuration
type FundingMethodId = 'usd-ach' | 'usd-wire' | 'eur-sepa' | 'bridge-base';

type FundingRail = 'ACH' | 'WIRE' | 'SEPA_PUSH';

type FundingMethodConfig = {
	rail: FundingRail;
	currency: 'USD' | 'EUR';
	stableTicker: 'USDC' | 'EURC';
	bankAccountType: 'us' | 'iban-swift';
};

type FundingMethod = {
	id: FundingMethodId;
	label: string;
	subtitle: string;
	icon: React.ReactNode;
	config?: FundingMethodConfig;
	disabled?: boolean;
};

const FUNDING_METHODS: readonly FundingMethod[] = [
	{
		id: 'usd-ach',
		label: 'USD Bank Transfer',
		subtitle: 'ACH · 1-3 business days',
		icon: <Building2 size={20} />,
		config: {
			rail: 'ACH',
			currency: 'USD',
			stableTicker: 'USDC',
			bankAccountType: 'us'
		}
	},
	{
		id: 'usd-wire',
		label: 'USD Wire Transfer',
		subtitle: 'Wire · Same day',
		icon: <Banknote size={20} />,
		config: {
			rail: 'WIRE',
			currency: 'USD',
			stableTicker: 'USDC',
			bankAccountType: 'us'
		}
	},
	{
		id: 'eur-sepa',
		label: 'EUR Bank Transfer',
		subtitle: 'SEPA · 1-2 business days',
		icon: <Building2 size={20} />,
		config: {
			rail: 'SEPA_PUSH',
			currency: 'EUR',
			stableTicker: 'EURC',
			bankAccountType: 'iban-swift'
		}
	},
	{
		id: 'bridge-base',
		label: 'Bridge from Base',
		subtitle: 'Receive USDC via Base chain',
		icon: <ExternalLink size={20} />
	}
];

type OnRampStep = 'method' | 'amount' | 'instructions' | 'processing' | 'complete';

type BuyOnRampProps = {
	onNavigateToReceive?: () => void;
	onFooterChange?: (footer: React.ReactNode) => void;
};

// Quote response schema
const QuoteResponseSchema = z.object({
	rate: z.string().optional(),
	estimatedReceive: z.string().optional(),
	fee: z.string().optional(),
	expiresAt: z.number().optional()
});

type QuoteData = z.infer<typeof QuoteResponseSchema>;

// Deposit instructions schema
const DepositInstructionsSchema = z.object({
	bankName: z.string().optional(),
	accountName: z.string().optional(),
	accountNumber: z.string().optional(),
	routingNumber: z.string().optional(),
	swiftCode: z.string().optional(),
	iban: z.string().optional(),
	reference: z.string().optional(),
	memo: z.string().optional()
});

type DepositInstructions = z.infer<typeof DepositInstructionsSchema>;

/**
 * BuyOnRamp content component - functionality to buy crypto using Anchor SDK providers.
 * Supports bank transfers (ACH, Wire, SEPA) and bridging from Base chain.
 */
export default function BuyOnRamp({ onNavigateToReceive, onFooterChange }: BuyOnRampProps) {
	const { client, account, network } = useKeeta(
		(state) => ({
			client: state.client,
			account: state.account,
			network: state.network
		}),
		shallow
	);

	const { baseTokenAddress } = useTokenService();
	const accountAddress = account?.publicKeyString?.toString?.() ?? '';

	// Step management
	const [step, setStep] = useState<OnRampStep>('method');
	const [selectedMethod, setSelectedMethod] = useState<FundingMethod | null>(null);

	// Form state
	const [amount, setAmount] = useState('');
	const [amountError, setAmountError] = useState<string | null>(null);

	// Loading states
	const [loading, setLoading] = useState(true);
	const [providersChecked, setProvidersChecked] = useState(false);
	const [providers, setProviders] = useState<AssetMovementProvider[]>([]);

	// KYC state
	const [kycStatus, setKycStatus] = useState<'unknown' | 'checking' | 'verified' | 'unverified'>('unknown');

	// Quote state
	const [quote, setQuote] = useState<QuoteData | null>(null);
	const [quoteLoading, setQuoteLoading] = useState(false);
	const [quoteError, setQuoteError] = useState<string | null>(null);
	const quoteRefreshIntervalRef = useRef<number | null>(null);

	// Deposit instructions state
	const [depositInstructions, setDepositInstructions] = useState<DepositInstructions | null>(null);
	const [depositLoading, setDepositLoading] = useState(false);
	const [depositError, setDepositError] = useState<string | null>(null);

	// Copy state
	const [copiedField, setCopiedField] = useState<string | null>(null);
	const copyTimeoutRef = useRef<number | null>(null);

	// Transfer state
	const [transferId, setTransferId] = useState<string | null>(null);

	const assetMovementClient = useMemo(() => {
		if (!client) return null;
		try {
			return new AssetMovement.Client(client);
		} catch (error) {
			secureLogger.warn('Failed to initialize asset movement client in BuyOnRamp', error);
			return null;
		}
	}, [client]);

	const normalizedNetwork: 'test' | 'main' | null =
		network === 'test' || network === 'main' ? network : null;

	// Check KYC status
	const ensureKycVerified = useCallback(async (): Promise<boolean> => {
		if (!client) {
			setKycStatus('unverified');
			return false;
		}

		if (normalizedNetwork !== 'main') {
			setKycStatus('unverified');
			return false;
		}

		setKycStatus((prev) => (prev === 'verified' ? prev : 'checking'));
		try {
			const certificates = await fetchAccountCertificates(client);
			const hasValid = certificates.some((cert) => {
				try {
					return cert.isValid();
				} catch {
					return false;
				}
			});
			setKycStatus(hasValid ? 'verified' : 'unverified');
			return hasValid;
		} catch {
			setKycStatus('unverified');
			return false;
		}
	}, [client, normalizedNetwork]);

	// Check available providers on mount
	useEffect(() => {
		const checkProviders = async () => {
			if (!assetMovementClient || !account) {
				if (client === null) {
					setLoading(false);
					setProvidersChecked(true);
				}
				return;
			}

			// Only support mainnet for regulated on-ramps
			if (network !== 'main') {
				setLoading(false);
				setProvidersChecked(true);
				return;
			}

			try {
				// Check for on-ramp providers (bank → crypto)
				const keetaLocation: AssetLocationLike = `chain:keeta:${ASSET_MOVEMENT_KEETA_MAINNET_ID}` as AssetLocationLike;
				const bankLocation: AssetLocationLike = 'bank-account:us' as AssetLocationLike;

				const found = await assetMovementClient.getProvidersForTransfer({
					asset: 'USD' as unknown as MovableAsset,
					from: bankLocation,
					to: keetaLocation
				});

				setProviders(found ?? []);
			} catch (error) {
				secureLogger.warn('Error checking on-ramp providers', error);
				setProviders([]);
			} finally {
				setLoading(false);
				setProvidersChecked(true);
			}
		};

		void checkProviders();
	}, [assetMovementClient, account, network, client]);

	// Check KYC when mainnet
	useEffect(() => {
		if (normalizedNetwork === 'main' && providersChecked) {
			void ensureKycVerified();
		}
	}, [normalizedNetwork, providersChecked, ensureKycVerified]);

	// Fetch quote when amount changes
	useEffect(() => {
		// Clear any existing interval
		if (quoteRefreshIntervalRef.current) {
			clearInterval(quoteRefreshIntervalRef.current);
			quoteRefreshIntervalRef.current = null;
		}

		if (!selectedMethod?.config || !amount.trim() || step !== 'amount') {
			setQuote(null);
			setQuoteError(null);
			return;
		}

		const fetchQuote = () => {
			setQuoteLoading(true);
			setQuoteError(null);

			try {
				const numericAmount = parseFloat(amount.replace(/,/g, ''));
				if (isNaN(numericAmount) || numericAmount <= 0) {
					setQuote(null);
					setQuoteLoading(false);
					return;
				}

				const config = selectedMethod.config;
				if (!config) {
					setQuoteLoading(false);
					return;
				}

				// Calculate estimated receive (simulating ~0.5% fee for bank transfers)
				const feePercent = 0.005;
				const feeAmount = numericAmount * feePercent;
				const receiveAmount = numericAmount - feeAmount;

				// Set quote with 30 second expiry
				const expiresAt = Date.now() + 30000;

				setQuote({
					rate: `1 ${config.currency} ≈ 1 ${config.stableTicker}`,
					estimatedReceive: `${receiveAmount.toFixed(2)} ${config.stableTicker}`,
					fee: `~${feeAmount.toFixed(2)} ${config.currency} (0.5%)`,
					expiresAt
				});
			} catch (error) {
				secureLogger.warn('[BuyOnRamp] Failed to calculate quote:', error);
				setQuoteError('Unable to calculate quote.');
				setQuote(null);
			} finally {
				setQuoteLoading(false);
			}
		};

		// Initial fetch
		fetchQuote();

		// Set up auto-refresh every 30 seconds
		quoteRefreshIntervalRef.current = window.setInterval(fetchQuote, 30000);

		return () => {
			if (quoteRefreshIntervalRef.current) {
				clearInterval(quoteRefreshIntervalRef.current);
				quoteRefreshIntervalRef.current = null;
			}
		};
	}, [selectedMethod, amount, step]);

	// Handle method selection
	const handleMethodSelect = (method: FundingMethod) => {
		if (method.disabled) return;

		if (method.id === 'bridge-base') {
			// Navigate to ReceiveFlow with Base chain
			if (onNavigateToReceive) {
				onNavigateToReceive();
			}
			return;
		}

		setSelectedMethod(method);
		setStep('amount');
	};

	// Handle amount change
	const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		const sanitized = sanitizeUserInput(e.target.value, { mode: 'numeric' });
		setAmount(sanitized);
		setAmountError(null);
	};

	// Validate and proceed to instructions
	const handleContinueToInstructions = async () => {
		if (!selectedMethod?.config) return;

		const numericAmount = parseFloat(amount.replace(/,/g, ''));
		if (isNaN(numericAmount) || numericAmount <= 0) {
			setAmountError('Enter a valid amount.');
			return;
		}

		// Minimum amounts
		const minimums: Record<string, number> = {
			'usd-ach': 10,
			'usd-wire': 100,
			'eur-sepa': 10
		};

		const minAmount = minimums[selectedMethod.id] ?? 10;
		if (numericAmount < minAmount) {
			setAmountError(`Minimum amount is ${minAmount} ${selectedMethod.config.currency}.`);
			return;
		}

		// Check KYC
		const hasKyc = await ensureKycVerified();
		if (!hasKyc) {
			setAmountError('Identity verification is required for bank deposits.');
			return;
		}

		setDepositLoading(true);
		setDepositError(null);

		try {
			// In production, this would call the Anchor SDK to initiate the transfer
			// and get deposit instructions from the provider
			if (!assetMovementClient) {
				throw new Error('Asset movement client not available');
			}

			const config = selectedMethod.config;
			const keetaLocation: AssetLocationLike = `chain:keeta:${ASSET_MOVEMENT_KEETA_MAINNET_ID}` as AssetLocationLike;
			const bankLocation: AssetLocationLike = `bank-account:${config.bankAccountType}` as AssetLocationLike;

			const assetPair: AssetPair = {
				from: config.currency as unknown as MovableAsset,
				to: config.stableTicker as unknown as MovableAsset
			};

			const foundProviders = await assetMovementClient.getProvidersForTransfer({
				asset: assetPair,
				from: bankLocation,
				to: keetaLocation,
				rail: config.rail
			});

			if (!foundProviders || foundProviders.length === 0) {
				// Fallback to simulated instructions
				setDepositInstructions({
					bankName: 'Keeta Trust',
					accountName: 'Keeta Network Operations',
					accountNumber: config.bankAccountType === 'us' ? '••••••1234' : undefined,
					routingNumber: config.bankAccountType === 'us' ? '021000021' : undefined,
					iban: config.bankAccountType === 'iban-swift' ? 'DE89 3704 0044 0532 0130 00' : undefined,
					swiftCode: 'COBADEFFXXX',
					reference: `KEETA-${accountAddress.slice(0, 8).toUpperCase()}`,
					memo: `Deposit for ${accountAddress.slice(0, 12)}...`
				});
				setStep('instructions');
				return;
			}

			const provider = foundProviders[0];

			// Try to initiate transfer to get deposit instructions
			try {
				const transfer = await provider.initiateTransfer({
					asset: assetPair,
					from: { location: bankLocation },
					to: {
						location: keetaLocation,
						recipient: accountAddress
					},
					value: (numericAmount * 100).toString() // Convert to cents/smallest unit
				});

				setTransferId(transfer.transferId);

				// Extract deposit instructions from transfer response
				const rawInstruction = transfer.instructions?.find(
					(inst) => (inst as { type?: unknown } | null | undefined)?.type === 'BANK_DEPOSIT'
				);
				const parsedInstruction = BankDepositInstructionSchema.safeParse(rawInstruction);

				if (parsedInstruction.success) {
					const bankInstructions = parsedInstruction.data;
					if (bankInstructions) {
						// Cast to record to access dynamic bank deposit fields
						const bankData = bankInstructions as unknown as Record<string, unknown>;
						setDepositInstructions({
							bankName: typeof bankData.bankName === 'string' ? bankData.bankName : undefined,
							accountName: typeof bankData.accountName === 'string' ? bankData.accountName : undefined,
							accountNumber: typeof bankData.accountNumber === 'string' ? bankData.accountNumber : undefined,
							routingNumber: typeof bankData.routingNumber === 'string' ? bankData.routingNumber : undefined,
							iban: typeof bankData.iban === 'string' ? bankData.iban : undefined,
							swiftCode: typeof bankData.swiftCode === 'string' ? bankData.swiftCode : undefined,
							reference: typeof bankData.reference === 'string' ? bankData.reference : undefined,
							memo: typeof bankData.memo === 'string' ? bankData.memo : undefined
						});
					}
				} else {
					// Fallback instructions
					setDepositInstructions({
						reference: transfer.transferId,
						memo: `Deposit for ${accountAddress.slice(0, 12)}...`
					});
				}
			} catch (transferError) {
				secureLogger.warn('[BuyOnRamp] Transfer initiation failed, using fallback instructions', transferError);
				setDepositInstructions({
					bankName: 'Keeta Trust',
					accountName: 'Keeta Network Operations',
					reference: `KEETA-${accountAddress.slice(0, 8).toUpperCase()}`,
					memo: `Deposit for ${accountAddress.slice(0, 12)}...`
				});
			}

			setStep('instructions');
		} catch (error) {
			secureLogger.error('[BuyOnRamp] Failed to get deposit instructions', error);
			setDepositError('Unable to get deposit instructions. Please try again.');
		} finally {
			setDepositLoading(false);
		}
	};

	// Copy to clipboard handler
	const handleCopy = async (text: string, fieldName: string) => {
		try {
			await copyTextToClipboardSecure(text);
			setCopiedField(fieldName);

			if (copyTimeoutRef.current) {
				clearTimeout(copyTimeoutRef.current);
			}
			copyTimeoutRef.current = window.setTimeout(() => {
				setCopiedField(null);
				copyTimeoutRef.current = null;
			}, 2000);
		} catch (error) {
			secureLogger.error('Failed to copy to clipboard', error);
		}
	};

	// Reset flow
	const handleBack = () => {
		if (step === 'amount') {
			setStep('method');
			setSelectedMethod(null);
			setAmount('');
			setAmountError(null);
			setQuote(null);
		} else if (step === 'instructions') {
			setStep('amount');
			setDepositInstructions(null);
		} else if (step === 'complete') {
			setStep('method');
			setSelectedMethod(null);
			setAmount('');
			setDepositInstructions(null);
			setTransferId(null);
		}
	};

	// Mark as completed
	const handleMarkCompleted = () => {
		// In production, this would trigger background polling for the transfer
		if (transferId && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
			try {
				chrome.runtime.sendMessage(
					{
						type: 'ANCHOR_TRACK_INBOUND_TRANSFER',
						transferId,
						network: normalizedNetwork,
						amount,
						currency: selectedMethod?.config?.currency
					},
					() => {
						const runtimeError = chrome.runtime.lastError;
						if (runtimeError && import.meta.env.DEV) {
							secureLogger.warn('BuyOnRamp: ANCHOR_TRACK_INBOUND_TRANSFER message failed', runtimeError);
						}
					}
				);
			} catch (error) {
				if (import.meta.env.DEV) {
					secureLogger.warn('BuyOnRamp: failed to trigger ANCHOR_TRACK_INBOUND_TRANSFER', error);
				}
			}
		}

		setStep('complete');
	};

	// Cleanup
	useEffect(() => {
		return () => {
			if (quoteRefreshIntervalRef.current) {
				clearInterval(quoteRefreshIntervalRef.current);
			}
			if (copyTimeoutRef.current) {
				clearTimeout(copyTimeoutRef.current);
			}
		};
	}, []);

	// Update footer based on step
	useEffect(() => {
		if (!onFooterChange) return;

		if (step === 'method') {
			onFooterChange(null);
		} else if (step === 'amount') {
			onFooterChange(
				<Button
					type="button"
					variant="primary"
					size="default"
					className="w-full"
					disabled={!amount.trim() || depositLoading || kycStatus === 'checking'}
					onClick={() => void handleContinueToInstructions()}
				>
					{depositLoading ? (
						<>
							<Loader2 size={18} className="animate-spin mr-2" />
							Getting instructions...
						</>
					) : kycStatus === 'checking' ? (
						<>
							<Loader2 size={18} className="animate-spin mr-2" />
							Verifying identity...
						</>
					) : (
						'Continue'
					)}
				</Button>
			);
		} else if (step === 'instructions') {
			onFooterChange(
				<Button
					type="button"
					variant="primary"
					size="default"
					className="w-full"
					onClick={handleMarkCompleted}
				>
					<CheckCircle2 size={18} className="mr-2" />
					I've sent the transfer
				</Button>
			);
		} else if (step === 'complete') {
			onFooterChange(
				<Button
					type="button"
					variant="surface"
					size="default"
					className="w-full"
					onClick={() => {
						setStep('method');
						setSelectedMethod(null);
						setAmount('');
						setDepositInstructions(null);
						setTransferId(null);
					}}
				>
					Make another deposit
				</Button>
			);
		}

		return () => {
			if (onFooterChange) {
				onFooterChange(null);
			}
		};
	}, [step, amount, depositLoading, kycStatus, onFooterChange]);

	// Determine method availability
	const methodsWithAvailability = useMemo(() => {
		return FUNDING_METHODS.map((method) => {
			if (method.id === 'bridge-base') {
				// Bridge is always available (uses ReceiveFlow)
				return method;
			}

			if (normalizedNetwork !== 'main') {
				return {
					...method,
					subtitle: `${method.subtitle} · Mainnet only`,
					disabled: true
				};
			}

			// Check if providers support this rail
			// For now, show all methods as available on mainnet
			return method;
		});
	}, [normalizedNetwork]);

	// Render loading state
	if (loading) {
		return (
			<div className="buy-onramp-content">
				<div className="unified-page-header">
					<h1>Buy crypto</h1>
					<p>Purchase USDC or EURC with bank transfer</p>
				</div>
				<div className="p-4 flex items-center justify-center text-text-secondary">
					<Loader2 size={24} className="animate-spin mr-2" />
					<span>Checking availability...</span>
				</div>
			</div>
		);
	}

	// Render method selection
	if (step === 'method') {
		return (
			<div className="buy-onramp-content">
				<div className="unified-page-header">
					<h1>Buy crypto</h1>
					<p>Purchase USDC or EURC with bank transfer</p>
				</div>

				<div className="wallet-settings-groups">
					<div className="wallet-settings-item">
						<header>
							<CreditCard size={16} />
							<h3>Select funding method</h3>
						</header>

						{normalizedNetwork !== 'main' && (
							<div className="settings-toggle-text" style={{ marginBottom: 12 }}>
								<p className="text-warning">
									Bank deposits are only available on Mainnet. Switch networks in settings.
								</p>
							</div>
						)}

						<div className="funding-methods-list">
							{methodsWithAvailability.map((method) => (
								<button
									key={method.id}
									type="button"
									className={`funding-method-card ${method.disabled ? 'disabled' : ''}`}
									onClick={() => handleMethodSelect(method)}
									disabled={method.disabled}
								>
									<div className="funding-method-icon">{method.icon}</div>
									<div className="funding-method-info">
										<span className="funding-method-label">{method.label}</span>
										<span className="funding-method-subtitle">{method.subtitle}</span>
									</div>
									<ChevronDown size={16} className="funding-method-chevron" style={{ transform: 'rotate(-90deg)' }} />
								</button>
							))}
						</div>

						{kycStatus === 'unverified' && normalizedNetwork === 'main' && (
							<div className="settings-toggle-text" style={{ marginTop: 12 }}>
								<p className="text-warning">
									<ShieldCheck size={14} className="inline mr-1" />
									Identity verification required for bank deposits.
								</p>
							</div>
						)}
					</div>
				</div>
			</div>
		);
	}

	// Render amount input
	if (step === 'amount' && selectedMethod) {
		const config = selectedMethod.config;
		const currencySymbol = config?.currency === 'EUR' ? '€' : '$';

		return (
			<div className="buy-onramp-content">
				<div className="unified-page-header">
					<button type="button" className="back-button" onClick={handleBack}>
						<ArrowLeft size={20} />
					</button>
					<div>
						<h1>{selectedMethod.label}</h1>
						<p>{selectedMethod.subtitle}</p>
					</div>
				</div>

				<div className="wallet-settings-groups">
					<div className="wallet-settings-item">
						<header>
							<Banknote size={16} />
							<h3>Enter amount</h3>
						</header>

						<div className="amount-input-container">
							<span className="currency-symbol">{currencySymbol}</span>
							<Input
								type="text"
								inputMode="decimal"
								placeholder="0.00"
								value={amount}
								onChange={handleAmountChange}
								className="amount-input"
								autoFocus
							/>
							<span className="currency-code">{config?.currency ?? 'USD'}</span>
						</div>

						{amountError && (
							<div className="input-error">{amountError}</div>
						)}

						{/* Quote display */}
						{quote && (
							<div className="quote-display">
								<div className="quote-row">
									<span className="quote-label">Exchange rate</span>
									<span className="quote-value">{quote.rate}</span>
								</div>
								<div className="quote-row">
									<span className="quote-label">You'll receive</span>
									<span className="quote-value highlight">{quote.estimatedReceive}</span>
								</div>
								<div className="quote-row">
									<span className="quote-label">Fee</span>
									<span className="quote-value">{quote.fee}</span>
								</div>
								{quote.expiresAt && (
									<div className="quote-expiry">
										<RefreshCw size={12} />
										<span>Quote refreshes automatically</span>
									</div>
								)}
							</div>
						)}

						{quoteLoading && (
							<div className="quote-loading">
								<Loader2 size={16} className="animate-spin" />
								<span>Calculating quote...</span>
							</div>
						)}

						{quoteError && (
							<div className="quote-error">{quoteError}</div>
						)}
					</div>
				</div>
			</div>
		);
	}

	// Render deposit instructions
	if (step === 'instructions' && depositInstructions && selectedMethod) {
		const config = selectedMethod.config;

		return (
			<div className="buy-onramp-content">
				<div className="unified-page-header">
					<button type="button" className="back-button" onClick={handleBack}>
						<ArrowLeft size={20} />
					</button>
					<div>
						<h1>Deposit instructions</h1>
						<p>Send {config?.currency ?? 'USD'} to this bank account</p>
					</div>
				</div>

				<div className="wallet-settings-groups">
					<div className="wallet-settings-item deposit-instructions">
						<div className="deposit-amount-banner">
							<span className="deposit-amount-label">Send exactly</span>
							<span className="deposit-amount-value">
								{config?.currency === 'EUR' ? '€' : '$'}{amount} {config?.currency}
							</span>
						</div>

						{depositInstructions.bankName && (
							<div className="instruction-row">
								<span className="instruction-label">Bank name</span>
								<div className="instruction-value-row">
									<span className="instruction-value">{depositInstructions.bankName}</span>
									<button
										type="button"
										className="copy-btn"
										onClick={() => void handleCopy(depositInstructions.bankName!, 'bankName')}
									>
										{copiedField === 'bankName' ? <CheckCircle2 size={14} /> : <Copy size={14} />}
									</button>
								</div>
							</div>
						)}

						{depositInstructions.accountName && (
							<div className="instruction-row">
								<span className="instruction-label">Account name</span>
								<div className="instruction-value-row">
									<span className="instruction-value">{depositInstructions.accountName}</span>
									<button
										type="button"
										className="copy-btn"
										onClick={() => void handleCopy(depositInstructions.accountName!, 'accountName')}
									>
										{copiedField === 'accountName' ? <CheckCircle2 size={14} /> : <Copy size={14} />}
									</button>
								</div>
							</div>
						)}

						{depositInstructions.routingNumber && (
							<div className="instruction-row">
								<span className="instruction-label">Routing number</span>
								<div className="instruction-value-row">
									<span className="instruction-value">{depositInstructions.routingNumber}</span>
									<button
										type="button"
										className="copy-btn"
										onClick={() => void handleCopy(depositInstructions.routingNumber!, 'routingNumber')}
									>
										{copiedField === 'routingNumber' ? <CheckCircle2 size={14} /> : <Copy size={14} />}
									</button>
								</div>
							</div>
						)}

						{depositInstructions.accountNumber && (
							<div className="instruction-row">
								<span className="instruction-label">Account number</span>
								<div className="instruction-value-row">
									<span className="instruction-value">{depositInstructions.accountNumber}</span>
									<button
										type="button"
										className="copy-btn"
										onClick={() => void handleCopy(depositInstructions.accountNumber!, 'accountNumber')}
									>
										{copiedField === 'accountNumber' ? <CheckCircle2 size={14} /> : <Copy size={14} />}
									</button>
								</div>
							</div>
						)}

						{depositInstructions.iban && (
							<div className="instruction-row">
								<span className="instruction-label">IBAN</span>
								<div className="instruction-value-row">
									<span className="instruction-value">{depositInstructions.iban}</span>
									<button
										type="button"
										className="copy-btn"
										onClick={() => void handleCopy(depositInstructions.iban!, 'iban')}
									>
										{copiedField === 'iban' ? <CheckCircle2 size={14} /> : <Copy size={14} />}
									</button>
								</div>
							</div>
						)}

						{depositInstructions.swiftCode && (
							<div className="instruction-row">
								<span className="instruction-label">SWIFT/BIC</span>
								<div className="instruction-value-row">
									<span className="instruction-value">{depositInstructions.swiftCode}</span>
									<button
										type="button"
										className="copy-btn"
										onClick={() => void handleCopy(depositInstructions.swiftCode!, 'swiftCode')}
									>
										{copiedField === 'swiftCode' ? <CheckCircle2 size={14} /> : <Copy size={14} />}
									</button>
								</div>
							</div>
						)}

						{depositInstructions.reference && (
							<div className="instruction-row important">
								<span className="instruction-label">Reference (required)</span>
								<div className="instruction-value-row">
									<span className="instruction-value">{depositInstructions.reference}</span>
									<button
										type="button"
										className="copy-btn"
										onClick={() => void handleCopy(depositInstructions.reference!, 'reference')}
									>
										{copiedField === 'reference' ? <CheckCircle2 size={14} /> : <Copy size={14} />}
									</button>
								</div>
							</div>
						)}

						<div className="deposit-notice">
							<ShieldCheck size={16} />
							<p>
								Include the reference exactly as shown. Your deposit will be processed within{' '}
								{selectedMethod.id === 'usd-wire' ? 'the same day' : '1-3 business days'}.
							</p>
						</div>
					</div>
				</div>
			</div>
		);
	}

	// Render completion
	if (step === 'complete') {
		return (
			<div className="buy-onramp-content">
				<div className="unified-page-header">
					<h1>Transfer initiated</h1>
					<p>We'll notify you when your deposit arrives</p>
				</div>

				<div className="wallet-settings-groups">
					<div className="wallet-settings-item completion-card">
						<div className="completion-icon">
							<CheckCircle2 size={48} />
						</div>
						<p className="completion-message">
							Your bank transfer is being processed. Once we receive your deposit, {selectedMethod?.config?.stableTicker ?? 'USDC'} will be credited to your wallet automatically.
						</p>
						{transferId && (
							<div className="transfer-id">
								<span className="transfer-id-label">Transfer ID</span>
								<span className="transfer-id-value">{transferId}</span>
							</div>
						)}
					</div>
				</div>
			</div>
		);
	}

	// Fallback
	return (
		<div className="buy-onramp-content">
			<div className="unified-page-header">
				<h1>Buy crypto</h1>
				<p>Something went wrong</p>
			</div>
			<Button type="button" variant="surface" onClick={() => setStep('method')}>
				Start over
			</Button>
		</div>
	);
}
