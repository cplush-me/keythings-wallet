import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	ArrowLeft,
	Building2,
	CheckCircle2,
	ChevronDown,
	Clock,
	Coins,
	CreditCard,
	Eye,
	EyeOff,
	LockKeyhole,
	Loader2,
	Plus,
	Search,
	Send as SendIcon,
	Settings,
	ShieldAlert,
	UserRoundPlus,
	Wallet,
	X,
	BadgeCheck
} from 'lucide-react';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import {
	AssetMovement,
	AssetMovementErrors,
	KeetaAnchorUserValidationError,
	lib as AnchorLib,
	getDefaultResolverConfig
} from '~/lib/platform/keeta-anchor';
import { Schema, Either } from 'effect';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { getWalletSettings } from '~/lib/settings';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
import { createOptimisticHistoryEntry, OPERATION_TYPES } from '~/lib/optimistic-history';
import type { HistoryEntryDB } from '~/lib/db';

// Use provider unlock to ensure client/account are restored correctly
// Duplicate import removed
import {
	createFallbackTokenIcon,
	formatTokenAmount,
	formatTokenAmountWithCommas,
	getBaseTokenIcon,
	getTokenIconDataUrl,
	getTokenIconFromMetadata,
	parseDecimalStringToBigInt
} from '~/lib/keeta-amount-utils';
import { useTokenService, processTokenMetadata, useBaseTokenInfo } from '~/lib/token-service';
import type { TokenFieldType, TokenRow } from '~/types/token';
import { getActiveWalletName } from '~/lib/wallet-info';
import { getContacts, type ContactRecord } from '~/features/contacts/model';
import {
	detectAndReportFormTampering,
	sanitizeAndReportInput,
	sanitizeUserInput
} from '~/lib/ui-security';
import { useFocusTrap } from '~/lib/use-focus-trap';
import { securityMonitor } from '~/lib/security-monitor';
import { BackButton, Banner, Button, Input } from '@keythings/extension-ui';
import ActionButton from './components/ActionButton';
import AutoFitText from './components/AutoFitText';
import { PopupPageHeader } from './components/PopupPageHeader';
import { FromSelector } from './components/FromSelector';

import { PayoutMethodStep } from './components/PayoutMethodStep';
import './styles/pages/send-grouped-form.css';
import { PopupShellAction } from './components/PopupShellAction';
import { SlideUpPanel } from './components/SlideUpPanel';
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION } from './hooks/useSlidingPanels';
import { secureLogger } from '~/lib/secure-logger';
import { getProfileInfo, type ProfileInfo } from '~/lib/profile-update';
import { useContactProfile } from '~/lib/profile-cache';
import { fetchAccountCertificates } from '~/lib/certificate-service';
import { getFlagSvg, type ISOCountryCode } from '@keetanetwork/currency-info';
import { showToast } from '~/lib/ui-store';
import type {
	MovableAsset,
	AssetPair,
	AssetLocationLike,
	KeetaAssetMovementAnchorInitiateTransferClientRequest,
	AssetTransferInstructions,
	BankAccountAddressResolved,
	RecipientResolved
} from '~/lib/platform/keeta-anchor';

const shortAddress = (value: string): string =>
	value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

import {
	PROCESSING_ANIMATION_URL as PROCESSING_AVATAR_URL,
	NETWORK_ICONS,
	getCryptoIconUrl
} from './lib/assets';
import { getDefaultResolverTokens } from '~/lib/resolvers';
const KEETA_NETWORK_ICON_URL = NETWORK_ICONS.keeta;
const BASE_NETWORK_ICON_URL = NETWORK_ICONS.base;
const ETHEREUM_NETWORK_ICON_URL = NETWORK_ICONS.ethereum;

const EU_FLAG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="20" viewBox="0 0 28 20" role="img" aria-label="EU flag"><rect width="28" height="20" rx="3" fill="#003399"/><g fill="#FFCC00" transform="translate(14 10)">${Array.from({ length: 12 })
	.map((_, idx) => {
		const angle = (idx * 30 * Math.PI) / 180;
		const x = Math.cos(angle) * 6.2;
		const y = Math.sin(angle) * 6.2;
		return `<circle cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="0.9"/>`;
	})
	.join('')}</g></svg>`;

const ASSET_MOVEMENT_KEETA_MAINNET_ID = 21378n;
const ASSET_MOVEMENT_KEETA_TESTNET_ID = 1413829460n;
const ASSET_MOVEMENT_BASE_CHAIN_ID = 8453n;

const SupportedAssetsSchema = Schema.Array(
	Schema.Struct({
		asset: Schema.optional(Schema.Union(Schema.String, Schema.Array(Schema.String))),
		paths: Schema.optional(
			Schema.Array(
				Schema.Struct({
					pair: Schema.Array(
						Schema.Struct({
							id: Schema.String,
							location: Schema.optional(Schema.String),
							rails: Schema.optional(
								Schema.Struct({
									inbound: Schema.optional(Schema.Array(Schema.String)),
									outbound: Schema.optional(Schema.Array(Schema.String)),
									common: Schema.optional(Schema.Array(Schema.String))
								})
							)
						})
					).pipe(Schema.filter((a) => a.length === 2))
				})
			)
		)
	})
);

const EVM_CHAIN_LABELS: Record<string, { name: string; iconUrl?: string }> = {
	'1': { name: 'Ethereum', iconUrl: NETWORK_ICONS.ethereum },
	'11155111': { name: 'Ethereum Sepolia', iconUrl: NETWORK_ICONS.ethereum },
	'137': { name: 'Polygon', iconUrl: NETWORK_ICONS.polygon },
	'80002': { name: 'Polygon Amoy', iconUrl: NETWORK_ICONS.polygon },
	'42161': { name: 'Arbitrum One', iconUrl: NETWORK_ICONS.arbitrum },
	'421614': { name: 'Arbitrum Sepolia', iconUrl: NETWORK_ICONS.arbitrum },
	'43114': { name: 'Avalanche C-Chain', iconUrl: NETWORK_ICONS.avalanche },
	'43113': { name: 'Avalanche Fuji', iconUrl: NETWORK_ICONS.avalanche },
	'8453': { name: 'Base', iconUrl: BASE_NETWORK_ICON_URL },
	'84532': { name: 'Base Sepolia', iconUrl: BASE_NETWORK_ICON_URL }
};

const parseChainLocation = (location: string): { chainType: string; chainId: string } | null => {
	if (!location.startsWith('chain:')) {
		return null;
	}
	const [prefix, chainType, ...rest] = location.split(':');
	if (prefix !== 'chain' || !chainType || rest.length === 0) {
		return null;
	}
	return { chainType, chainId: rest.join(':') };
};

const getChainMeta = (location: string): { name: string; iconUrl?: string } => {
	const parsed = parseChainLocation(location);
	if (!parsed) {
		return { name: location };
	}

	if (parsed.chainType === 'evm') {
		const known = EVM_CHAIN_LABELS[parsed.chainId];
		if (known) {
			return known;
		}
		return { name: `EVM ${parsed.chainId}` };
	}

	if (parsed.chainType === 'solana') {
		return { name: 'Solana', iconUrl: NETWORK_ICONS.solana };
	}
	if (parsed.chainType === 'bitcoin') {
		return { name: 'Bitcoin', iconUrl: NETWORK_ICONS.bitcoin };
	}
	if (parsed.chainType === 'tron') {
		const label = parsed.chainId === 'mainnet' ? 'Tron' : `Tron (${parsed.chainId})`;
		return { name: label, iconUrl: NETWORK_ICONS.tron };
	}

	return { name: parsed.chainType.toUpperCase() };
};

const TOKEN_SELECTION_ERROR = 'Select a token to send.';

type PayoutMethodType = 'internal-keeta' | 'anchor-network' | 'bank';

type PayoutMethodId = string;

type BankPayoutRail = 'ACH' | 'WIRE' | 'SEPA_PUSH';

type BankPayoutConfig = {
	rail: BankPayoutRail;
	currency: 'USD' | 'EUR';
	stableTicker: 'USDC' | 'EURC';
	bankAccountType: 'us' | 'iban-swift';
};

type PayoutMethod = {
	id: PayoutMethodId;
	type: PayoutMethodType;
	label: string;
	group: 'network' | 'bank';
	subtitle?: string;
	iconUrl?: string;
	bankConfig?: BankPayoutConfig;
	disabled?: boolean;
};

const DEFAULT_PAYOUT_METHODS: readonly PayoutMethod[] = [
	{
		id: 'keeta-internal',
		type: 'internal-keeta',
		label: 'Keeta Network',
		group: 'network',
		iconUrl: KEETA_NETWORK_ICON_URL
	}
];

const DEFAULT_PAYOUT_METHOD_ID: PayoutMethodId = 'keeta-internal';

type PayoutFilter = 'all' | 'network' | 'bank';

const EVM_ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/;

const getEip55ChecksumAddress = (address: string): string => {
	const stripped = address.replace(/^0x/, '');
	const lower = stripped.toLowerCase();
	const hash = bytesToHex(keccak_256(new TextEncoder().encode(lower)));
	let out = '0x';

	for (let idx = 0; idx < lower.length; idx += 1) {
		const char = lower[idx] ?? '';
		if (char >= '0' && char <= '9') {
			out += char;
			continue;
		}
		const nibble = Number.parseInt(hash[idx] ?? '0', 16);
		out += nibble >= 8 ? char.toUpperCase() : char;
	}

	return out;
};

const isValidEvmAddress = (value: string): boolean => {
	if (!EVM_ADDRESS_REGEX.test(value)) {
		return false;
	}

	const stripped = value.slice(2);
	if (/^0{40}$/.test(stripped)) {
		return false;
	}

	const lower = `0x${stripped.toLowerCase()}`;
	const upper = `0x${stripped.toUpperCase()}`;
	if (value === lower || value === upper) {
		return true;
	}

	return value === getEip55ChecksumAddress(value);
};

const EvmAddressSchema = Schema.Trim.pipe(
	Schema.filter((value): value is string => isValidEvmAddress(value), {
		message: () => 'Enter a valid Base address.'
	})
);

const BeneficiaryNameSchema = Schema.Trim.pipe(Schema.minLength(1));
const BankNameSchema = Schema.Trim.pipe(Schema.minLength(1));
const DigitsSchema = Schema.Trim.pipe(Schema.pattern(/^\d+$/));
const UsRoutingNumberSchema = DigitsSchema.pipe(Schema.minLength(9));
const UsAccountNumberSchema = DigitsSchema.pipe(Schema.minLength(4));
const IbanSchema = Schema.Trim.pipe(Schema.minLength(8));
const BicSchema = Schema.Trim.pipe(Schema.minLength(8));

export type SendStep = 'payout' | 'form' | 'review' | 'password' | 'processing' | 'result';

const SEND_STEP_FLOW: readonly SendStep[] = ['payout', 'form', 'review', 'password', 'processing', 'result'];

type SendFlowProps = {
	accountAddress: string;
	tokens: TokenRow[];
	malformedTokens: TokenRow[];
	baseTokenAddress: string;
	selectedTokenAddress?: string | null;
	initialToAddress?: string | null;
	initialToName?: string | null;
	initialAmount?: string | null;
	initialStep?: SendStep; // Allow starting at a specific step (e.g., 'review' for tips)
	initialReviewData?: ReviewData; // Pre-populated review data for direct review step
	onInitialDataApplied?: () => void;
	onClose: () => void;
	onComplete: () => Promise<void>;
	onNavigateToAddContact: (
		prefillAddress?: string,
		currentState?: { to?: string; amount?: string; tokenAddress?: string | null }
	) => void;
	onNavigateToSettings: () => void;
	onFooterChange?: (footer: React.ReactNode) => void;
};

type BankAccountTypeDetail = 'checking' | 'savings';

type BankDestinationState = {
	beneficiaryName: string;
	bankName: string;
	accountNumber: string;
	routingNumber: string;
	accountTypeDetail: BankAccountTypeDetail;
	iban: string;
	bic: string;
};

type SendFormState = {
	to: string;
	toName?: string; // Contact name for display
	amount: string;
	tokenAddress: string | null;
	payoutMethodId: PayoutMethodId;
	bankDestination: BankDestinationState;
};

type SendFormErrors = Partial<Record<
	keyof SendFormState |
	'form' |
	'password' |
	'bankBeneficiaryName' |
	'bankName' |
	'bankAccountNumber' |
	'bankRoutingNumber' |
	'bankAccountTypeDetail' |
	'bankIban' |
	'bankBic',
	string
>>;

export type ReviewData = {
	to: string;
	toName?: string; // Contact name for display
	payoutMethodId: PayoutMethodId;
	token: TokenRow;
	amount: bigint;
	displayAmount: string;
	availableBalance: bigint;
	availableDisplay: string;
	remainingDisplay: string;
	decimals: number;
	fieldType: TokenFieldType;
	riskLevel: 'low' | 'medium' | 'high' | 'critical';
	riskMessages: string[];
};

type RiskInput = {
	amount: bigint;
	availableBalance: bigint; // balance for the selected token
	token: TokenRow;
	hasOtherHoldings?: boolean; // whether wallet holds other assets with non-zero balance
};

type SubmitTransactionOptions = {
	lockAfter?: boolean;
};

const computeRisk = ({ amount, availableBalance, token, hasOtherHoldings = false }: RiskInput): {
	riskLevel: 'low' | 'medium' | 'high' | 'critical';
	riskMessages: string[];
} => {
	const warnings: string[] = [];
	let level: 'low' | 'medium' | 'high' | 'critical' = 'low';

	if (availableBalance === 0n || amount === 0n) {
		return { riskLevel: 'low', riskMessages: ['Transaction appears safe.'] };
	}

	const basisPoints = Number((amount * 10000n) / availableBalance);
	const percent = basisPoints / 100;

	if (percent >= 95) {
		if (hasOtherHoldings) {
			warnings.push('This will empty your balance of this token.');
			level = 'high';
		} else {
			warnings.push('This transfer will almost drain your wallet.');
			level = 'critical';
		}
	} else if (percent >= 90) {
		warnings.push('This will use most of your balance of this token.');
		level = 'high';
	} else if (percent >= 75) {
		warnings.push('Large transfer relative to balance detected. Double-check the recipient.');
		level = 'medium';
	}

	if (availableBalance - amount < 0n) {
		warnings.push('Transfer exceeds your available balance.');
		level = 'critical';
	}

	if (token.isMalformed) {
		warnings.push('Token metadata could not be verified. Proceed with caution.');
		if (level === 'high') level = 'critical';
		else if (level === 'low') level = 'medium';
	}

	if (!token.ticker) {
		warnings.push('Token symbol is missing. Ensure this is the correct asset.');
		level = level === 'high' ? 'high' : 'medium';
	}

	if (percent >= 50 && level === 'low') {
		warnings.push('Significant portion of wallet balance is being moved.');
		level = 'medium';
	}

	// Provide context for low-risk transactions
	if (level === 'low' && warnings.length === 0) {
		if (percent < 10) {
			warnings.push('Small transaction relative to your balance.');
		} else if (percent < 25) {
			warnings.push('Moderate transaction amount.');
		} else {
			warnings.push('Transaction appears safe based on current balance.');
		}
	}

	return { riskLevel: level, riskMessages: warnings };
};

const isTokenRow = (token: TokenRow | null | undefined): token is TokenRow =>
	Boolean(token && typeof token.token === 'string');

// Utility function to prepare review data for tip transactions

const ReviewAddressDisplay: React.FC<{
	client: KeetaNet.UserClient | null;
	address: string;
	fallbackName?: string;
	network?: string;
}> = ({ client, address, fallbackName, network }) => {
	const profile = useContactProfile(client, address, network);

	const displayName = (profile?.displayName && profile.displayName !== 'Anonymous')
		? profile.displayName
		: (fallbackName || shortAddress(address));

	const avatarUrl = profile?.avatar
		? (profile.avatar.format === 'svg'
			? `data:image/svg+xml;utf8,${encodeURIComponent(profile.avatar.data)}`
			: `data:image/webp;base64,${profile.avatar.data}`)
		: null;

	return (
		<div className="send-review-address-row">
			<div className="send-review-info">
				<span className="send-review-name" title={displayName}>{displayName}</span>
				<div className="send-review-short-address">
					<Wallet size={12} className="send-review-address-icon" />
					<span>{shortAddress(address)}</span>
				</div>
			</div>
			<div className="send-review-avatar">
				{avatarUrl ? (
					<img src={avatarUrl} alt="" className="send-review-avatar-image" />
				) : (
					<div className="send-review-avatar-placeholder">
						<Wallet size={16} />
					</div>
				)}
			</div>
		</div>
	);
};

const CachedContactItem: React.FC<{
	contact: ContactRecord;
	onSelect: (contact: ContactRecord) => void;
	getNetworkIconUrl: (network?: ContactRecord['network']) => string;
	client: KeetaNet.UserClient | null;
}> = ({ contact, onSelect, getNetworkIconUrl, client }) => {
	const profile = useContactProfile(client, contact.address, contact.network);

	const displayName = (profile?.displayName && profile.displayName !== 'Anonymous')
		? profile.displayName
		: contact.name;

	const avatarUrl = profile?.avatar
		? (profile.avatar.format === 'svg'
			? `data:image/svg+xml;utf8,${encodeURIComponent(profile.avatar.data)}`
			: `data:image/webp;base64,${profile.avatar.data}`)
		: null;

	return (
		<Button
			type="button"
			className="send-contacts-menu-item"
			onClick={() => onSelect(contact)}
			variant="surface"
		>
			<div className="send-contacts-menu-avatar" aria-hidden="true">
				{avatarUrl ? (
					<img src={avatarUrl} alt="" className="send-contacts-menu-avatar-image" />
				) : (
					<UserRoundPlus size={16} />
				)}
				<div className="send-contacts-menu-avatar-indicator">
					<img
						src={getNetworkIconUrl(contact.network)}
						alt=""
						className="send-contacts-menu-avatar-indicator-image"
					/>
				</div>
			</div>
			<div className="send-contacts-menu-info">
				<span className="send-contacts-menu-name">{displayName}</span>
				<span className="send-contacts-menu-address">{shortAddress(contact.address)}</span>
			</div>
		</Button>
	);
};

const SendFlow: React.FC<SendFlowProps> = ({
	accountAddress,
	tokens,
	malformedTokens,
	baseTokenAddress,
	selectedTokenAddress,
	initialToAddress,
	initialToName,
	initialAmount,
	initialStep = 'payout',
	initialReviewData,
	onInitialDataApplied,
	onClose,
	onComplete,
	onNavigateToAddContact,
	onNavigateToSettings,
	onFooterChange
}) => {
	const {
		sendTokens,
		client,
		network,
		unlockSession
	} = useKeeta(
		state => ({
			sendTokens: state.sendTokens,
			client: state.client,
			network: state.network,
			unlockSession: state.unlockSession
		}),
		shallow
	);
	const CACHE_KEY = useMemo(() => `payout-methods-cache-${network}`, [network]);

	const [availablePayoutMethods, setAvailablePayoutMethods] = useState<PayoutMethod[]>(() => {
		try {
			const cached = localStorage.getItem(`payout-methods-cache-${network}`);
			if (cached) {
				const parsed = JSON.parse(cached);
				// Ensure default method is always present and first
				const others = parsed.filter((m: any) => m.id !== 'keeta-internal');
				return [...DEFAULT_PAYOUT_METHODS, ...others];
			}
		} catch {
			// ignore
		}
		return [...DEFAULT_PAYOUT_METHODS];
	});

	const assetMovementClient = useMemo(() => {
		if (!client) return null;
		try {
			const config = getDefaultResolverConfig(client);
			const resolver = new AnchorLib.Resolver(config);
			return new AssetMovement.Client(client, { resolver });
		} catch (error) {
			secureLogger.warn('Failed to initialize asset movement client in SendFlow', error);
			// Fallback to default client if resolver initialization fails
			try {
				return new AssetMovement.Client(client);
			} catch {
				return null;
			}
		}
	}, [client]);

	const keetaChainId = network === 'main'
		? ASSET_MOVEMENT_KEETA_MAINNET_ID
		: network === 'test'
			? ASSET_MOVEMENT_KEETA_TESTNET_ID
			: null;

	useEffect(() => {
		if (!assetMovementClient || !keetaChainId) {
			setAvailablePayoutMethods([...DEFAULT_PAYOUT_METHODS]);
			return;
		}

		let cancelled = false;
		const keetaLocation: AssetLocationLike = `chain:keeta:${keetaChainId}` as AssetLocationLike;

		const fetchMethods = async () => {
			try {
				const providers = await assetMovementClient.getProvidersForTransfer({
					from: keetaLocation
				});

				if (cancelled) return;

				const nextMethods = new Map<string, PayoutMethod>();
				// Always add internal
				nextMethods.set('keeta-internal', DEFAULT_PAYOUT_METHODS[0]);

				for (const provider of providers ?? []) {
					const result = Schema.decodeUnknownEither(SupportedAssetsSchema)(provider.serviceInfo.supportedAssets ?? []);
					if (Either.isLeft(result)) continue;

					for (const supported of result.right) {
						for (const path of supported.paths ?? []) {
							for (const asset of path.pair ?? []) {
								const location = asset.location;
								if (!location) continue;

								// Skip if location is Keeta (duplicate of internal)
								if (location.startsWith('chain:keeta:')) continue;

								if (location.startsWith('chain:')) {
									// Network destination
									const meta = getChainMeta(location);
									const id = `anchor:${location}`;
									if (!nextMethods.has(id)) {
										nextMethods.set(id, {
											id: id as PayoutMethodId,
											type: 'anchor-network',
											label: meta.name,
											group: 'network',
											subtitle: 'via Anchor',
											iconUrl: meta.iconUrl
										});
									}
								} else if (location.startsWith('bank-account:')) {
									// Bank destination
									let config: BankPayoutConfig | undefined;
									const railsMeta = asset.rails;
									const outboundRails = railsMeta?.outbound ?? railsMeta?.common ?? [];

									// USD Bank (US)
									if (location.endsWith(':us') && (outboundRails.includes('ACH') || outboundRails.includes('WIRE'))) {
										// Add ACH
										if (outboundRails.includes('ACH')) {
											const achId = 'usd-bank-ach' as PayoutMethodId;
											nextMethods.set(achId, {
												id: achId,
												type: 'bank',
												label: 'USD Bank',
												group: 'bank',
												subtitle: 'ACH',
												iconUrl: KEETA_NETWORK_ICON_URL,
												bankConfig: {
													rail: 'ACH',
													currency: 'USD',
													stableTicker: 'USDC',
													bankAccountType: 'us'
												}
											});
										}
										// Add Wire
										if (outboundRails.includes('WIRE')) {
											const wireId = 'usd-bank-wire' as PayoutMethodId;
											nextMethods.set(wireId, {
												id: wireId,
												type: 'bank',
												label: 'USD Bank',
												group: 'bank',
												subtitle: 'Wire',
												iconUrl: KEETA_NETWORK_ICON_URL,
												bankConfig: {
													rail: 'WIRE',
													currency: 'USD',
													stableTicker: 'USDC',
													bankAccountType: 'us'
												}
											});
										}
									}
									// EUR Bank (SEPA)
									else if (location.includes('iban-swift') && outboundRails.includes('SEPA_PUSH')) {
										const sepaId = 'eur-bank-sepa' as PayoutMethodId;
										nextMethods.set(sepaId, {
											id: sepaId,
											type: 'bank',
											label: 'EUR Bank',
											group: 'bank',
											subtitle: 'SEPA',
											iconUrl: KEETA_NETWORK_ICON_URL,
											bankConfig: {
												rail: 'SEPA_PUSH',
												currency: 'EUR',
												stableTicker: 'EURC',
												bankAccountType: 'iban-swift'
											}
										});
									}
								}
							}
						}
					}
				}

				const sortedMethods = Array.from(nextMethods.values()).sort((a, b) => {
					// Keep Keeta first
					if (a.id === 'keeta-internal') return -1;
					if (b.id === 'keeta-internal') return 1;
					// Group networks then banks
					if (a.group !== b.group) return a.group === 'network' ? -1 : 1;
					// Alphabetical
					return a.label.localeCompare(b.label);
				});

				setAvailablePayoutMethods(sortedMethods);
				// Cache valid results to prevent flicker on next load
				if (sortedMethods.length > 1) {
					localStorage.setItem(CACHE_KEY, JSON.stringify(sortedMethods));
				}
			} catch (error) {
				secureLogger.warn('Failed to fetch send payout methods', error);
			}
		};

		void fetchMethods();

		return () => {
			cancelled = true;
		};
	}, [assetMovementClient, keetaChainId]);

	const [walletName, setWalletName] = useState('Account 1');
	const [profile, setProfile] = useState<ProfileInfo | null>(null);

	// Load profile info
	useEffect(() => {
		let mounted = true;

		const loadProfile = async () => {
			if (!client) return;
			try {
				const info = await getProfileInfo(client);
				if (mounted) {
					setProfile(info);
				}
			} catch {
				// Silently fail, just show wallet info
			}
		};

		void loadProfile();
		return () => { mounted = false; };
	}, [client]);

	const [requirePasswordPerTransaction, setRequirePasswordPerTransaction] = useState(false);
	const [form, setForm] = useState<SendFormState>({
		to: initialToAddress ?? '',
		toName: initialToName ?? undefined,
		amount: initialAmount ?? '',
		tokenAddress: selectedTokenAddress || baseTokenAddress || null,
		payoutMethodId: DEFAULT_PAYOUT_METHOD_ID,
		bankDestination: {
			beneficiaryName: '',
			bankName: '',
			accountNumber: '',
			routingNumber: '',
			accountTypeDetail: 'checking',
			iban: '',
			bic: ''
		}
	});
	const [errors, setErrors] = useState<SendFormErrors>({});
	const { getTokenMetadata } = useTokenService();
	const [baseTokenRow, setBaseTokenRow] = useState<TokenRow | null>(null);
	const [showPassword, setShowPassword] = useState(false);

	// Default Resolver supported tokens (cached)
	const [resolverSupportedTokens, setResolverSupportedTokens] = useState<Set<string>>(new Set());

	// Load resolver supported tokens
	useEffect(() => {
		if (!client || !network) {
			return;
		}

		let cancelled = false;

		const loadResolverTokens = async () => {
			try {
				const tokens = await getDefaultResolverTokens(client, network as 'test' | 'main');
				if (!cancelled) {
					setResolverSupportedTokens(tokens);
				}
			} catch (error) {
				secureLogger.warn('SendFlow: failed to load resolver tokens', error);
			}
		};

		void loadResolverTokens();

		return () => {
			cancelled = true;
		};
	}, [client, network]);
	const sanitizeFormState = useCallback(
		(state: SendFormState): SendFormState => ({
			to: sanitizeUserInput(state.to, { mode: 'address' }),
			toName: typeof state.toName === 'string' ? sanitizeUserInput(state.toName) : undefined,
			amount: sanitizeUserInput(state.amount, { mode: 'numeric' }),
			tokenAddress: state.tokenAddress,
			payoutMethodId: state.payoutMethodId,
			bankDestination: {
				beneficiaryName: sanitizeUserInput(state.bankDestination.beneficiaryName),
				bankName: sanitizeUserInput(state.bankDestination.bankName),
				accountNumber: sanitizeUserInput(state.bankDestination.accountNumber, { mode: 'numeric' }),
				routingNumber: sanitizeUserInput(state.bankDestination.routingNumber, { mode: 'numeric' }),
				accountTypeDetail: state.bankDestination.accountTypeDetail,
				iban: sanitizeUserInput(state.bankDestination.iban),
				bic: sanitizeUserInput(state.bankDestination.bic)
			}
		}),
		[]
	);
	const {
		active: step,
		previous: previousStep,
		direction: stepDirection,
		animating: isStepAnimating,
		goTo: goToStepInternal
	} = useSlidingPanels<SendStep>({
		initial: initialStep,
		order: SEND_STEP_FLOW,
		duration: SLIDING_PANEL_TRANSITION_DURATION
	});
	const [reviewData, setReviewData] = useState<ReviewData | null>(initialReviewData || null);
	const [password, setPassword] = useState('');
	const [contacts, setContacts] = useState<ContactRecord[]>([]);
	const [isContactMenuOpen, setContactMenuOpen] = useState(false);
	const [isTokenMenuOpen, setTokenMenuOpen] = useState(false);
	const [isAccountTypeOpen, setIsAccountTypeOpen] = useState(false);
	const [isLoadingContacts, setIsLoadingContacts] = useState(false);
	const [sending, setSending] = useState(false);
	const [resultMessage, setResultMessage] = useState<string | null>(null);
	const [processingVideoError, setProcessingVideoError] = useState(false);
	const containerRef = useRef<HTMLDivElement | null>(null);
	const contactMenuRef = useRef<HTMLDivElement | null>(null);
	const tokenMenuRef = useRef<HTMLDivElement | null>(null);
	const handleCloseRef = useRef<() => void>(() => { });
	const isMountedRef = useRef(true);
	const lastAppliedInitialDataRef = useRef<string | null>(null);
	const lastValidatedFormRef = useRef<SendFormState | null>(null);
	const reviewIntegrityRef = useRef<string | null>(null);

	// Transfer status tracking for anchor payouts
	const [transferStatus, setTransferStatus] = useState<{
		transferId?: string;
		status?: string;
		evmTxHash?: string;
		updatedAt?: number;
	} | null>(null);
	const lastTransferIdRef = useRef<string | null>(null);

	const invalidateReviewIntegrity = useCallback(() => {
		lastValidatedFormRef.current = null;
		reviewIntegrityRef.current = null;
	}, []);

	useFocusTrap(contactMenuRef, isContactMenuOpen, 'send-flow.contact-menu');
	useFocusTrap(tokenMenuRef, isTokenMenuOpen, 'send-flow.token-menu');

	useEffect(() => {
		const hasInitialData =
			typeof initialToAddress !== 'undefined' ||
			typeof initialToName !== 'undefined' ||
			typeof initialAmount !== 'undefined';

		if (!hasInitialData) {
			return;
		}

		const key = JSON.stringify({
			to: initialToAddress ?? null,
			name: initialToName ?? null,
			amount: initialAmount ?? null
		});

		if (lastAppliedInitialDataRef.current === key) {
			return;
		}

		lastAppliedInitialDataRef.current = key;

		invalidateReviewIntegrity();
		setForm((prev) => {
			const resolvedTokenAddress =
				prev.tokenAddress ??
				(selectedTokenAddress && selectedTokenAddress.length > 0 ? selectedTokenAddress : undefined) ??
				(baseTokenAddress && baseTokenAddress.length > 0 ? baseTokenAddress : undefined) ??
				null;

			return sanitizeFormState({
				...prev,
				to: typeof initialToAddress !== 'undefined' ? initialToAddress ?? '' : prev.to,
				toName: typeof initialToName !== 'undefined' ? initialToName ?? undefined : prev.toName,
				amount: typeof initialAmount !== 'undefined' ? initialAmount ?? '' : prev.amount,
				tokenAddress: resolvedTokenAddress
			});
		});

		setErrors((prevErrors) => {
			const { to: _toError, amount: _amountError, ...rest } = prevErrors;
			return rest;
		});

		if (onInitialDataApplied) {
			onInitialDataApplied();
		}
	}, [
		initialToAddress,
		initialToName,
		initialAmount,
		onInitialDataApplied,
		baseTokenAddress,
		selectedTokenAddress,
		sanitizeFormState,
		invalidateReviewIntegrity
	]);

	// Initialize validation refs when initialReviewData is provided (for direct review flow like tips)
	useEffect(() => {
		if (!initialReviewData || initialStep !== 'review') {
			return;
		}

		// Set the form state to match the review data
		const formSnapshot: SendFormState = {
			to: initialReviewData.to,
			toName: initialReviewData.toName,
			amount: initialReviewData.displayAmount,
			tokenAddress: initialReviewData.token.token,
			payoutMethodId: initialReviewData.payoutMethodId ?? DEFAULT_PAYOUT_METHOD_ID,
			bankDestination: {
				beneficiaryName: '',
				bankName: '',
				accountNumber: '',
				routingNumber: '',
				accountTypeDetail: 'checking',
				iban: '',
				bic: ''
			}
		};

		// Initialize the validation refs that submitTransaction expects
		lastValidatedFormRef.current = formSnapshot;

		// Set the integrity snapshot
		const integritySnapshot = JSON.stringify({
			to: initialReviewData.to,
			amount: initialReviewData.amount.toString(),
			token: initialReviewData.token.token,
			payoutMethodId: initialReviewData.payoutMethodId ?? DEFAULT_PAYOUT_METHOD_ID
		});
		reviewIntegrityRef.current = integritySnapshot;

		// Update form state
		setForm(sanitizeFormState(formSnapshot));
	}, [initialReviewData, initialStep, sanitizeFormState]);

	useEffect(() => {
		let cancelled = false;

		const loadBaseTokenMetadata = async () => {
			if (!baseTokenAddress) {
				setBaseTokenRow(null);
				return;
			}

			try {
				const processed = await processTokenMetadata(
					baseTokenAddress,
					undefined,
					undefined,
					baseTokenAddress,
					getTokenMetadata
				);

				if (!cancelled) {
					setBaseTokenRow({
						token: baseTokenAddress,
						amount: 0n,
						name: processed.name,
						ticker: processed.ticker,
						decimalPlaces: processed.decimalPlaces,
						fieldType: processed.fieldType,
						metadata: processed.metadata,
						isMalformed: processed.isMalformed
					});
				}
			} catch (error) {
				secureLogger.warn('[SendFlow] Failed to load base token metadata:', error);
				if (!cancelled) {
					setBaseTokenRow(null);
				}
			}
		};

		void loadBaseTokenMetadata();

		return () => {
			cancelled = true;
		};
	}, [baseTokenAddress, getTokenMetadata]);

	const combinedTokens = useMemo(() => {
		const merged = [...tokens];
		const includesToken = (tokenAddress: string): boolean =>
			merged.some((entry) => entry.token === tokenAddress);

		malformedTokens.forEach((token) => {
			if (!includesToken(token.token)) {
				merged.push(token);
			}
		});

		if (baseTokenAddress && !includesToken(baseTokenAddress) && baseTokenRow) {
			merged.unshift(baseTokenRow);
		}

		return merged;
	}, [tokens, malformedTokens, baseTokenAddress, baseTokenRow]);

	const getContactNetworkIconUrl = (network?: ContactRecord['network']): string => {
		if (network === 'base') return BASE_NETWORK_ICON_URL;
		if (network === 'ethereum') return ETHEREUM_NETWORK_ICON_URL;
		return KEETA_NETWORK_ICON_URL;
	};

	const selectedToken = useMemo(() => {
		if (!form.tokenAddress) {
			return null;
		}
		const token = combinedTokens.find((token) => token.token === form.tokenAddress) ?? null;
		return token;
	}, [combinedTokens, form.tokenAddress]);



	const normalizedNetwork: 'test' | 'main' | null =
		network === 'test' || network === 'main' ? network : null;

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
				// Ignore: fallback iconUrl stays as-is
			});

		return () => {
			cancelled = true;
		};
	}, []);

	const payoutMethodsForNetwork = useMemo(() => {
		return availablePayoutMethods.map((method) => {
			if (method.group === 'bank') {
				const currency = method.bankConfig?.currency;
				const iconUrl = currency === 'USD'
					? bankFlagIcons.usd
					: currency === 'EUR'
						? bankFlagIcons.eur
						: undefined;
				const nextMethod: PayoutMethod = { ...method, iconUrl: iconUrl ?? method.iconUrl };
				if (normalizedNetwork !== 'main') {
					const subtitle = nextMethod.subtitle ? `${nextMethod.subtitle} · Mainnet only` : 'Mainnet only';
					return { ...nextMethod, subtitle, disabled: true } as PayoutMethod;
				}
				return nextMethod;
			}

			if (method.id !== 'keeta-internal') {
				return method;
			}

			if (normalizedNetwork === 'test') {
				return { ...method, subtitle: 'Testnet' } as PayoutMethod;
			}

			return { ...method, subtitle: undefined } as PayoutMethod;
		});
	}, [availablePayoutMethods, bankFlagIcons.eur, bankFlagIcons.usd, normalizedNetwork]);

	const selectedPayoutMethod = useMemo(
		() => {
			const byId = payoutMethodsForNetwork.find((method) => method.id === form.payoutMethodId);
			if (byId) {
				return byId;
			}
			const fallback = payoutMethodsForNetwork[0] ?? availablePayoutMethods[0];
			return fallback;
		},
		[form.payoutMethodId, payoutMethodsForNetwork]
	);

	const toAddressPlaceholder = useMemo(() => {
		const label = selectedPayoutMethod.label;
		// Normalize labels for the placeholder: "Keeta Network" -> "Keeta", "Arbitrum One" -> "Arbitrum", etc.
		const cleanName = label.replace(/ (Network|One|C-Chain)$/i, '');
		return `Enter a valid ${cleanName} address`;
	}, [selectedPayoutMethod.label]);

	const isBankPayout = selectedPayoutMethod.type === 'bank';
	const bankConfig = selectedPayoutMethod.type === 'bank' ? selectedPayoutMethod.bankConfig ?? null : null;
	const [supportedAnchorTokens, setSupportedAnchorTokens] = useState<Set<string>>(new Set());

	// Fetch supported tokens from the default anchor resolver
	useEffect(() => {
		if (!client || !isBankPayout) {
			return;
		}

		let cancelled = false;

		const fetchSupportedTokens = async () => {
			try {
				const config = getDefaultResolverConfig(client);
				const resolver = new AnchorLib.Resolver(config);
				const tokens = await resolver.listTokens();

				if (!cancelled && tokens && tokens.length > 0) {
					const addresses = new Set(tokens.map(t => t.token));
					setSupportedAnchorTokens(addresses);
				}
			} catch (error) {
				secureLogger.warn('[SendFlow] Failed to fetch supported anchor tokens:', error);
			}
		};

		void fetchSupportedTokens();

		return () => {
			cancelled = true;
		};
	}, [client, isBankPayout]);

	const visibleTokens = useMemo(() => {
		if (!isBankPayout || !bankConfig) {
			return combinedTokens;
		}

		// If we haven't loaded supported tokens yet, fall back to ticker check temporarily
		// to avoid showing an empty list or blocking the user.
		const hasLoadedSupportedTokens = supportedAnchorTokens.size > 0;

		return combinedTokens.filter((token) => {
			// Always show base token (KTA)
			if (token.token === baseTokenAddress) {
				return true;
			}

			// If we have the authoritative list from the resolver, use it
			if (hasLoadedSupportedTokens) {
				return supportedAnchorTokens.has(token.token);
			}

			// Fallback: Show supported stablecoin by ticker (legacy behavior until list loads)
			if (token.ticker === bankConfig.stableTicker) {
				return true;
			}
			return false;
		});
	}, [combinedTokens, isBankPayout, bankConfig, baseTokenAddress, supportedAnchorTokens]);

	const [kycStatus, setKycStatus] = useState<'unknown' | 'checking' | 'verified' | 'unverified'>('unknown');

	// Bank payout quote auto-refresh state
	const [bankQuote, setBankQuote] = useState<{
		rate: string | null;
		estimatedReceive: string | null;
		fee: string | null;
		expiresAt: number | null;
	} | null>(null);
	const [bankQuoteLoading, setBankQuoteLoading] = useState(false);
	const [bankQuoteError, setBankQuoteError] = useState<string | null>(null);
	const quoteRefreshIntervalRef = useRef<number | null>(null);

	const bankDestinationLabel = useMemo(() => {
		if (!bankConfig) {
			return null;
		}
		if (bankConfig.bankAccountType === 'us') {
			const last4 = form.bankDestination.accountNumber.trim().slice(-4);
			return `Bank account ending in ${last4 || '••••'}`;
		}
		const last4 = form.bankDestination.iban.trim().replace(/\s+/g, '').slice(-4);
		return `Bank account ending in ${last4 || '••••'}`;
	}, [bankConfig, form.bankDestination.accountNumber, form.bankDestination.iban]);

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

	const lastKycCheckKeyRef = useRef<string | null>(null);
	useEffect(() => {
		if (!isBankPayout) {
			lastKycCheckKeyRef.current = null;
			return;
		}

		const nextKey = `${accountAddress}:${normalizedNetwork ?? 'unknown-network'}`;
		if (lastKycCheckKeyRef.current === nextKey) {
			return;
		}

		lastKycCheckKeyRef.current = nextKey;
		void ensureKycVerified();
	}, [accountAddress, ensureKycVerified, isBankPayout, normalizedNetwork]);

	// Subscribe to chrome.storage for anchor transfer status updates
	useEffect(() => {
		if (typeof chrome === 'undefined' || !chrome.storage?.local?.onChanged) {
			return;
		}

		const handleStorageChange = (
			changes: { [key: string]: chrome.storage.StorageChange }
		) => {
			if (changes.lastAnchorOutboundStatus) {
				const newValue = changes.lastAnchorOutboundStatus.newValue as {
					transferId?: string;
					status?: string;
					evmTxHash?: string;
					updatedAt?: number;
				} | undefined;

				if (newValue) {
					// Only update if it's for the current transfer
					if (!lastTransferIdRef.current || lastTransferIdRef.current === newValue.transferId) {
						setTransferStatus(newValue);
					}
				}
			}
		};

		chrome.storage.local.onChanged.addListener(handleStorageChange);

		// Check for existing status on mount
		void chrome.storage.local.get(['lastAnchorOutboundStatus']).then((result) => {
			const status = result.lastAnchorOutboundStatus as {
				transferId?: string;
				status?: string;
				evmTxHash?: string;
				updatedAt?: number;
			} | undefined;

			if (status && (!lastTransferIdRef.current || lastTransferIdRef.current === status.transferId)) {
				setTransferStatus(status);
			}
		});

		return () => {
			chrome.storage.local.onChanged.removeListener(handleStorageChange);
		};
	}, []);

	// Bank payout quote auto-refresh effect
	useEffect(() => {
		// Clear any existing interval
		if (quoteRefreshIntervalRef.current) {
			clearInterval(quoteRefreshIntervalRef.current);
			quoteRefreshIntervalRef.current = null;
		}

		// Only fetch quotes for bank payouts with valid amount
		if (!isBankPayout || !bankConfig || !form.amount.trim() || !selectedToken) {
			setBankQuote(null);
			setBankQuoteError(null);
			return;
		}

		const fetchQuote = () => {
			setBankQuoteLoading(true);
			setBankQuoteError(null);

			try {
				const decimals = selectedToken.decimalPlaces ?? 0;
				const fieldType: TokenFieldType = selectedToken.fieldType ?? 'decimalPlaces';
				const parsedAmount = parseDecimalStringToBigInt(form.amount.trim(), decimals);

				if (parsedAmount <= 0n) {
					setBankQuote(null);
					setBankQuoteLoading(false);
					return;
				}

				// For stablecoins (USDC/EURC), the rate is approximately 1:1
				// In production, this would call the Anchor SDK for actual quotes
				const stableTicker = bankConfig.stableTicker;
				const currency = bankConfig.currency;

				// Calculate estimated receive (simulating ~0.5% fee for bank transfers)
				const feePercent = 0.005; // 0.5% fee
				const amountFloat = Number(parsedAmount) / Math.pow(10, decimals);
				const feeAmount = amountFloat * feePercent;
				const receiveAmount = amountFloat - feeAmount;

				// Set quote with 30 second expiry
				const expiresAt = Date.now() + 30000;

				setBankQuote({
					rate: `1 ${stableTicker} ≈ 1 ${currency}`,
					estimatedReceive: `${receiveAmount.toFixed(2)} ${currency}`,
					fee: `~${feeAmount.toFixed(2)} ${currency} (0.5%)`,
					expiresAt
				});
			} catch (error) {
				secureLogger.warn('[SendFlow] Failed to calculate bank payout quote:', error);
				setBankQuoteError('Unable to calculate quote.');
				setBankQuote(null);
			} finally {
				setBankQuoteLoading(false);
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
	}, [isBankPayout, bankConfig, form.amount, selectedToken]);

	const canReview = useMemo(() => {
		if (!form.amount.trim() || !form.tokenAddress) {
			return false;
		}
		if (!isBankPayout) {
			return Boolean(form.to.trim());
		}
		if (!bankConfig) {
			return false;
		}
		if (kycStatus !== 'verified') {
			return false;
		}
		if (!form.bankDestination.beneficiaryName.trim()) {
			return false;
		}
		if (bankConfig.bankAccountType === 'us') {
			return Boolean(form.bankDestination.accountNumber.trim() && form.bankDestination.routingNumber.trim());
		}
		return Boolean(form.bankDestination.iban.trim());
	}, [bankConfig, form.amount, form.bankDestination, form.to, form.tokenAddress, isBankPayout, kycStatus]);

	const amountBigInt = useMemo(() => {
		if (!form.amount.trim() || !selectedToken) {
			return undefined;
		}

		try {
			const decimals = selectedToken.decimalPlaces ?? 0;
			const fieldType: TokenFieldType = selectedToken.fieldType ?? 'decimalPlaces';
			const parsed = parseDecimalStringToBigInt(form.amount.trim(), decimals);

			if (parsed <= 0n) {
				return undefined;
			}

			return parsed;
		} catch (error) {
			secureLogger.warn('[SendFlow] Failed to parse amount for fee calculation:', {
				message: error instanceof Error ? error.message : String(error)
			});
			return undefined;
		}
	}, [form.amount, selectedToken]);

	const hasValidRecipient = useMemo(() => {
		const trimmed = form.to.trim();
		if (!trimmed) {
			return false;
		}
		if (selectedPayoutMethod.type !== 'internal-keeta') {
			return false;
		}
		try {
			KeetaNet.lib.Account.fromPublicKeyString(trimmed);
			return true;
		} catch (error) {
			secureLogger.warn('[SendFlow] Recipient validation failed for fee calculation:', {
				message: error instanceof Error ? error.message : String(error)
			});
			return false;
		}
	}, [form.to, selectedPayoutMethod]);

	const trimmedRecipient = form.to.trim();
	const operationForFee: 'send' | 'distribute' =
		selectedToken && selectedToken.token === baseTokenAddress ? 'send' : 'distribute';
	const tokenAddressForFee = operationForFee === 'send' ? undefined : selectedToken?.token;
	const canQuoteFee = Boolean(client && selectedToken && amountBigInt !== undefined && hasValidRecipient);

	const { fee, feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
		client: client ?? undefined,
		operation: operationForFee,
		tokenAddress: tokenAddressForFee,
		amount: amountBigInt,
		recipient: hasValidRecipient ? trimmedRecipient : undefined,
		enabled: canQuoteFee
	});

	const baseTokenInfo = useBaseTokenInfo();

	const displayFee = useMemo(() => {
		if (feeLoading || feeError) return null;
		try {
			if (!baseTokenInfo) return feeKta;
			const raw = BigInt(fee);
			const formatted = formatTokenAmountWithCommas(raw, baseTokenInfo.decimalPlaces);
			return `${formatted} ${baseTokenInfo.ticker}`.trim();
		} catch {
			return feeKta;
		}
	}, [fee, feeLoading, feeError, feeKta, baseTokenInfo]);

	const availableBalance = selectedToken?.amount ?? 0n;
	const decimals = selectedToken?.decimalPlaces ?? 0;
	const fieldType: TokenFieldType = selectedToken?.fieldType ?? 'decimalPlaces';

	const formattedAvailableBalance = useMemo(
		() => formatTokenAmountWithCommas(availableBalance, decimals),
		[availableBalance, decimals, fieldType]
	);

	const closeMenus = useCallback(() => {
		setContactMenuOpen(false);
		setTokenMenuOpen(false);
		setIsAccountTypeOpen(false);
	}, []);

	useEffect(() => {
		const handleClickOutside = (event: MouseEvent) => {
			if (!containerRef.current) {
				return;
			}
			if (!containerRef.current.contains(event.target as Node)) {
				closeMenus();
			}
		};

		if (isContactMenuOpen || isTokenMenuOpen || isAccountTypeOpen) {
			document.addEventListener('mousedown', handleClickOutside);
		}

		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
		};
	}, [isContactMenuOpen, isTokenMenuOpen, isAccountTypeOpen, closeMenus]);

	const loadContacts = useCallback(async () => {
		if (!accountAddress) {
			setContacts([]);
			return;
		}
		setIsLoadingContacts(true);
		try {
			const list = await getContacts(accountAddress);
			setContacts(list);
		} catch (error) {
			secureLogger.warn('Unable to load contacts', error);
		} finally {
			setIsLoadingContacts(false);
		}
	}, [accountAddress]);

	useEffect(() => {
		let mounted = true;
		const loadSettings = async () => {
			try {
				const settings = await getWalletSettings();
				if (mounted) {
					setRequirePasswordPerTransaction(settings.requirePasswordPerTransaction);
				}
			} catch (error) {
				secureLogger.warn('Failed to load wallet settings', error);
			}
		};

		const loadName = async () => {
			try {
				const name = await getActiveWalletName();
				if (mounted) {
					setWalletName(name);
				}
			} catch (error) {
				secureLogger.warn('Failed to load wallet name', error);
			}
		};

		void loadSettings();
		void loadName();
		void loadContacts();

		return () => {
			mounted = false;
		};
	}, [loadContacts]);

	const handleInputChange = (field: keyof SendFormState) =>
		(event: React.ChangeEvent<HTMLInputElement>) => {
			const sanitizedValue = sanitizeAndReportInput(event.target.value, `send-flow.${field}`, {
				mode: field === 'to' ? 'address' : field === 'amount' ? 'numeric' : undefined
			});

			if (sanitizedValue !== event.target.value) {
				event.target.value = sanitizedValue;
			}

			invalidateReviewIntegrity();
			setForm((prev) => {
				const updates: Partial<SendFormState> = { [field]: sanitizedValue as never };
				if (field === 'to') {
					updates.toName = undefined;
				}
				return sanitizeFormState({ ...prev, ...updates });
			});
			setErrors((prev) => {
				if (!prev[field]) {
					return prev;
				}
				const next = { ...prev };
				delete next[field];
				return next;
			});
		};

	const handleBankInputChange = (
		field: keyof BankDestinationState,
		options?: { mode?: 'numeric' | 'text' }
	) =>
		(event: React.ChangeEvent<HTMLInputElement>) => {
			const mode = options?.mode ?? 'text';
			const raw = event.target.value;
			const sanitized =
				mode === 'numeric'
					? sanitizeAndReportInput(raw, `send-flow.bank.${field}`, { mode: 'numeric' })
					: sanitizeUserInput(raw);

			invalidateReviewIntegrity();
			setForm((prev) =>
				sanitizeFormState({
					...prev,
					bankDestination: {
						...prev.bankDestination,
						[field]: sanitized as never
					}
				})
			);

			setErrors((prev) => {
				const next = { ...prev };
				if (field === 'beneficiaryName') {
					delete next.bankBeneficiaryName;
				}
				if (field === 'bankName') {
					delete next.bankName;
				}
				if (field === 'accountNumber') {
					delete next.bankAccountNumber;
				}
				if (field === 'routingNumber') {
					delete next.bankRoutingNumber;
				}
				if (field === 'iban') {
					delete next.bankIban;
				}
				if (field === 'bic') {
					delete next.bankBic;
				}
				return next;
			});
		};

	const handleBankAccountTypeDetailChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
		invalidateReviewIntegrity();
		setForm((prev) =>
			sanitizeFormState({
				...prev,
				bankDestination: {
					...prev.bankDestination,
					accountTypeDetail: event.target.value as BankAccountTypeDetail
				}
			})
		);
		setErrors((prev) => {
			if (!prev.bankAccountTypeDetail) {
				return prev;
			}
			const next = { ...prev };
			delete next.bankAccountTypeDetail;
			return next;
		});
	};

	const handleSelectContact = (contact: ContactRecord) => {
		const sanitizedAddress = sanitizeUserInput(contact.address, { mode: 'address' }).trim();
		const sanitizedName = sanitizeUserInput(contact.name);

		const contactNetwork = contact.network;
		let nextPayoutMethodId: PayoutMethodId | undefined;

		if (contactNetwork === 'keeta') {
			nextPayoutMethodId = 'keeta-internal';
		} else if (contactNetwork) {
			// Find an anchor method that matches this network (e.g. "base" matches "Base", "polygon" matches "Polygon")
			const anchorMethod = availablePayoutMethods.find((m) =>
				m.type === 'anchor-network' &&
				m.label.toLowerCase().includes(contactNetwork.toLowerCase())
			);
			if (anchorMethod) {
				nextPayoutMethodId = anchorMethod.id;
			}
		}

		invalidateReviewIntegrity();
		setForm((prev) =>
			sanitizeFormState({
				...prev,
				to: sanitizedAddress,
				toName: sanitizedName,
				payoutMethodId: nextPayoutMethodId ?? prev.payoutMethodId
			})
		);
		setErrors((prev) => {
			if (!prev.to) {
				return prev;
			}
			const next = { ...prev };
			delete next.to;
			return next;
		});
		setContactMenuOpen(false);
	};

	const toggleContactMenu = () => {
		setContactMenuOpen((open) => {
			const next = !open;
			if (next) {
				setTokenMenuOpen(false);
				setIsAccountTypeOpen(false);
				void loadContacts();
			}
			return next;
		});
	};

	const toggleTokenMenu = () => {
		setTokenMenuOpen((open) => {
			const next = !open;
			if (next) {
				setContactMenuOpen(false);
				setIsAccountTypeOpen(false);
			}
			return next;
		});
	};

	const handleSelectToken = (token: TokenRow) => {
		invalidateReviewIntegrity();
		setForm((prev) => ({ ...prev, tokenAddress: token.token }));
		setErrors((prev) => {
			if (prev.form !== TOKEN_SELECTION_ERROR) {
				return prev;
			}
			const next = { ...prev };
			delete next.form;
			return next;
		});
		setTokenMenuOpen(false);
	};

	const handleSelectPayoutMethod = (method: PayoutMethod) => {
		if (method.disabled) {
			return;
		}
		invalidateReviewIntegrity();
		setForm((prev) => sanitizeFormState({ ...prev, payoutMethodId: method.id }));
	};

	const handleUseMaxAmount = () => {
		if (!selectedToken) {
			return;
		}
		const plain = formatTokenAmount(availableBalance, decimals);
		invalidateReviewIntegrity();
		setForm((prev) => sanitizeFormState({ ...prev, amount: plain }));
		setErrors((prev) => {
			if (!prev.amount) {
				return prev;
			}
			const next = { ...prev };
			delete next.amount;
			return next;
		});
	};

	const goToStep = useCallback((nextStep: SendStep) => goToStepInternal(nextStep), [goToStepInternal]);

	const validateForm = useCallback((state: SendFormState): {
		parsedAmount: bigint | null;
		token: TokenRow | null;
		errors: SendFormErrors;
	} => {
		const nextErrors: SendFormErrors = {};

		const payoutMethod = availablePayoutMethods.find((method) => method.id === state.payoutMethodId) ?? availablePayoutMethods[0];

		if (payoutMethod.type !== 'bank') {
			const recipient = state.to.trim();
			if (!recipient) {
				nextErrors.to = 'Recipient is required.';
			} else if (payoutMethod.type === 'internal-keeta') {
				try {
					KeetaNet.lib.Account.fromPublicKeyString(recipient);
				} catch {
					nextErrors.to = 'Enter a valid Keeta address.';
				}
			} else if (payoutMethod.id === 'base-anchor') {
				const result = Schema.decodeUnknownEither(EvmAddressSchema)(recipient);
				if (Either.isLeft(result)) {
					nextErrors.to = 'Enter a valid Base address.';
				}
			}
		} else {
			const config = payoutMethod.bankConfig;
			if (!config) {
				nextErrors.form = 'Bank payout is unavailable at the moment.';
			} else if (kycStatus !== 'verified') {
				nextErrors.form = 'Identity verification is required to cash out to a bank account.';
			} else {
				const hasLoadedSupportedTokens = supportedAnchorTokens.size > 0;
				if (hasLoadedSupportedTokens && selectedToken && selectedToken.token !== baseTokenAddress) {
					if (!supportedAnchorTokens.has(selectedToken.token)) {
						nextErrors.form = `This token is not supported for ${config.currency} cash out.`;
					}
				} else {
					// Fallback validation if list hasn't loaded or isn't available
					const selectedTicker = selectedToken?.ticker;
					if (typeof selectedTicker !== 'string' || selectedTicker !== config.stableTicker) {
						nextErrors.form = `Select ${config.stableTicker} to cash out ${config.currency}.`;
					}
				}
			}

			const beneficiaryResult = Schema.decodeUnknownEither(BeneficiaryNameSchema)(state.bankDestination.beneficiaryName);
			if (Either.isLeft(beneficiaryResult)) {
				nextErrors.bankBeneficiaryName = 'Beneficiary name is required.';
			}

			const bankNameResult = Schema.decodeUnknownEither(BankNameSchema)(state.bankDestination.bankName);
			if (Either.isLeft(bankNameResult)) {
				nextErrors.bankName = 'Bank name is required.';
			}

			if (config?.bankAccountType === 'us') {
				if (state.bankDestination.accountTypeDetail !== 'checking' && state.bankDestination.accountTypeDetail !== 'savings') {
					nextErrors.bankAccountTypeDetail = 'Select an account type.';
				}
				const routingResult = Schema.decodeUnknownEither(UsRoutingNumberSchema)(state.bankDestination.routingNumber);
				if (Either.isLeft(routingResult)) {
					nextErrors.bankRoutingNumber = 'Routing number is required.';
				}
				const accountResult = Schema.decodeUnknownEither(UsAccountNumberSchema)(state.bankDestination.accountNumber);
				if (Either.isLeft(accountResult)) {
					nextErrors.bankAccountNumber = 'Account number is required.';
				}
			} else if (config?.bankAccountType === 'iban-swift') {
				const ibanResult = Schema.decodeUnknownEither(IbanSchema)(state.bankDestination.iban);
				if (Either.isLeft(ibanResult)) {
					nextErrors.bankIban = 'IBAN is required.';
				}
				if (state.bankDestination.bic.trim()) {
					const bicResult = Schema.decodeUnknownEither(BicSchema)(state.bankDestination.bic);
					if (Either.isLeft(bicResult)) {
						nextErrors.bankBic = 'BIC is required.';
					}
				}
			}
		}

		const token = selectedToken;
		if (!isTokenRow(token)) {
			nextErrors.form = TOKEN_SELECTION_ERROR;
		}

		let parsedAmount: bigint | null = null;

		const amountInput = state.amount.trim();
		if (!amountInput) {
			nextErrors.amount = 'Amount is required.';
		} else {
			const numeric = amountInput.replace(/,/g, '').trim();
			if (!/^\d+(?:\.\d+)?$/.test(numeric)) {
				nextErrors.amount = 'Enter a valid amount.';
			} else if (token) {
				try {
					parsedAmount = parseDecimalStringToBigInt(numeric, decimals);
					if (parsedAmount <= 0n) {
						nextErrors.amount = 'Amount must be greater than zero.';
					} else if (parsedAmount > (token.amount ?? 0n)) {
						nextErrors.amount = 'Amount exceeds available balance.';
					}
				} catch (error) {
					secureLogger.warn('Amount parsing error', error);
					nextErrors.amount = 'Unable to interpret the amount provided.';
				}
			}
		}

		return { parsedAmount, token: token ?? null, errors: nextErrors };
	}, [decimals, fieldType, kycStatus, selectedToken, supportedAnchorTokens]);

	const handleReview = async (event: React.FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const sanitized = sanitizeFormState(form);
		const tampered = detectAndReportFormTampering(form, sanitized, 'send-flow.form');

		if (tampered) {
			setForm(sanitized);
		}

		lastValidatedFormRef.current = sanitized;
		const payoutMethod = availablePayoutMethods.find((method) => method.id === sanitized.payoutMethodId) ?? availablePayoutMethods[0];

		if (payoutMethod.type === 'bank') {
			const hasKyc = await ensureKycVerified();
			if (!hasKyc) {
				setErrors({ form: 'Identity verification is required to cash out to a bank account.' });
				reviewIntegrityRef.current = null;
				lastValidatedFormRef.current = null;
				return;
			}
		}

		const { parsedAmount, token, errors: validationErrors } = validateForm(sanitized);
		if (Object.keys(validationErrors).length > 0 || !token || parsedAmount === null) {
			setErrors(validationErrors);
			reviewIntegrityRef.current = null;
			lastValidatedFormRef.current = null;
			return;
		}

		setErrors({});

		const hasOtherHoldings = combinedTokens.some((t) => t.token !== token.token && (t.amount ?? 0n) > 0n);
		const risk = computeRisk({ amount: parsedAmount, availableBalance: token.amount ?? 0n, token, hasOtherHoldings });
		const availableDisplay = formatTokenAmountWithCommas(token.amount ?? 0n, decimals);
		const displayAmount = formatTokenAmountWithCommas(parsedAmount, decimals);
		const remainingBalance = (token.amount ?? 0n) - parsedAmount;
		const remainingDisplay = formatTokenAmountWithCommas(remainingBalance, decimals);

		const bankToLabel = payoutMethod.type === 'bank'
			? (bankDestinationLabel ?? 'Bank account')
			: sanitized.to.trim();
		const toNameForReview = payoutMethod.type === 'bank'
			? sanitized.bankDestination.beneficiaryName.trim()
			: sanitized.toName;

		const nextReviewData: ReviewData = {
			to: bankToLabel,
			toName: toNameForReview,
			payoutMethodId: sanitized.payoutMethodId,
			token,
			amount: parsedAmount,
			displayAmount,
			availableBalance: token.amount ?? 0n,
			availableDisplay,
			remainingDisplay,
			decimals,
			fieldType,
			riskLevel: risk.riskLevel,
			riskMessages: risk.riskMessages
		};

		const snapshotTo = payoutMethod.type === 'bank'
			? (() => {
				if (payoutMethod.bankConfig?.bankAccountType === 'us') {
					const last4 = sanitized.bankDestination.accountNumber.trim().slice(-4);
					const routingLast4 = sanitized.bankDestination.routingNumber.trim().slice(-4);
					return `bank:us:${last4 || 'x'}:${routingLast4 || 'x'}`;
				}
				const last4 = sanitized.bankDestination.iban.trim().replace(/\s+/g, '').slice(-4);
				return `bank:iban:${last4 || 'x'}`;
			})()
			: nextReviewData.to;

		const integritySnapshot = JSON.stringify({
			to: snapshotTo,
			amount: parsedAmount.toString(),
			token: token.token,
			payoutMethodId: sanitized.payoutMethodId
		});
		reviewIntegrityRef.current = integritySnapshot;

		setReviewData(nextReviewData);
		goToStep('review');
	};

	const notifyActivityOfTransaction = useCallback((transactionHash?: string | null, optimisticRecord?: HistoryEntryDB, replacedOptimisticId?: string) => {
		if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
			return;
		}

		try {
			chrome.runtime.sendMessage(
				{
					type: 'TRANSACTION_SUBMITTED',
					transactionHash: transactionHash ?? undefined,
					timestamp: Date.now(),
					optimisticRecord: optimisticRecord,
					replacedOptimisticId: replacedOptimisticId
				},
				() => {
					void chrome.runtime.lastError;
				}
			);
		} catch (error) {
			void error;
		}
	}, []);

	const submitTransaction = useCallback(
		async ({ lockAfter }: SubmitTransactionOptions = {}) => {
			if (!reviewData) {
				return;
			}

			if (!sendTokens) {
				setErrors({ form: 'Sending tokens is unavailable at the moment.' });
				return;
			}

			const snapshot = lastValidatedFormRef.current;
			if (!snapshot) {
				securityMonitor.logEvent('unauthorized_access', 'medium', 'Missing validated send form snapshot', {
					context: 'send-flow.submit'
				});
				setErrors({ form: 'Transaction details expired. Please review again.' });
				goToStep('form');
				return;
			}

			const sanitizedSnapshot = sanitizeFormState(snapshot);
			const tampered = detectAndReportFormTampering(snapshot, sanitizedSnapshot, 'send-flow.review');
			lastValidatedFormRef.current = sanitizedSnapshot;

			if (tampered) {
				securityMonitor.logEvent('unauthorized_access', 'high', 'Send form tampering detected before submission', {
					context: 'send-flow.submit'
				});
				setForm(sanitizedSnapshot);
				setErrors({ form: 'Transaction form changed. Please review again.' });
				invalidateReviewIntegrity();
				goToStep('form');
				return;
			}

			const { parsedAmount, token, errors: validationErrors } = validateForm(sanitizedSnapshot);
			if (Object.keys(validationErrors).length > 0 || !token || parsedAmount === null) {
				securityMonitor.logEvent('unauthorized_access', 'medium', 'Send form failed revalidation before submission', {
					context: 'send-flow.submit'
				});
				setErrors({ form: 'Transaction details failed validation. Please review again.' });
				invalidateReviewIntegrity();
				goToStep('form');
				return;
			}

			const expectedSnapshot = reviewIntegrityRef.current;
			const snapshotPayoutMethod = availablePayoutMethods.find((method: PayoutMethod) => method.id === sanitizedSnapshot.payoutMethodId) ?? availablePayoutMethods[0];
			const toSnapshot = snapshotPayoutMethod.type === 'bank'
				? (() => {
					const config = snapshotPayoutMethod.bankConfig;
					if (config?.bankAccountType === 'us') {
						const last4 = sanitizedSnapshot.bankDestination.accountNumber.trim().slice(-4);
						const routingLast4 = sanitizedSnapshot.bankDestination.routingNumber.trim().slice(-4);
						return `bank:us:${last4 || 'x'}:${routingLast4 || 'x'}`;
					}
					const last4 = sanitizedSnapshot.bankDestination.iban.trim().replace(/\s+/g, '').slice(-4);
					return `bank:iban:${last4 || 'x'}`;
				})()
				: sanitizedSnapshot.to.trim();

			const actualSnapshot = JSON.stringify({
				to: toSnapshot,
				amount: parsedAmount.toString(),
				token: token.token,
				payoutMethodId: sanitizedSnapshot.payoutMethodId
			});

			const integrityMismatch =
				!expectedSnapshot ||
				expectedSnapshot !== actualSnapshot ||
				parsedAmount !== reviewData.amount ||
				token.token !== reviewData.token.token ||
				sanitizedSnapshot.payoutMethodId !== reviewData.payoutMethodId;

			if (integrityMismatch) {
				securityMonitor.logEvent('unauthorized_access', 'high', 'Send review integrity mismatch detected', {
					context: 'send-flow.submit',
					expected: expectedSnapshot ?? 'missing',
					actual: actualSnapshot
				});
				setErrors({ form: 'Transaction details changed. Please review again.' });
				invalidateReviewIntegrity();
				goToStep('form');
				return;
			}

			goToStep('processing');
			setSending(true);

			try {
				let transactionHash: string | null = null;

				const payoutMethod = availablePayoutMethods.find((method: PayoutMethod) => method.id === sanitizedSnapshot.payoutMethodId) ?? availablePayoutMethods[0];

				if (payoutMethod.type === 'internal-keeta') {
					const tokenAddress = reviewData.token.token;
					const isBaseToken = tokenAddress === baseTokenAddress;

					// Generate a temporary transaction ID for immediate optimistic UI
					const tempTxId = `pending-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

					// Create preliminary optimistic record BEFORE firing transaction
					// This ensures badge count and card appear immediately
					if (normalizedNetwork) {
						const preliminaryRecord = createOptimisticHistoryEntry(
							normalizedNetwork,
							accountAddress,
							tempTxId,
							{
								type: OPERATION_TYPES.SEND,
								amount: reviewData.amount.toString(),
								token: reviewData.token.token,
								to: reviewData.to
							},
							reviewData.token.token
						);
						// Notify immediately so badge/card appear right away
						notifyActivityOfTransaction(tempTxId, preliminaryRecord);
					}

					// Fire-and-forget: dispatch transaction
					const sendPromise = sendTokens(
						reviewData.to,
						reviewData.amount,
						isBaseToken ? undefined : tokenAddress,
						undefined
					);

					// Handle result in background - update with real hash when available
					sendPromise
						.then((publishResult) => {
							let transactionHash: string | null = null;
							if (publishResult && typeof publishResult === 'object') {
								const candidate = publishResult as Record<string, unknown>;
								const possibleKeys = ['hash', 'txHash', 'transactionHash', 'id'];
								for (const key of possibleKeys) {
									const value = candidate[key];
									if (typeof value === 'string' && value.length > 0) {
										transactionHash = value;
										break;
									}
								}
							}

							// Update optimistic record with actual hash (optional refinement)
							// For now, just notify with the real hash for future history syncs
							if (transactionHash && normalizedNetwork) {
								const finalRecord = createOptimisticHistoryEntry(
									normalizedNetwork,
									accountAddress,
									transactionHash,
									{
										type: OPERATION_TYPES.SEND,
										amount: reviewData.amount.toString(),
										token: reviewData.token.token,
										to: reviewData.to
									},
									reviewData.token.token
								);
								notifyActivityOfTransaction(transactionHash, finalRecord, tempTxId);
							}

							// Refresh balances in background
							void onComplete();
						})
						.catch((error) => {
							secureLogger.error('Background transaction failed', error);
							showToast('Transaction failed. Please try again.', 'error');
						});

					// Immediately show success (optimistic)
					setResultMessage('Transaction submitted successfully.');
					showToast('Transaction submitted successfully!', 'success');
					if (lockAfter) {
						setPassword('');
					}
					setSending(false);
					goToStep('result');
					return;
				} else if (payoutMethod.type === 'anchor-network') {
					if (!assetMovementClient) {
						setErrors({ form: 'Anchor payout is not available at the moment.' });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					const anchorNetwork = normalizedNetwork;
					if (!anchorNetwork) {
						setErrors({ form: 'Anchor payout is not available on this network.' });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					const keetaNetworkId = anchorNetwork === 'main' ? ASSET_MOVEMENT_KEETA_MAINNET_ID : ASSET_MOVEMENT_KEETA_TESTNET_ID;
					const fromLocation: AssetLocationLike = `chain:keeta:${keetaNetworkId}` as AssetLocationLike;
					const toLocation: AssetLocationLike = `chain:evm:${ASSET_MOVEMENT_BASE_CHAIN_ID}` as AssetLocationLike;

					const tokenAddress = reviewData.token.token;

					const providers = await assetMovementClient.getProvidersForTransfer({
						asset: tokenAddress as MovableAsset,
						from: fromLocation,
						to: toLocation
					});

					if (!providers || providers.length === 0) {
						setErrors({ form: 'No Anchor providers available for this payout method.' });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					const provider = providers[0];

					const initiateRequest: KeetaAssetMovementAnchorInitiateTransferClientRequest = {
						asset: tokenAddress as MovableAsset,
						from: { location: fromLocation },
						to: {
							location: toLocation,
							recipient: sanitizedSnapshot.to.trim()
						},
						value: parsedAmount.toString()
					};

					const transfer = await provider.initiateTransfer(initiateRequest);

					if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
						try {
							chrome.runtime.sendMessage(
								{
									type: 'ANCHOR_TRACK_OUTBOUND_TRANSFER',
									transferId: transfer.transferId,
									asset: tokenAddress,
									fromLocation,
									toLocation,
									network: anchorNetwork,
									displayAmount: reviewData.displayAmount,
									ticker: reviewData.token.ticker || undefined,
									recipient: sanitizedSnapshot.to.trim()
								},
								() => {
									void chrome.runtime.lastError;
								}
							);
						} catch (error) {
							void error;
						}
					}

					const keetaInstructions = transfer.instructions.filter(
						(instruction: AssetTransferInstructions) => instruction.type === 'KEETA_SEND'
					);

					if (!keetaInstructions.length) {
						setErrors({ form: 'Anchor payout instructions are not supported by this wallet.' });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					const instruction = keetaInstructions[0];

					const keetaAmount = BigInt(instruction.value);

					const publishResult = await sendTokens(
						instruction.sendToAddress,
						keetaAmount,
						instruction.tokenAddress,
						undefined
					);

					if (publishResult && typeof publishResult === 'object') {
						const candidate = publishResult as Record<string, unknown>;
						const possibleKeys = ['hash', 'txHash', 'transactionHash', 'id'];
						for (const key of possibleKeys) {
							const value = candidate[key];
							if (typeof value === 'string' && value.length > 0) {
								transactionHash = value;
								break;
							}
						}
					}
				} else if (payoutMethod.type === 'bank') {
					if (!assetMovementClient) {
						setErrors({ form: 'Anchor payout is not available at the moment.' });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					const anchorNetwork = normalizedNetwork;
					if (!anchorNetwork) {
						setErrors({ form: 'Anchor payout is not available on this network.' });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					if (anchorNetwork !== 'main') {
						setErrors({ form: 'Bank cash-out is only available on mainnet.' });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					const bankCfg = payoutMethod.bankConfig;
					if (!bankCfg) {
						setErrors({ form: 'Bank payout is unavailable at the moment.' });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					const tokenTicker = reviewData.token.ticker;
					if (typeof tokenTicker !== 'string' || tokenTicker !== bankCfg.stableTicker) {
						setErrors({ form: `Select ${bankCfg.stableTicker} to cash out ${bankCfg.currency}.` });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					const hasKyc = await ensureKycVerified();
					if (!hasKyc) {
						setErrors({ form: 'Identity verification is required to cash out to a bank account.' });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					const tokenAddress = reviewData.token.token;
					const assetPair: AssetPair = {
						from: tokenAddress as MovableAsset,
						to: bankCfg.currency as unknown as MovableAsset
					};

					const fromLocation: AssetLocationLike = `chain:keeta:${ASSET_MOVEMENT_KEETA_MAINNET_ID}` as AssetLocationLike;
					const toLocation: AssetLocationLike = `bank-account:${bankCfg.bankAccountType}` as AssetLocationLike;

					const beneficiaryName = sanitizedSnapshot.bankDestination.beneficiaryName.trim();
					const bankName = sanitizedSnapshot.bankDestination.bankName.trim();

					let recipient: RecipientResolved;
					if (bankCfg.bankAccountType === 'us') {
						recipient = {
							type: 'bank-account',
							bankName: bankName || undefined,
							accountOwner: {
								type: 'unknown',
								beneficiaryName
							},
							accountType: 'us',
							accountNumber: sanitizedSnapshot.bankDestination.accountNumber.trim(),
							routingNumber: sanitizedSnapshot.bankDestination.routingNumber.trim(),
							accountTypeDetail: sanitizedSnapshot.bankDestination.accountTypeDetail
						} satisfies BankAccountAddressResolved;
					} else {
						recipient = {
							type: 'bank-account',
							bankName: bankName || undefined,
							accountOwner: {
								type: 'unknown',
								beneficiaryName
							},
							accountType: 'iban-swift',
							iban: sanitizedSnapshot.bankDestination.iban.trim(),
							bic: sanitizedSnapshot.bankDestination.bic.trim() || undefined
						} satisfies BankAccountAddressResolved;
					}

					const providers = await assetMovementClient.getProvidersForTransfer({
						asset: assetPair,
						from: fromLocation,
						to: toLocation,
						rail: bankCfg.rail
					});

					if (!providers || providers.length === 0) {
						setErrors({ form: 'No Anchor providers available for this payout method.' });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					const provider = providers[0];
					const initiateRequest: KeetaAssetMovementAnchorInitiateTransferClientRequest = {
						asset: assetPair,
						from: { location: fromLocation },
						to: {
							location: toLocation,
							recipient
						},
						value: parsedAmount.toString(),
						allowedRails: [bankCfg.rail]
					};

					const transfer = await provider.initiateTransfer(initiateRequest);

					if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
						try {
							const accountLast4 = bankCfg.bankAccountType === 'us'
								? sanitizedSnapshot.bankDestination.accountNumber.trim().slice(-4)
								: sanitizedSnapshot.bankDestination.iban.trim().replace(/\s+/g, '').slice(-4);
							const recipientLabel = `Bank ••••${accountLast4 || '••••'}`;

							chrome.runtime.sendMessage(
								{
									type: 'ANCHOR_TRACK_OUTBOUND_TRANSFER',
									transferId: transfer.transferId,
									asset: tokenAddress,
									fromLocation,
									toLocation,
									network: anchorNetwork,
									displayAmount: reviewData.displayAmount,
									ticker: reviewData.token.ticker || undefined,
									recipient: recipientLabel
								},
								() => {
									void chrome.runtime.lastError;
								}
							);
						} catch (error) {
							void error;
						}
					}

					const keetaInstructions = transfer.instructions.filter(
						(instruction: AssetTransferInstructions) => instruction.type === 'KEETA_SEND'
					);

					if (!keetaInstructions.length) {
						setErrors({ form: 'Anchor payout instructions are not supported by this wallet.' });
						setSending(false);
						invalidateReviewIntegrity();
						goToStep('form');
						return;
					}

					const instruction = keetaInstructions[0];
					const keetaAmount = BigInt(instruction.value);
					const publishResult = await sendTokens(
						instruction.sendToAddress,
						keetaAmount,
						instruction.tokenAddress,
						undefined
					);

					if (publishResult && typeof publishResult === 'object') {
						const candidate = publishResult as Record<string, unknown>;
						const possibleKeys = ['hash', 'txHash', 'transactionHash', 'id'];
						for (const key of possibleKeys) {
							const value = candidate[key];
							if (typeof value === 'string' && value.length > 0) {
								transactionHash = value;
								break;
							}
						}
					}
				}

				let optimisticRecord: HistoryEntryDB | undefined;

				if (transactionHash && normalizedNetwork) {
					optimisticRecord = createOptimisticHistoryEntry(
						normalizedNetwork,
						accountAddress,
						transactionHash,
						{
							type: OPERATION_TYPES.SEND,
							amount: reviewData.amount.toString(),
							token: reviewData.token.token,
							to: reviewData.to
						},
						reviewData.token.token
					);
				}

				notifyActivityOfTransaction(transactionHash, optimisticRecord);

				// Wait a bit for the transaction to propagate before refreshing balances
				await new Promise((resolve) => setTimeout(resolve, 1500));
				await onComplete();

				const successMessage = 'Transaction submitted successfully.';
				setResultMessage(successMessage);
				showToast('Transaction submitted successfully!', 'success');
				if (lockAfter) {
					setPassword('');
				}
				goToStep('result');
			} catch (error) {
				secureLogger.error('Failed to submit transaction', error);
				showToast('Transaction failed. Please try again.', 'error');

				if (error instanceof AssetMovementErrors.AdditionalKYCNeeded) {
					setErrors({ form: 'Additional KYC information is required. Please check your email or Anchor dashboard.' });
				} else if (error instanceof KeetaAnchorUserValidationError) {
					// Map validation errors to form fields if possible
					const fieldErrors: SendFormErrors = {};
					let generalError = 'Validation failed. Please check your inputs.';

					if (error.fields && Array.isArray(error.fields)) {
						for (const field of error.fields) {
							// Simple mapping based on path or message context
							const msg = field.message;
							if (field.path?.includes('amount') || msg.toLowerCase().includes('amount')) {
								fieldErrors.amount = msg;
								if (field.valueRules?.minimum) {
									fieldErrors.amount += ` Minimum: ${field.valueRules.minimum}`;
								}
							} else if (field.path?.includes('recipient') || field.path?.includes('to') || msg.toLowerCase().includes('address')) {
								fieldErrors.to = msg;
							} else {
								generalError = msg;
							}
						}
					}
					setErrors({ ...fieldErrors, form: Object.keys(fieldErrors).length > 0 ? undefined : generalError });
				} else {
					setErrors({ form: 'Failed to submit transaction. Please try again.' });
				}

				invalidateReviewIntegrity();
				goToStep('form');
			} finally {
				if (isMountedRef.current) {
					setSending(false);
					setPassword('');
				}
			}
		},
		[
			reviewData,
			sendTokens,
			sanitizeFormState,
			validateForm,
			goToStep,
			onComplete,
			baseTokenAddress,
			availablePayoutMethods,
			getTokenMetadata,
			invalidateReviewIntegrity,
			securityMonitor,
			unlockSession,
			assetMovementClient,
			normalizedNetwork,
			notifyActivityOfTransaction,
			setForm
		]
	);

	const handleSign = async () => {
		if (!reviewData) {
			return;
		}

		if (requirePasswordPerTransaction) {
			goToStep('password');
			return;
		}

		await submitTransaction();
	};

	const handlePasswordSubmit: React.FormEventHandler<HTMLFormElement> = async (event) => {
		event.preventDefault();
		if (!password.trim()) {
			setErrors({ password: 'Password is required.' });
			return;
		}
		setErrors({});
		setSending(true);

		try {
			const result = await unlockSession(password.trim());
			if (!result.success) {
				setErrors({ password: result.error || 'Unable to unlock wallet.' });
				setSending(false);
				return;
			}
			await submitTransaction();
		} catch (error) {
			secureLogger.error('Failed to unlock session', error);
			setErrors({ password: 'Unable to unlock session. Try again.' });
			setSending(false);
		}
	};

	const resetFlow = useCallback(() => {
		setForm(
			sanitizeFormState({
				to: '',
				toName: undefined,
				amount: '',
				tokenAddress: baseTokenAddress || null,
				payoutMethodId: DEFAULT_PAYOUT_METHOD_ID,
				bankDestination: {
					beneficiaryName: '',
					bankName: '',
					accountNumber: '',
					routingNumber: '',
					accountTypeDetail: 'checking',
					iban: '',
					bic: ''
				}
			})
		);
		setErrors({});
		setReviewData(null);
		setPassword('');
		goToStep('form');
		setResultMessage(null);
		closeMenus();
		invalidateReviewIntegrity();
	}, [baseTokenAddress, closeMenus, goToStep, sanitizeFormState, invalidateReviewIntegrity]);

	const handleClose = useCallback(() => {
		resetFlow();
		onClose();
	}, [resetFlow, onClose]);

	useEffect(() => {
		handleCloseRef.current = handleClose;
	}, [handleClose]);

	useEffect(() => {
		if (step !== 'result') {
			return;
		}

		const dismiss = () => handleCloseRef.current();
		const timeoutId = window.setTimeout(dismiss, 3000);
		const container = containerRef.current;

		container?.addEventListener('click', dismiss);

		return () => {
			clearTimeout(timeoutId);
			container?.removeEventListener('click', dismiss);
		};
	}, [step]);

	// --- Footer Hoisting Logic ---

	const footerContent = useMemo(() => {
		if (step === 'form') {
			return (
				<ActionButton
					label="Review Transaction"
					icon={<SendIcon size={18} />}
					variant="primary"
					fullWidth
					type="submit"
					form="send-form"
					disabled={!canReview}
				/>
			);
		}

		if (step === 'review') {
			return (
				<ActionButton
					label="Sign & Send"
					icon={<CheckCircle2 size={18} />}
					variant="primary"
					fullWidth
					onClick={handleSign}
					disabled={sending}
				/>
			);
		}

		if (step === 'password') {
			return (
				<ActionButton
					label={sending ? 'Unlocking...' : 'Unlock & Send'}
					icon={sending ? <Loader2 size={18} className="animate-spin" /> : <LockKeyhole size={18} />}
					variant="primary"
					fullWidth
					type="submit"
					form="password-form"
					disabled={sending || !password.trim()}
				/>
			);
		}

		if (step === 'processing') {
			return null; // No footer actions during processing
		}

		if (step === 'result') {
			return null;
		}

		if (step === 'payout') {
			return null;
		}

		return null;
	}, [
		step,
		canReview,
		handleSign,
		sending,
		password,
		handleClose
	]);

	useEffect(() => {
		if (onFooterChange) {
			onFooterChange(footerContent);
		}
	}, [onFooterChange, footerContent]);

	const handleBack = () => {
		if (step === 'review') {
			invalidateReviewIntegrity();
			goToStep('form');
		} else if (step === 'password') {
			goToStep('review');
		} else if (step === 'form') {
			goToStep('payout');
		} else {
			// payout or result step - go back to dashboard/close
			handleClose();
		}
	};

	const visibleContacts = useMemo(() => {
		if (selectedPayoutMethod.id === 'base-anchor') {
			return contacts.filter((contact) => contact.network === 'base');
		}
		return contacts;
	}, [contacts, selectedPayoutMethod.id]);

	const renderTokenIcon = (token: TokenRow) => {
		const tokenIcon = token.metadata ? getTokenIconFromMetadata(token.metadata) : null;
		const icon = tokenIcon || (token.ticker === 'KTA' ? getBaseTokenIcon() : null);
		const cryptoIconUrl = token.ticker ? getCryptoIconUrl(token.ticker) : undefined;
		const fallbackIcon = !icon ? createFallbackTokenIcon(token.ticker || 'T') : null;
		const src = icon
			? getTokenIconDataUrl(icon)
			: cryptoIconUrl ?? (fallbackIcon ? getTokenIconDataUrl(fallbackIcon) : null);
		const fallbackLabel = token.ticker?.slice(0, 2).toUpperCase() || 'T';

		if (src) {
			return <img src={src} alt={`${token.ticker || 'Token'} icon`} />;
		}

		return (
			<div className="send-token-fallback" aria-hidden="true">
				{fallbackLabel}
			</div>
		);
	};

	const renderStep = (stepToRender: SendStep) => {
		if (stepToRender === 'payout') {
			// Filter methods based on network (same logic as PayoutMethodSelector)
			// Note: payoutMethodsForNetwork also applies themed bank icons (flags) and mainnet-only disabling.
			const methodsToRender = payoutMethodsForNetwork.filter((m) => {
				if (m.type === 'internal-keeta') return true;
				if (m.type === 'anchor-network') return normalizedNetwork === 'main' || normalizedNetwork === 'test';
				if (m.type === 'bank') {
					if (normalizedNetwork !== 'main') return false;
					if (m.bankConfig?.currency === 'EUR') return false; // Disable EUR for now if needed, or keep
					return true;
				}
				return false;
			});

			return (
				<div className="send-payout-step">
					<PopupPageHeader
						title="Select Destination"
						subtitle="Where do you want to send tokens?"
					/>
					<PayoutMethodStep
						options={methodsToRender}
						onSelect={(method) => {
							handleSelectPayoutMethod(method as unknown as PayoutMethod);
							goToStep('form');
						}}
					/>
				</div>
			);
		}

		if (stepToRender === 'form') {
			return (
				<form id="send-form" className="page-form send-form token-form" onSubmit={handleReview} noValidate>
					<PopupPageHeader
						title="Send tokens"
						subtitle="Send tokens from your wallet"
					/>
					<div className="send-form-grouped-card">
						<div className="send-form-grouped-row">
							<label className="send-form-label">From</label>
							<FromSelector
								walletName={walletName}
								address={shortAddress(accountAddress)}
								profileName={profile?.displayName}
								avatarUrl={profile?.avatar
									? (profile.avatar.format === 'svg'
										? `data:image/svg+xml;utf8,${encodeURIComponent(profile.avatar.data)}`
										: `data:image/webp;base64,${profile.avatar.data}`)
									: undefined}
								className="send-form-grouped-input"
							/>
						</div>

						{isBankPayout ? (
							<div className="send-form-grouped-row" style={{ flexDirection: 'column', gap: 12 }}>
								<h3 className="send-section-title" style={{ margin: 0 }}>Bank destination</h3>
								{bankQuoteLoading ? (
									<Banner variant="info" title="Calculating quote" description="Fetching estimated bank payout details." />
								) : bankQuoteError ? (
									<Banner variant="warning" title="Quote unavailable" description={bankQuoteError} />
								) : bankQuote ? (
									<Banner
										variant="info"
										title={bankQuote.rate ?? 'Estimated payout'}
										description={`${bankQuote.estimatedReceive ?? ''}${bankQuote.fee ? ` · Fee: ${bankQuote.fee}` : ''}`.trim()}
									/>
								) : null}
								{kycStatus === 'unverified' ? (
									<>
										<div className="bg-warning-bg border border-warning-border rounded-[12px] p-[12px] flex gap-[12px] items-start mb-[16px] text-[13px] text-text">
											<ShieldAlert size={18} className="text-warning shrink-0 mt-[2px]" />
											<div className="flex flex-col gap-[4px]">
												<span className="font-semibold text-warning">Identity verification required</span>
												<span className="opacity-90 leading-snug">
													Complete verification in Certificates to cash out to a bank account.
												</span>
											</div>
										</div>
									</>
								) : null}

								<div className="flex flex-col gap-4">
									<div className="send-input-wrapper">
										<label className="text-xs font-medium text-muted mb-1 block">
											Beneficiary Name
										</label>
										<Input
											type="text"
											className="send-input"
											placeholder="e.g. John Doe"
											value={form.bankDestination.beneficiaryName}
											onChange={handleBankInputChange('beneficiaryName')}
										/>
										{errors.bankBeneficiaryName ? (
											<span className="send-field-error" role="alert">
												{errors.bankBeneficiaryName}
											</span>
										) : null}
									</div>
									<div className="send-input-wrapper">
										<label className="text-xs font-medium text-muted mb-1 block">
											Bank Name
										</label>
										<Input
											type="text"
											className="send-input"
											placeholder="e.g. Chase Bank"
											value={form.bankDestination.bankName}
											onChange={handleBankInputChange('bankName')}
										/>
										{errors.bankName ? (
											<span className="send-field-error" role="alert">
												{errors.bankName}
											</span>
										) : null}
									</div>

									{bankConfig?.bankAccountType === 'us' ? (
										<>
											<div className="send-input-wrapper">
												<label className="text-xs font-medium text-muted mb-1 block">
													Account Type
												</label>
												<button
													type="button"
													className="send-input flex items-center justify-between cursor-pointer"
													onClick={() => setIsAccountTypeOpen(true)}
												>
													<div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
														<Building2 size={16} className="text-muted" />
														<span className="text-text">
															{form.bankDestination.accountTypeDetail === 'checking' ? 'Checking' : 'Savings'}
														</span>
													</div>
													<ChevronDown size={16} className="text-muted" />
												</button>
											</div>

											<div className="send-input-wrapper">
												<label className="text-xs font-medium text-muted mb-1 block">
													Routing Number
												</label>
												<Input
													type="text"
													className="send-input"
													placeholder="9 digits"
													value={form.bankDestination.routingNumber}
													disabled={normalizedNetwork !== 'main'}
													onChange={handleBankInputChange('routingNumber', { mode: 'numeric' })}
												/>
												{errors.bankRoutingNumber ? (
													<span className="send-field-error" role="alert">
														{errors.bankRoutingNumber}
													</span>
												) : null}
											</div>
											<div className="send-input-wrapper">
												<label className="text-xs font-medium text-muted mb-1 block">
													Account Number
												</label>
												<Input
													type="text"
													className="send-input"
													placeholder="Account / Member #"
													value={form.bankDestination.accountNumber}
													disabled={normalizedNetwork !== 'main'}
													onChange={handleBankInputChange('accountNumber', { mode: 'numeric' })}
												/>
												{errors.bankAccountNumber ? (
													<span className="send-field-error" role="alert">
														{errors.bankAccountNumber}
													</span>
												) : null}
											</div>
										</>
									) : (
										<>
											<div className="send-input-wrapper">
												<label className="text-xs font-medium text-muted mb-1 block">
													IBAN
												</label>
												<Input
													type="text"
													className="send-input"
													placeholder="IBAN"
													value={form.bankDestination.iban}
													disabled={normalizedNetwork !== 'main'}
													onChange={handleBankInputChange('iban')}
												/>
												{errors.bankIban ? (
													<span className="send-field-error" role="alert">
														{errors.bankIban}
													</span>
												) : null}
											</div>
											<div className="send-input-wrapper">
												<label className="text-xs font-medium text-muted mb-1 block">
													BIC / SWIFT
												</label>
												<Input
													type="text"
													className="send-input"
													placeholder="Optional"
													value={form.bankDestination.bic}
													disabled={normalizedNetwork !== 'main'}
													onChange={handleBankInputChange('bic')}
												/>
												{errors.bankBic ? (
													<span className="send-field-error" role="alert">
														{errors.bankBic}
													</span>
												) : null}
											</div>
										</>
									)}
								</div>
							</div>
						) : (
							<div className="send-form-grouped-row">
								<div className="send-form-label">
									<span>To address</span>
								</div>
								<div className="send-form-grouped-input-row">
									<div className="send-input-wrapper send-form-grouped-input-wrapper" style={{ margin: 0, flex: 1 }}>
										{form.toName ? (
											<div className="send-selected-card" style={{ border: 'none', background: 'transparent', padding: 0 }}>
												<div className="send-selected-card-content">
													<ReviewAddressDisplay
														client={client}
														address={form.to}
														fallbackName={form.toName}
														network={selectedPayoutMethod.id === 'base-anchor' ? 'base' : 'keeta'}
													/>
												</div>
												<Button
													type="button"
													className="send-selected-card-clear"
													onClick={() => {
														setForm((prev) =>
															sanitizeFormState({ ...prev, to: '', toName: undefined })
														);
													}}
													variant="ghost"
													aria-label="Clear recipient"
												>
													<X size={16} />
												</Button>
											</div>
										) : (
											<Input
												type="text"
												className="send-form-grouped-input"
												placeholder={toAddressPlaceholder}
												value={form.to}
												onChange={handleInputChange('to')}
											/>
										)}
										{errors.to ? (
											<span className="send-field-error" role="alert">
												{errors.to}
											</span>
										) : null}
									</div>
									<Button
										type="button"
										className="send-contacts-button-grouped"
										onClick={toggleContactMenu}
										variant="ghost"
										aria-label="Open Contacts"
										title="Open Contacts"
									>
										<UserRoundPlus size={18} />
									</Button>
								</div>
							</div>
						)}

						<div className="send-form-grouped-row">
							<div className="send-form-label">
								<span>Amount</span>
								<Button type="button" className="send-form-label-action" onClick={handleUseMaxAmount} variant="ghost">
									Available: {formattedAvailableBalance}
								</Button>
							</div>
							<div className="send-form-grouped-amount-container">
								<Input
									type="text"
									className="send-amount-input send-form-grouped-input"
									value={form.amount}
									onChange={handleInputChange('amount')}
									placeholder="0.00"
									inputMode="decimal"
									autoComplete="off"
								/>
								<Button type="button" className="send-token-selector send-form-grouped-selector" onClick={toggleTokenMenu} variant="ghost">
									{selectedToken ? (
										<>
											<div className="send-token-icon" style={{ width: 16, height: 16 }}>{renderTokenIcon(selectedToken)}</div>
											<span className="send-token-symbol">{selectedToken.ticker || '—'}</span>
										</>
									) : (
										<span className="send-token-placeholder">Select Token</span>
									)}
									<ChevronDown size={14} />
								</Button>
							</div>
							{errors.amount ? (
								<span className="send-field-error" role="alert">
									{errors.amount}
								</span>
							) : null}
						</div>

						<div
							className="send-form-error"
							role="alert"
							aria-live="polite"
							aria-atomic="true"
						>
							{errors.form ?? ''}
						</div>
					</div>
				</form>
			);
		}

		if (stepToRender === 'review' && reviewData) {
			return (
				<div className="send-review">
					<PopupPageHeader
						title="Review Transaction"
						subtitle="Double check the details before sending."
					/>
					<div className="send-review-container">
						<section className="send-review-section">
							<div className="send-review-list">
								{/* From */}
								<div className="send-review-list-item">
									<span className="send-review-label"><Wallet size={14} />From</span>
									<div className="send-review-value-group">
										<ReviewAddressDisplay
											client={client}
											address={accountAddress}
											fallbackName={walletName}
											network="keeta" // Default to Keeta for own profile
										/>
									</div>
								</div>

								{/* To */}
								<div className="send-review-list-item">
									<span className="send-review-label"><SendIcon size={14} />To</span>
									<div className="send-review-value-group">
										<ReviewAddressDisplay
											client={client}
											address={reviewData.to}
											fallbackName={reviewData.toName || (reviewData.to === accountAddress ? 'Self' : undefined)}
											network={reviewData.payoutMethodId === 'base-anchor' ? 'base' : 'keeta'}
										/>
									</div>
								</div>

								{/* Token Name */}
								<div className="send-review-list-item">
									<span className="send-review-label"><Coins size={14} />Token Name</span>
									<div className="send-review-value-group">
										<AutoFitText className="send-review-value send-review-value--name">
											{reviewData.token.name || 'Unknown token'}
										</AutoFitText>
									</div>
								</div>

								{/* Amount */}
								<div className="send-review-list-item">
									<span className="send-review-label"><CreditCard size={14} />Amount</span>
									<div className="send-review-value-group">
										<span className="send-review-value send-review-value--number">
											{reviewData.displayAmount}
										</span>
										<div className="send-review-token-symbol">
											<span>{reviewData.token.ticker || '\u2014'}</span>
											<div className="send-review-token-icon">{renderTokenIcon(reviewData.token)}</div>
										</div>
										<span className="send-review-subvalue">Remaining: {reviewData.remainingDisplay}</span>
									</div>
								</div>

								{/* Risk */}
								<div className="send-review-list-item">
									<span className="send-review-label"><ShieldAlert size={14} />Risk</span>
									<div className="send-review-value-group">
										<div>
											<div className="send-risk-level">{reviewData.riskLevel.charAt(0).toUpperCase() + reviewData.riskLevel.slice(1)}</div>
											<ul className="send-risk-messages">
												{reviewData.riskMessages.map((message, index) => (
													<li key={index}>{message}</li>
												))}
											</ul>
										</div>
									</div>
								</div>
							</div>

							{/* Bank Payout Quote */}
							{isBankPayout && bankQuote && (
								<div className="send-review-list-item send-review-list-item--quote">
									<span className="send-review-label"><CreditCard size={14} />Bank Payout Quote</span>
									<div className="send-review-value-group send-review-quote-details">
										<div className="send-review-quote-row">
											<span className="send-review-quote-label">Rate:</span>
											<span className="send-review-value">{bankQuote.rate}</span>
										</div>
										<div className="send-review-quote-row">
											<span className="send-review-quote-label">You'll receive:</span>
											<span className="send-review-value send-review-value--highlight">{bankQuote.estimatedReceive}</span>
										</div>
										<div className="send-review-quote-row">
											<span className="send-review-quote-label">Fee:</span>
											<span className="send-review-subvalue">{bankQuote.fee}</span>
										</div>
										{bankQuote.expiresAt && (
											<div className="send-review-quote-row send-review-quote-expiry">
												<span className="send-review-quote-label">Quote refreshes automatically</span>
											</div>
										)}
									</div>
								</div>
							)}
						</section>
					</div>

				</div>
			);
		}

		if (stepToRender === 'password') {
			return (
				<form className="send-password" onSubmit={handlePasswordSubmit} id="password-form">
					<div className="send-password-content">
						<div className="send-password-center">
							<div className="send-password-input-wrapper">
								<PopupPageHeader
									title="Confirm password"
									subtitle={
										<>
											This extra step is required because "Password per transaction" is enabled in your wallet settings.
											<br />
											To change this, click{' '}
											<Button
												type="button"
												className="send-settings-link"
												onClick={onNavigateToSettings}
												variant="surface"
											>
												<Settings size={14} />
												Settings
											</Button>
										</>
									}
								/>

								<h3 className="send-section-title">Password</h3>
								<div className="password-input-container">
									<Input
										type={showPassword ? 'text' : 'password'}
										className="glass-input input-full"
										placeholder="Enter password"
										value={password}
										onChange={(e) => setPassword(e.target.value)}
										autoComplete="current-password"
									/>
									<Button
										type="button"
										className="password-toggle-btn"
										onClick={() => setShowPassword((value) => !value)}
										aria-label={showPassword ? 'Hide password' : 'Show password'}
										variant="surface"
									>
										{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
									</Button>
								</div>
								{errors.password ? (
									<span className="send-field-error" role="alert">
										{errors.password}
									</span>
								) : null}
							</div>
						</div>
					</div>
				</form>
			);
		}

		if (stepToRender === 'processing') {
			return (
				<div className="send-processing" role="status" aria-live="polite">
					<div className="send-processing-content">
						<div className="send-processing-visual">
							{processingVideoError ? (
								<div className="send-processing-fallback" role="img" aria-label="Keeta avatar">
									KEETA
								</div>
							) : (
								<video
									className="send-processing-video"
									autoPlay
									loop
									muted
									playsInline
									onError={() => setProcessingVideoError(true)}
									onLoadedData={() => setProcessingVideoError(false)}
								>
									<source src={PROCESSING_AVATAR_URL} type="video/mp4" />
									Your browser does not support the video tag.
								</video>
							)}
						</div>
						<h2 className="send-processing-title">Processing Transaction</h2>
						<p className="send-processing-description">
							Please wait while your transaction is being processed...
						</p>
					</div>
				</div>
			);
		}

		if (stepToRender === 'result') {
			const isAnchorPayout = selectedPayoutMethod.type === 'anchor-network' || selectedPayoutMethod.type === 'bank';
			const hasTransferStatus = isAnchorPayout && transferStatus;
			const isPending = hasTransferStatus && !['completed', 'failed', 'cancelled', 'canceled'].some(
				s => (transferStatus.status || '').toLowerCase().includes(s)
			);

			return (
				<div className="send-result" role="status" aria-live="polite">
					<div className="send-result-content">
						<div className="send-result-icon">
							{isPending ? (
								<Clock size={48} className="animate-pulse" />
							) : (
								<CheckCircle2 size={48} />
							)}
						</div>
						<h2 className="send-result-title">
							{isPending ? 'Transfer In Progress' : 'Transaction Complete'}
						</h2>
						<p className="send-result-description">{resultMessage}</p>
						{hasTransferStatus && (
							<div className="send-result-status">
								<p className="send-result-status-text">
									Status: <strong>{transferStatus.status || 'Pending'}</strong>
								</p>
								{transferStatus.evmTxHash && (
									<a
										href={`https://basescan.org/tx/${transferStatus.evmTxHash}`}
										target="_blank"
										rel="noopener noreferrer"
										className="send-result-tx-link"
										onClick={(e) => e.stopPropagation()}
									>
										View on BaseScan ↗
									</a>
								)}
							</div>
						)}
						<p className="send-result-hint">
							{isPending
								? 'Your transfer is being processed. You can close this window.'
								: 'Closing shortly or tap anywhere to dismiss.'}
						</p>
					</div>
				</div>
			);
		}

		return null;
	};

	const stageClasses = ['send-flow-stage', 'sliding-stage'];
	if (isStepAnimating) stageClasses.push('send-flow-stage--animating', 'sliding-stage--animating');

	const getStepTitle = (step: SendStep) => {
		switch (step) {
			case 'payout': return 'Select Destination';
			case 'form': return 'Send Token';
			case 'review': return 'Review Transaction';
			case 'password': return 'Confirm Transaction';
			case 'processing': return 'Processing';
			case 'result': return 'Transaction Complete';
			default: return 'Send Token';
		}
	};

	const getStepIcon = (step: SendStep) => {
		switch (step) {
			case 'payout': return <Wallet size={16} />;
			case 'form': return <SendIcon size={16} />;
			case 'review': return <Search size={16} />;
			case 'password': return <LockKeyhole size={16} />;
			case 'processing': return <Clock size={16} />;
			case 'result': return <CheckCircle2 size={16} />;
			default: return <SendIcon size={16} />;
		}
	};

	const progress = useMemo(() => {
		const progressSteps: readonly SendStep[] = requirePasswordPerTransaction
			? SEND_STEP_FLOW
			: SEND_STEP_FLOW.filter((value) => value !== 'password');

		const currentIndex = progressSteps.indexOf(step);
		if (currentIndex === -1) {
			return 0;
		}

		if (progressSteps.length <= 1) {
			return 100;
		}

		return Math.round(((currentIndex + 1) / progressSteps.length) * 100);
	}, [requirePasswordPerTransaction, step]);

	return (
		<PopupShellAction
			title={getStepTitle(step)}
			titleIcon={getStepIcon(step)}
			onBack={handleBack}
			progress={progress}
			footer={footerContent}
			className="send-flow-shell"
		>
			<div className="send-flow token-form-page" ref={containerRef}>

				<div className={stageClasses.join(' ')} data-direction={stepDirection}>
					<div className="send-flow-panel send-flow-panel--current sliding-panel sliding-panel--current">
						{renderStep(step)}
					</div>
					{isStepAnimating && previousStep ? (
						<div className="send-flow-panel send-flow-panel--previous sliding-panel sliding-panel--previous">
							{renderStep(previousStep)}
						</div>
					) : null}
				</div>
				{/* Contact, Payout, and Token menus */}
				{isContactMenuOpen && (
					<div className="send-contacts-menu-backdrop" onClick={toggleContactMenu}>
						<div
							className="send-contacts-menu"
							role="dialog"
							aria-modal="true"
							onClick={(e) => e.stopPropagation()}
							ref={contactMenuRef}
						>
							<div className="send-contacts-menu-header">
								<h3 className="send-contacts-menu-title">Select Contact</h3>
								<Button type="button" className="send-contacts-menu-close" onClick={toggleContactMenu} aria-label="Close contact menu" variant="ghost">
									<ArrowLeft size={16} />
								</Button>
							</div>
							<div className="send-contacts-menu-content">
								{isLoadingContacts ? (
									<div className="send-contacts-loading">Loading contacts...</div>
								) : (
									<ul className="send-contacts-menu-list">
										{/* Add Contact Row */}
										<li>
											<Button
												type="button"
												className="send-contacts-menu-item send-contacts-menu-item--add"
												onClick={() =>
													onNavigateToAddContact(undefined, {
														to: form.to,
														amount: form.amount,
														tokenAddress: form.tokenAddress
													})
												}
												variant="ghost"
											>
												<div className="send-contacts-menu-avatar" aria-hidden="true">
													<Plus size={16} />
												</div>
												<div className="send-contacts-menu-info">
													<span className="send-contacts-menu-name">Add a new contact</span>
												</div>
											</Button>
										</li>
										{/* Existing Contacts */}
										{visibleContacts.map((contact) => (
											<li key={contact.address}>
												<CachedContactItem
													contact={contact}
													onSelect={handleSelectContact}
													getNetworkIconUrl={getContactNetworkIconUrl}
													client={client}
												/>
											</li>
										))}
									</ul>
								)}
							</div>
						</div>
					</div>
				)}

				{isTokenMenuOpen && (
					<div className="send-token-menu-backdrop" onClick={toggleTokenMenu}>
						<div
							className="send-token-menu"
							role="dialog"
							aria-labelledby="token-menu-title"
							aria-modal="true"
							onClick={(e) => e.stopPropagation()}
							ref={tokenMenuRef}
						>
							<div className="send-token-menu-header">
								<h3 id="token-menu-title" className="send-token-menu-title">Select Token</h3>
								<Button
									type="button"
									className="send-token-menu-close"
									onClick={toggleTokenMenu}
									aria-label="Close token menu"
									variant="ghost"
								>
									<ArrowLeft size={16} />
								</Button>
							</div>
							<div className="send-token-menu-content">
								<div className="send-token-menu-list">
									<ul role="listbox" aria-label="Available tokens">
										{visibleTokens.map((token) => (
											<li
												key={token.token}
												role="option"
												tabIndex={0}
												onClick={() => handleSelectToken(token)}
												className="token-card token-card--clickable"
											>
												<div className="token-card-icon">{renderTokenIcon(token)}</div>
												<div className="token-card-meta">
													<span className="token-card-name">
														{token.name || 'Unknown token'}
														{resolverSupportedTokens.has(token.token) && (
															<BadgeCheck size={14} className={token.ticker === 'KTA' ? 'profile-verified-badge--kta' : 'profile-verified-badge'} aria-label="Supported by Default Resolver" />
														)}
													</span>
													{token.ticker ? <span className="token-card-symbol">{token.ticker}</span> : null}
												</div>
												<div className="token-card-amount">
													<span className="token-card-amount-value">
														{formatTokenAmountWithCommas(token.amount ?? 0n, token.decimalPlaces)}
													</span>
													{token.ticker ? (
														<span className="token-card-amount-ticker">{token.ticker}</span>
													) : null}
												</div>
											</li>
										))}
									</ul>
								</div>
							</div>
						</div>
					</div>
				)}

				<SlideUpPanel
					isOpen={isAccountTypeOpen}
					onClose={() => setIsAccountTypeOpen(false)}
					title="Account Type"
					closeIcon={<ArrowLeft size={20} />}
				>
					<div className="send-payout-list">
						{[
							{ id: 'checking', label: 'Checking', type: 'checking' },
							{ id: 'savings', label: 'Savings', type: 'savings' }
						].map((opt) => (
							<button
								key={opt.id}
								type="button"
								className="token-card token-card--clickable send-payout-card"
								onClick={() => {
									setIsAccountTypeOpen(false);
									setForm((prev) =>
										sanitizeFormState({
											...prev,
											bankDestination: {
												...prev.bankDestination,
												accountTypeDetail: opt.type as BankAccountTypeDetail
											}
										})
									);
								}}
							>
								<div className="token-card-icon text-muted" aria-hidden="true">
									<Building2 size={18} />
								</div>
								<div className="token-card-meta">
									<span className="token-card-name">{opt.label}</span>
								</div>
								{form.bankDestination.accountTypeDetail === opt.type && (
									<div className="token-card-amount text-success" aria-hidden="true">
										<CheckCircle2 size={18} />
									</div>
								)}
							</button>
						))}
					</div>
				</SlideUpPanel>
			</div>
		</PopupShellAction>
	);
};

export default SendFlow;
