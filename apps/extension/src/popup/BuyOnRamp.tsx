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
import { Button, Input } from '@keythings/extension-ui';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { AssetMovement, lib as AnchorLib, getDefaultResolverConfig } from '~/lib/platform/keeta-anchor';
import { secureLogger } from '~/lib/secure-logger';
import { fetchAccountCertificates } from '~/lib/certificate-service';
import { processTokenMetadata, useTokenService } from '~/lib/token-service';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { sanitizeUserInput } from '~/lib/ui-security';
import { Schema } from 'effect';
import type {
	AssetLocationLike,
	MovableAsset,
	AssetPair,
	Rail
} from '~/lib/platform/keeta-anchor';
import { Currency, getFlagSvg, type ISOCountryCode } from '@keetanetwork/currency-info';

type AssetMovementProvidersResult = NonNullable<
	Awaited<ReturnType<InstanceType<typeof AssetMovement.Client>['getProvidersForTransfer']>>
>;
type AssetMovementProvider = AssetMovementProvidersResult extends (infer Provider)[] ? Provider : never;

// Constants (matching ReceiveFlow/SendFlow)
const ASSET_MOVEMENT_KEETA_MAINNET_ID = 21378n;

const EU_FLAG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="20" viewBox="0 0 28 20" role="img" aria-label="EU flag"><rect width="28" height="20" rx="3" fill="#003399"/><g fill="#FFCC00" transform="translate(14 10)">${Array.from({ length: 12 })
	.map((_, idx) => {
		const angle = (idx * 30 * Math.PI) / 180;
		const x = Math.cos(angle) * 6.2;
		const y = Math.sin(angle) * 6.2;
		return `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="0.9"/>`;
	})
	.join('')}</g></svg>`;

// Funding method configuration
type FundingMethodId = 'usd-bank' | 'eur-bank';

type FundingMethod = {
	id: FundingMethodId;
	label: string;
	subtitle: string;
	icon: React.ReactNode;
	bankLocation?: AssetLocationLike;
	disabled?: boolean;
};

const FUNDING_METHODS: readonly FundingMethod[] = [
	{
		id: 'usd-bank',
		label: 'USD Bank Transfer',
		subtitle: 'ACH or Wire',
		icon: <Building2 size={20} />,
		bankLocation: 'bank-account:us' as AssetLocationLike
	},
	{
		id: 'eur-bank',
		label: 'EUR Bank Transfer',
		subtitle: 'SEPA',
		icon: <Building2 size={20} />,
		bankLocation: 'bank-account:iban-swift' as AssetLocationLike
	}
];

type OnRampStep = 'method' | 'amount' | 'instructions' | 'processing' | 'complete';

type BuyOnRampProps = {
	onNavigateToReceive?: () => void;
	onFooterChange?: (footer: React.ReactNode) => void;
	onNavigateToCertificates?: () => void;
};

// Quote response schema
const QuoteResponseSchema = Schema.Struct({
	rate: Schema.optional(Schema.String),
	estimatedReceive: Schema.optional(Schema.String),
	fee: Schema.optional(Schema.String),
	expiresAt: Schema.optional(Schema.Number)
});

type QuoteData = {
	readonly rate?: string;
	readonly estimatedReceive?: string;
	readonly fee?: string;
	readonly expiresAt?: number;
};

// Deposit instructions schema
const DepositInstructionsSchema = Schema.Struct({
	bankName: Schema.optional(Schema.String),
	accountName: Schema.optional(Schema.String),
	accountNumber: Schema.optional(Schema.String),
	routingNumber: Schema.optional(Schema.String),
	swiftCode: Schema.optional(Schema.String),
	iban: Schema.optional(Schema.String),
	reference: Schema.optional(Schema.String),
	memo: Schema.optional(Schema.String)
});

type DepositInstructions = {
	readonly bankName?: string;
	readonly accountName?: string;
	readonly accountNumber?: string;
	readonly routingNumber?: string;
	readonly swiftCode?: string;
	readonly iban?: string;
	readonly reference?: string;
	readonly memo?: string;
};

type SupportedBankConfig = {
	bankLocation: AssetLocationLike;
	currency: 'USD' | 'EUR' | null;
	rails: Rail[];
	receiveAssets: string[];
};

type ReceiveTokenOption = {
	assetId: string;
	label: string;
};

const bankLocationKey = (location: AssetLocationLike): string => String(location);

/**
 * BuyOnRamp content component - functionality to buy crypto using Anchor SDK providers.
 * Supports bank transfers (ACH, Wire, SEPA) and bridging from Base chain.
 */
export default function BuyOnRamp({ onNavigateToReceive, onFooterChange, onNavigateToCertificates }: BuyOnRampProps) {
	const { client, account, network } = useKeeta(
		(state) => ({
			client: state.client,
			account: state.account,
			network: state.network
		}),
		shallow
	);

	const { baseTokenAddress, getTokenMetadata } = useTokenService();
	const accountAddress = account?.publicKeyString?.toString?.() ?? '';

	const [bankFlagIcons, setBankFlagIcons] = useState<{ usd?: string; eur?: string }>({});
	useEffect(() => {
		let cancelled = false;

		const euDataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(EU_FLAG_SVG)}`;
		setBankFlagIcons((prev) => (prev.eur ? prev : { ...prev, eur: euDataUrl }));

		getFlagSvg('US' as ISOCountryCode)
			.then((svg) => {
				if (cancelled) {
					return;
				}
				const dataUrl = `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
				setBankFlagIcons((prev) => ({ ...prev, usd: dataUrl }));
			})
			.catch(() => {
				// ignore - fallback to default icon
			});

		return () => {
			cancelled = true;
		};
	}, []);

	// Step management
	const [step, setStep] = useState<OnRampStep>('method');
	const [selectedMethod, setSelectedMethod] = useState<FundingMethod | null>(null);
	const [selectedRail, setSelectedRail] = useState<Rail | ''>('');
	const [selectedReceiveAsset, setSelectedReceiveAsset] = useState<string>('');

	// Form state
	const [amount, setAmount] = useState('');
	const [amountError, setAmountError] = useState<string | null>(null);

	// Loading states
	const [loading, setLoading] = useState(true);
	const [providersChecked, setProvidersChecked] = useState(false);
	const [providers, setProviders] = useState<AssetMovementProvider[]>([]);
	const [bankConfigByLocation, setBankConfigByLocation] = useState<Record<string, SupportedBankConfig>>({});
	const [receiveTokenOptions, setReceiveTokenOptions] = useState<ReceiveTokenOption[]>([]);
	const [availableRails, setAvailableRails] = useState<Rail[]>([]);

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
			const config = getDefaultResolverConfig(client);
			const resolver = new AnchorLib.Resolver(config);
			return new AssetMovement.Client(client, { resolver });
		} catch (error) {
			secureLogger.warn('Failed to initialize asset movement client in BuyOnRamp', error);
			// Fallback to default client if resolver initialization fails
			try {
				return new AssetMovement.Client(client);
			} catch {
				return null;
			}
		}
	}, [client]);

	const normalizedNetwork: 'test' | 'main' | null =
		network === 'test' || network === 'main' ? network : null;

	const extractSupportedBankConfig = useCallback((nextProviders: AssetMovementProvider[], bankLocation: AssetLocationLike): SupportedBankConfig => {
		const rails = new Set<Rail>();
		const currencies = new Set<string>();
		const receiveAssets = new Set<string>();
		const isCurrencyCode = (value: unknown): value is string => typeof value === 'string' && /^[A-Z]{3}$/.test(value);
		const isFiatRail = (value: Rail): boolean => !value.endsWith('_SEND') && !value.startsWith('EVM_') && !value.startsWith('SOLANA_') && !value.startsWith('BITCOIN_') && !value.startsWith('TRON_') && value !== 'EVM_CALL';

		for (const provider of nextProviders) {
			for (const supported of provider.serviceInfo.supportedAssets ?? []) {
				for (const path of supported.paths ?? []) {
					for (const asset of path.pair ?? []) {
						const railsMeta = asset.rails;
						if (railsMeta && typeof railsMeta === 'object') {
							const inbound = 'inbound' in railsMeta ? railsMeta.inbound : undefined;
							const outbound = 'outbound' in railsMeta ? railsMeta.outbound : undefined;
							const common = 'common' in railsMeta ? railsMeta.common : undefined;
							// A rail is now either the bare identifier or an object carrying it
							// alongside transfer estimates, so unwrap before matching.
							for (const railEntry of [...(inbound ?? []), ...(outbound ?? []), ...(common ?? [])]) {
								const rail = typeof railEntry === 'string' ? railEntry : railEntry.rail;
								if (isFiatRail(rail)) {
									rails.add(rail);
								}
							}
						}
					}
				}

				const asset = supported.asset as unknown;
				if (Array.isArray(asset) && asset.length === 2) {
					const [left, right] = asset as [unknown, unknown];
					if (isCurrencyCode(left) && typeof right === 'string' && !isCurrencyCode(right)) {
						currencies.add(left);
						receiveAssets.add(right);
					} else if (isCurrencyCode(right) && typeof left === 'string' && !isCurrencyCode(left)) {
						currencies.add(right);
						receiveAssets.add(left);
					}
				}
			}
		}

		const currency = currencies.size === 1
			? ((Array.from(currencies)[0] as 'USD' | 'EUR') ?? null)
			: null;

		return {
			bankLocation,
			currency,
			rails: Array.from(rails),
			receiveAssets: Array.from(receiveAssets)
		};
	}, []);

	const getPaymentRailsForLocation = useCallback((bankLocation: AssetLocationLike, rails: Rail[]): Rail[] => {
		const locationKey = bankLocationKey(bankLocation);
		if (locationKey.includes(':us')) {
			return rails.filter((rail) => rail === 'ACH' || rail === 'WIRE');
		}
		if (locationKey.includes('iban-swift')) {
			return rails.filter((rail) => rail === 'SEPA_PUSH');
		}
		return rails;
	}, []);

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
				const keetaLocation: AssetLocationLike = `chain:keeta:${ASSET_MOVEMENT_KEETA_MAINNET_ID}` as AssetLocationLike;
				const bankLocations = Array.from(

					new Set(
						FUNDING_METHODS
							.map((m) => m.bankLocation)
							.filter((value): value is AssetLocationLike => typeof value === 'string')
					)
				);

				const providerResults = await Promise.all(
					bankLocations.map(async (bankLocation) => {
						const found = await assetMovementClient.getProvidersForTransfer({
							from: bankLocation,
							to: keetaLocation
						});
						return { bankLocation, providers: found ?? [] };
					})
				);

				const allProviders = providerResults.flatMap((entry) => entry.providers);
				setProviders(allProviders);

				const nextConfigByLocation: Record<string, SupportedBankConfig> = {};
				for (const entry of providerResults) {
					nextConfigByLocation[bankLocationKey(entry.bankLocation)] = extractSupportedBankConfig(entry.providers, entry.bankLocation);
				}
				setBankConfigByLocation(nextConfigByLocation);
			} catch (error) {
				secureLogger.warn('Error checking on-ramp providers', error);
				setProviders([]);
				setBankConfigByLocation({});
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

	useEffect(() => {
		if (quoteRefreshIntervalRef.current) {
			clearInterval(quoteRefreshIntervalRef.current);
			quoteRefreshIntervalRef.current = null;
		}
		setQuote(null);
		setQuoteError(null);
		setQuoteLoading(false);
	}, [amount, selectedReceiveAsset, selectedRail, step]);

	// Handle method selection
	const handleMethodSelect = (method: FundingMethod) => {
		if (method.disabled) return;

		// if (method.id === 'bridge-base') block removed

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
		if (!selectedMethod || !selectedMethod.bankLocation) return;
		if (!selectedRail) {
			setAmountError('Select a payment method.');
			return;
		}
		if (!selectedReceiveAsset) {
			setAmountError('Select a token to receive.');
			return;
		}

		const numericAmount = parseFloat(amount.replace(/,/g, ''));
		if (isNaN(numericAmount) || numericAmount <= 0) {
			setAmountError('Enter a valid amount.');
			return;
		}

		// Check KYC
		const hasKyc = await ensureKycVerified();
		if (!hasKyc) {
			setAmountError('Identity verification is required for bank deposits. Click "Get Verified" below to start verification.');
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

			const supportedConfig = bankConfigByLocation[bankLocationKey(selectedMethod.bankLocation)];
			const currency = supportedConfig?.currency;
			if (!currency) {
				setDepositError('Unable to determine currency for this payment method.');
				return;
			}

			const currencyPrecision = (() => {
				try {
					const info = new Currency(currency);
					const parsed = Number.parseInt(info.precision, 10);
					return Number.isFinite(parsed) ? parsed : 2;
				} catch {
					return 2;
				}
			})();
			const scale = 10 ** currencyPrecision;
			const scaled = Math.round(numericAmount * scale);
			const value = BigInt(scaled).toString();

			const keetaLocation: AssetLocationLike = `chain:keeta:${ASSET_MOVEMENT_KEETA_MAINNET_ID}` as AssetLocationLike;
			const bankLocation = selectedMethod.bankLocation;
			const assetPair: AssetPair = {
				from: currency as unknown as MovableAsset,
				to: selectedReceiveAsset as unknown as MovableAsset
			};

			const foundProviders = await assetMovementClient.getProvidersForTransfer({
				asset: assetPair,
				from: bankLocation,
				to: keetaLocation,
				rail: selectedRail
			});

			if (!foundProviders || foundProviders.length === 0) {
				setDepositError('No providers available for the selected token and payment method.');
				return;
			}

			const provider = foundProviders[0];
			const transfer = await provider.initiateTransfer({
				asset: assetPair,
				from: { location: bankLocation },
				to: {
					location: keetaLocation,
					recipient: accountAddress
				},
				value,
				allowedRails: [selectedRail]
			});

			setTransferId(transfer.transferID);
			const bankInstruction = transfer.instructions.find((inst) => inst.type === selectedRail);
			if (!bankInstruction || !('account' in bankInstruction)) {
				setDepositError('Provider did not return bank deposit instructions.');
				return;
			}

			const account = bankInstruction.account;
			const accountName = account.accountOwner.type === 'individual'
				? `${account.accountOwner.firstName} ${account.accountOwner.lastName}`
				: account.accountOwner.type === 'business'
					? account.accountOwner.businessName
					: account.accountOwner.beneficiaryName;

			const resolvedAccountNumber = (() => {
				if (account.accountType === 'us') {
					return account.accountNumber;
				}
				if (account.accountType === 'iban-swift') {
					return account.accountNumber ?? account.iban;
				}
				if (account.accountType === 'clabe') {
					return account.accountNumber;
				}
				return undefined;
			})();

			setDepositInstructions({
				// Not every bank-account variant carries a bank name (bcr-pay does not).
				bankName: 'bankName' in account ? account.bankName : undefined,
				accountName,
				accountNumber: resolvedAccountNumber,
				routingNumber: account.accountType === 'us' ? account.routingNumber : undefined,
				iban: account.accountType === 'iban-swift' ? account.iban : undefined,
				swiftCode: account.accountType === 'iban-swift' ? account.bic : undefined,
				reference: bankInstruction.depositMessage,
				memo: undefined
			});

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
						currency: selectedMethod?.bankLocation
							? bankConfigByLocation[bankLocationKey(selectedMethod.bankLocation)]?.currency
							: null
					},
					() => {
						void chrome.runtime.lastError;
					}
				);
			} catch (error) {
				void error;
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
			// Bridge from Base removed


			if (normalizedNetwork !== 'main') {
				return {
					...method,
					subtitle: `${method.subtitle} · Mainnet only`,
					disabled: true
				};
			}

			const supportedConfig = method.bankLocation
				? bankConfigByLocation[bankLocationKey(method.bankLocation)]
				: undefined;
			const disabled = !supportedConfig || supportedConfig.receiveAssets.length === 0 || supportedConfig.rails.length === 0;
			return {
				...method,
				disabled: method.disabled || disabled
			};
		});
	}, [bankConfigByLocation, normalizedNetwork]);

	useEffect(() => {
		if (step !== 'amount' || !selectedMethod || !selectedMethod.bankLocation) {
			setReceiveTokenOptions([]);
			setAvailableRails([]);
			return;
		}
		const config = bankConfigByLocation[bankLocationKey(selectedMethod.bankLocation)];
		if (!config) {
			setReceiveTokenOptions([]);
			setAvailableRails([]);
			return;
		}
		const nextRails = getPaymentRailsForLocation(config.bankLocation, config.rails);
		setAvailableRails(nextRails);
		if (nextRails.length > 0 && (!selectedRail || !nextRails.includes(selectedRail))) {
			setSelectedRail(nextRails[0]);
		}
		if (config.receiveAssets.length > 0 && (!selectedReceiveAsset || !config.receiveAssets.includes(selectedReceiveAsset))) {
			setSelectedReceiveAsset(config.receiveAssets[0]);
		}

		let cancelled = false;
		const loadTokenLabels = async () => {
			const results = await Promise.all(
				config.receiveAssets.map(async (assetId: string) => {
					try {
						const processed = await processTokenMetadata(
							assetId,
							undefined,
							undefined,
							baseTokenAddress,
							getTokenMetadata
						);
						return { assetId, label: processed.ticker || processed.name || assetId };
					} catch {
						return { assetId, label: assetId };
					}
				})
			);

			if (!cancelled) {
				setReceiveTokenOptions(results);
			}
		};
		void loadTokenLabels();
		return () => {
			cancelled = true;
		};
	}, [bankConfigByLocation, baseTokenAddress, getPaymentRailsForLocation, getTokenMetadata, selectedMethod, selectedReceiveAsset, selectedRail, step]);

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
									className="token-card token-card--clickable buy-onramp-method-card"
									onClick={() => handleMethodSelect(method)}
									disabled={method.disabled}
								>
									<div className="token-card-icon" aria-hidden="true">
										{method.id === 'usd-bank' && bankFlagIcons.usd ? (
											<img src={bankFlagIcons.usd} alt="" />
										) : method.id === 'eur-bank' && bankFlagIcons.eur ? (
											<img src={bankFlagIcons.eur} alt="" />
										) : (
											method.icon
										)}
									</div>
									<div className="token-card-meta">
										<span className="token-card-name">{method.label}</span>
										<span className="token-card-symbol">{method.subtitle}</span>
									</div>
									<div className="token-card-amount" aria-hidden="true">
										<ChevronDown size={16} style={{ transform: 'rotate(-90deg)' }} />
									</div>
								</button>
							))}
						</div>

						{kycStatus === 'unverified' && normalizedNetwork === 'main' && (
							onNavigateToCertificates ? (
								<button
									type="button"
									className="token-card token-card--clickable buy-onramp-method-card mt-3 w-full text-left border-warning-border bg-warning-bg"
									onClick={onNavigateToCertificates}
								>
									<div className="token-card-icon text-warning" aria-hidden="true">
										<ShieldCheck size={20} />
									</div>
									<div className="token-card-meta">
										<span className="token-card-name text-text">
											Identity Verification Required
										</span>
										<span className="token-card-symbol">Tap to get verified</span>
									</div>
									<div className="token-card-amount" aria-hidden="true">
										<ChevronDown size={16} className="rotate-[-90deg] text-muted" />
									</div>
								</button>
							) : (
								<div className="settings-toggle-text" style={{ marginTop: 12 }}>
									<p className="text-warning">
										<ShieldCheck size={14} className="inline mr-1" />
										Identity verification required for bank deposits.
									</p>
								</div>
							)
						)}
					</div>
				</div>
			</div>
		);
	}

	// Render amount input
	if (step === 'amount' && selectedMethod) {
		const supportedConfig = selectedMethod.bankLocation
			? bankConfigByLocation[bankLocationKey(selectedMethod.bankLocation)]
			: undefined;
		const currency = supportedConfig?.currency ?? 'USD';
		const currencySymbol = currency === 'EUR' ? '€' : '$';
		const rails = supportedConfig?.rails ?? [];
		const selectableRails = rails.length ? rails : [];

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

						<div className="settings-toggle-text" style={{ marginBottom: 12 }}>
							<p style={{ marginBottom: 8 }}>Receive token</p>
							<select
								value={selectedReceiveAsset}
								onChange={(event) => setSelectedReceiveAsset(event.target.value)}
								className="flex h-9 w-full rounded-md border border-border bg-transparent px-3 py-1 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
							>
								{receiveTokenOptions.map((token) => (
									<option key={token.assetId} value={token.assetId}>
										{token.label}
									</option>
								))}
							</select>
						</div>

						<div className="settings-toggle-text" style={{ marginBottom: 12 }}>
							<p style={{ marginBottom: 8 }}>Payment method</p>
							<select
								value={selectedRail}
								onChange={(event) => setSelectedRail(event.target.value as Rail)}
								className="flex h-9 w-full rounded-md border border-border bg-transparent px-3 py-1 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
							>
								{selectableRails.map((rail: Rail) => (
									<option key={rail} value={rail}>
										{rail}
									</option>
								))}
							</select>
						</div>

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
							<span className="currency-code">{currency}</span>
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
		const supportedConfig = selectedMethod.bankLocation
			? bankConfigByLocation[bankLocationKey(selectedMethod.bankLocation)]
			: undefined;
		const currency = supportedConfig?.currency ?? 'USD';
		const currencySymbol = currency === 'EUR' ? '€' : '$';

		return (
			<div className="buy-onramp-content">
				<div className="unified-page-header">
					<button type="button" className="back-button" onClick={handleBack}>
						<ArrowLeft size={20} />
					</button>
					<div>
						<h1>Deposit instructions</h1>
						<p>Send {currency} to this bank account</p>
					</div>
				</div>

				<div className="wallet-settings-groups">
					<div className="wallet-settings-item deposit-instructions">
						<div className="deposit-amount-banner">
							<span className="deposit-amount-label">Send exactly</span>
							<span className="deposit-amount-value">
								{currencySymbol}{amount} {currency}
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
								{selectedRail === 'WIRE' ? 'the same day' : '1-3 business days'}.
							</p>
						</div>
					</div>
				</div>
			</div>
		);
	}

	// Render completion
	if (step === 'complete') {
		const selectedReceiveLabel = receiveTokenOptions.find((option) => option.assetId === selectedReceiveAsset)?.label
			?? selectedReceiveAsset
			?? 'your selected token';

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
							Your bank transfer is being processed. Once we receive your deposit, {selectedReceiveLabel} will be credited to your wallet automatically.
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
