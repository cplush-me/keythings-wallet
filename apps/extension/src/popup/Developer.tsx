import React from 'react';
import {
	AlertTriangle,
	ArrowLeft,
	ArrowRight,
	Check,
	CheckCircle,
	Code2,
	Coins,
	Copy,
	ExternalLink,
	Flame,
	Globe,
	Globe2,
	HardDrive,
	Loader2,
	Lock,
	Plus,
	RefreshCcw,
	Send,
	Settings,
	Shield,
	ShieldCheck,
	Sparkles,
	Wrench,
	Upload,
	Trash2,
	UserX,
	LockKeyhole,
	ChevronDown,
	Activity
} from 'lucide-react';
import { Button, Input } from '@keythings/extension-ui';
import { Either, Schema } from 'effect';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { applyBuilderPlanAsync, buildTokenDistributeBundle, buildTokenSupplyBundle, readAccountDefaultPermissionFlags, readAccountSupply } from '@keetanetwork/wallet-core';
import type { TokenAddress } from '~/lib/keeta-account-types';
import { useUserClient } from '~/lib/use-user-client';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
// import { sessionManager } from '~/lib/session-manager';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { getWalletSettings } from '~/lib/settings';
import { sendRuntimeMessage } from '~/lib/runtime-messaging';
import { TokenInfo, type TokenMetadataV2 } from '~/types/token';
import { getTokenIconFromMetadata, getTokenIconDataUrl, createFallbackTokenIcon, getTokenDisplayName } from '~/lib/keeta-amount-utils';
import { formatTokenAmount } from '~/lib/token-service';
import { secureLogger } from '~/lib/secure-logger';
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION, type SlideDirection } from './hooks/useSlidingPanels';
import { listCreatedTokens as listCreatedTokensHelper } from '~/features/tokens/model/list-created-tokens';
import { getTokenPermissionSummary } from '~/features/tokens/model/token-permissions';
import { setTokenAccess as setTokenAccessSDK } from '~/features/tokens/model/token-access-control';
import { getBlockedAccountsFromSDK, getAccountsWithAccess } from '~/lib/blocked-accounts';
import { updateTokenInfo as updateTokenInfoHelper } from '~/features/tokens/model/token-metadata';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateCreatedTokensQueries } from '~/lib/use-created-tokens';
import { invalidateTokenBalancesQueries } from '~/lib/use-token-balance';
import { createTokenWithMetadata } from '~/features/tokens/model/token-creation';
import { assertTokenPublicKeyString, isTokenPublicKeyString } from '~/lib/keeta-utils';
import { parseDecimalStringToBigInt } from '~/lib/keeta-amount-utils';
import { NetworkErrorHandler, retryNetworkOperation } from '~/lib/network-error-handler';
import { safeParseJson } from '~/lib/safe-json';
import { convertImageSmart, getIconUrlFromResult } from '~/lib/image-to-svg';
import { METADATA_CHAR_LIMIT, calculateMetadataSize, buildMetadataWithIcon, calculateIconBudget } from '~/lib/metadata-budget';
import ActionButton from './components/ActionButton';
import { useTokenStyles } from './hooks/useTokenStyles';
import { PopupPageHeader } from './components/PopupPageHeader';
import SkeletonCard from './components/SkeletonCard';
import BlockedAccounts from './BlockedAccounts';
import AddBlockedAccount from './AddBlockedAccount';
import ApprovedAccounts from './ApprovedAccounts';
import AddApprovedAccount from './AddApprovedAccount';
import Admins from './Admins';
import AddAdmin from './AddAdmin';
import AddStorageAdmin from './AddStorageAdmin';
import {
	fetchTokenSupplyState,
	formatSupplyAmount,
	TokenSupplyState
} from '~/features/tokens/model/token-supply';
import { BurnTokensPage } from '~/popup/components/BurnTokensPage';
import { MintTokensPage } from '~/popup/components/MintTokensPage';
import { DistributeTokensPage } from '~/popup/components/DistributeTokensPage';
import CreateStorage from './CreateStorage';
import ManageStorage from './ManageStorage';
import { StorageDetailContent } from './StorageDetailContent';
import { sanitizeUserInput } from '~/lib/ui-security';
import { createDistributionSubmissionSchema } from '~/lib/validation/distribution';
import { securityMonitor } from '~/lib/security-monitor';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupShell } from './components/PopupShell';
import { showToast } from '~/lib/ui-store';

import { PROCESSING_ANIMATION_URL as PROCESSING_AVATAR_URL } from './lib/assets';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';

// Animation is now handled by Dashboard


const toTokenAddress = (address: string): TokenAddress => {
	if (!isTokenPublicKeyString(address)) {
		throw new Error('Invalid token account address');
	}
	return assertTokenPublicKeyString(address);
};

const safeTokenAddress = (address?: string | null) => (
	address && isTokenPublicKeyString(address) ? toTokenAddress(address) : undefined
);


type DeveloperProps = {
	onBack: () => void;
	initialView?: DeveloperView;
	selectedToken?: TokenInfo | null;
	onNavigateToAddContact?: (prefillAddress?: string) => void;
};

const TokenIconDataSchema = Schema.Struct({
	type: Schema.optional(Schema.Union(Schema.Literal('letter'), Schema.Literal('image'), Schema.Literal('svg'))),
	letter: Schema.optional(Schema.String),
	bgColor: Schema.optional(Schema.String),
	textColor: Schema.optional(Schema.String),
	shape: Schema.optional(Schema.Union(Schema.Literal('circle'), Schema.Literal('square'))),
	imageData: Schema.optional(Schema.String),
	svgData: Schema.optional(Schema.String)
});

type TokenIconData = Schema.Schema.Type<typeof TokenIconDataSchema>;

// V2 Token Creation Metadata Schema - aligned with KeetaNet SDK
// Supports SVG icons (preferred) and raster fallback
const TokenCreationMetadataSchema = Schema.Struct({
	v: Schema.optional(Schema.Literal('2')),
	ticker: Schema.String,
	decimalPlaces: Schema.Number,
	accessMode: Schema.Union(Schema.Literal('private'), Schema.Literal('public')),
	name: Schema.optional(Schema.String),
	// Optional local-only fields preserved for draft flows
	supply: Schema.optional(Schema.String),
	// V2: SVG preferred, raster fallback
	iconSvg: Schema.optional(Schema.String),   // SVG string (most efficient)
	icon: Schema.optional(Schema.String),      // Base64 raster data (fallback)
	iconType: Schema.optional(Schema.String)   // MIME type for raster
});

type TokenCreationMetadata = Schema.Schema.Type<typeof TokenCreationMetadataSchema>;

type TokenIconPayload =
	| { format: 'svg'; data: string }
	| { format: 'raster'; data: string; mimeType?: string };

type PendingTokenCreation = {
	id: string;
	tokenInfo: {
		name: string;
		description: string;
		metadata: string;
		defaultPermission: string[];
		supply: string;
	};
	adminAddress: string;
	createdAt: number;
};

type DeveloperView =
	| 'main'
	| 'create-token'
	| 'create-storage'
	| 'manage-storage'
	| 'storage-detail'
	| 'review-token-creation'
	| 'token-creation-password'
	| 'token-creation-processing'
	| 'token-creation-result'
	| 'token-detail'
	| 'token-detail-edit'
	| 'token-supply'
	| 'wallet-access'
	| 'blocked-accounts'
	| 'add-blocked-account'
	| 'approved-accounts'
	| 'add-approved-account'
	| 'admins'
	| 'add-admin'
	| 'burn-tokens'
	| 'mint-tokens'
	| 'distribute-tokens'
	| 'distribute-tokens'
	| 'past-distribution'
	| 'storage-admins'
	| 'storage-add-admin';

const VIEW_TRANSITION_DURATION = SLIDING_PANEL_TRANSITION_DURATION;

const DEVELOPER_VIEW_ORDER: readonly DeveloperView[] = [
	'main',
	'create-token',
	'review-token-creation',
	'token-creation-password',
	'token-creation-processing',
	'token-creation-result',
	'token-detail',
	'token-detail-edit',
	'token-supply',
	'wallet-access',
	'create-storage',
	'manage-storage',
	'manage-storage',
	'storage-detail',
	'storage-admins',
	'storage-add-admin',
	'burn-tokens',
	'mint-tokens',
	'distribute-tokens',
	'past-distribution'
];

const Developer: React.FC<DeveloperProps> = ({
	onBack,
	initialView = 'token-detail',
	selectedToken: propselectedToken,
	onNavigateToAddContact
}) => {
	useTokenStyles(true);

	const { account, client, network } = useUserClient();
	const { unlockSession } = useKeeta(state => ({ unlockSession: state.unlockSession }), shallow);
	const mountedRef = useMountedRef();
	const queryClient = useQueryClient();

	// Scroll hint state for Create Token form
	const [showScrollHint] = React.useState(false);
	const formRef = React.useRef<HTMLFormElement>(null);

	// Navigation state
	const {
		active: activeView,
		previous: previousView,
		direction: viewDirection,
		animating: isViewAnimating,
		isInstant: isViewInstant,
		goTo: goToView
	} = useSlidingPanels<DeveloperView>({
		initial: initialView,
		order: DEVELOPER_VIEW_ORDER,
		duration: VIEW_TRANSITION_DURATION
	});

	const navigationStackRef = React.useRef<DeveloperView[]>([]);
	const [pendingTokenCreation, setPendingTokenCreation] = React.useState<PendingTokenCreation | null>(null);
	const [tokenCreationError, setTokenCreationError] = React.useState<string | null>(null);
	const [selectedToken, setselectedToken] = React.useState<TokenInfo | null>(propselectedToken || null);

	// Sync prop with internal state
	React.useEffect(() => {
		if (propselectedToken) {
			setselectedToken(propselectedToken);
		}
	}, [propselectedToken]);
	const [tokenState, setTokenState] = React.useState<{
		accessMode: 'public' | 'private';
		blockedAccounts: Array<{ account: string, permissions: string[] }>;
		accountsWithAccess: Array<{ account: string, permissions: string[] }>;
		supply?: TokenSupplyState;
	} | null>(null);
	const [tokenDetailDraft, setTokenDetailDraft] = React.useState<{ name: string; ticker: string }>({ name: '', ticker: '' });
	const [isSavingTokenDetails, setIsSavingTokenDetails] = React.useState(false);
	const [tokenAddressCopied, setTokenAddressCopied] = React.useState(false);

	// Storage state (for storage-detail view)
	const [selectedStorageAddress, setSelectedStorageAddress] = React.useState<string | null>(null);

	// Wallet access state
	const [walletAccessMode, setWalletAccessMode] = React.useState<'private' | 'public'>('public');


	// Supply state
	const [supplyState, setSupplyState] = React.useState<TokenSupplyState | null>(null);
	const supplyStateRef = React.useRef<TokenSupplyState | null>(null);
	const [isRefreshingSupply, setIsRefreshingSupply] = React.useState(false);

	// Operation fee calculation for token details
	const selectedTokenAddress = selectedToken?.address;

	const tokenAccount = React.useMemo(() => (
		selectedTokenAddress && isTokenPublicKeyString(selectedTokenAddress)
			? toTokenAddress(selectedTokenAddress)
			: undefined
	), [selectedTokenAddress]);
	const isWalletAccessFeeEnabled = !!client && !!tokenAccount && typeof walletAccessMode === 'string';

	const { feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
		client: client ?? undefined,
		operation: 'setInfo',
		token: tokenAccount,
		accessMode: walletAccessMode,
		enabled: isWalletAccessFeeEnabled
	});


	React.useEffect(() => {
		if (supplyState) {
			supplyStateRef.current = supplyState;
		}
	}, [supplyState]);

	// Fetch the latest token state from the blockchain
	const fetchTokenState = React.useCallback(async (token: TokenInfo) => {
		if (!client) {
			secureLogger.warn('No client available to fetch token state');
			return;
		}

		try {
			setAdminCountLoading(true);
			setApprovedAccountsCountLoading(true);
			secureLogger.debug('Fetching token state from blockchain');
			if (!isTokenPublicKeyString(token.address)) {
				throw new Error('Invalid token address');
			}
			const tokenAccount = toTokenAddress(token.address);

			// Get the token's current state with retry protection for transient errors
			const tokenInfo = await retryNetworkOperation(() => client.state({ account: tokenAccount }));

			const decimalPlaces = token.decimalPlaces ?? 0;
			const fieldType = token.fieldType ?? 'decimalPlaces';
			const totalSupply = readAccountSupply(tokenInfo.info) ?? token.supply ?? 0n;
			const balances = tokenInfo.balances ?? [];

			// Find the token's own balance (unallocated tokens)
			const tokenBalance = balances.find(
				(balanceEntry) => balanceEntry.token.publicKeyString.get() === tokenAccount.publicKeyString.get()
			)?.balance ?? 0n;

			// Unallocated tokens are held by the token itself
			const unallocated = tokenBalance;

			// Distributed tokens = total supply - unallocated tokens
			const distributed = totalSupply > unallocated ? totalSupply - unallocated : 0n;
			const overviewSupply: TokenSupplyState = {
				total: totalSupply,
				distributed,
				unallocated,
				decimalPlaces,
				fieldType,
				history: []
			};

			// Determine access mode based on default permissions
			const hasDefaultAccess = (readAccountDefaultPermissionFlags(tokenInfo.info) ?? []).includes('ACCESS');
			const accessMode = hasDefaultAccess ? 'public' : 'private';

			const [blockedAccountsResult, accountsWithAccessResult, adminCountResult] = await Promise.allSettled([
				getBlockedAccountsFromSDK(client, tokenAccount),
				getAccountsWithAccess(client, tokenAccount),
				// Load admin count from ACL system
				(async () => {
					const aclEntries = await client.listACLsByEntity({ account: tokenAccount });
					const adminAcls = aclEntries.filter(acl => {
						const flags = acl.permissions?.base?.flags || [];
						return flags.some(flag =>
							flag === 'OWNER' ||
							flag === 'ADMIN' ||
							flag === 'TOKEN_ADMIN_SUPPLY' ||
							flag === 'TOKEN_ADMIN_MODIFY_BALANCE' ||
							flag === 'UPDATE_INFO' ||
							flag === 'PERMISSION_DELEGATE_ADD' ||
							flag === 'PERMISSION_DELEGATE_REMOVE'
						);
					});
					return adminAcls.length;
				})()
			]);

			const blockedAccounts = blockedAccountsResult.status === 'fulfilled' ? blockedAccountsResult.value : [];
			if (blockedAccountsResult.status === 'rejected') {
				const reason = NetworkErrorHandler.getUserFriendlyMessage(blockedAccountsResult.reason);
				secureLogger.warn('Unable to load blocked accounts for token', { reason });
			}

			const accountsWithAccess = accountsWithAccessResult.status === 'fulfilled' ? accountsWithAccessResult.value : [];
			if (accountsWithAccessResult.status === 'rejected') {
				const reason = NetworkErrorHandler.getUserFriendlyMessage(accountsWithAccessResult.reason);
				secureLogger.warn('Unable to load accounts with access for token', { reason });
			}

			const adminCount = adminCountResult.status === 'fulfilled' ? adminCountResult.value : 0;
			if (adminCountResult.status === 'rejected') {
				const reason = NetworkErrorHandler.getUserFriendlyMessage(adminCountResult.reason);
				secureLogger.warn('Unable to load admin count for token', { reason });
			}

			secureLogger.debug('Token state fetched', {
				accessMode,
				blockedAccountsCount: blockedAccounts.length,
				accountsWithAccessCount: accountsWithAccess.length,
				adminCount
			});

			setTokenState({
				accessMode,
				blockedAccounts,
				accountsWithAccess,
				supply: overviewSupply
			});
			setSupplyState(overviewSupply);
			setAdminCount(adminCount);
			setAdminCountLoading(false);
			setAdminCountReady(true);
			setApprovedAccountsCount(accountsWithAccess.length);
			setApprovedAccountsCountLoading(false);
		} catch (error) {
			const reason = NetworkErrorHandler.getUserFriendlyMessage(error);
			secureLogger.error('Failed to fetch token state', { reason });
			// Fallback to local state if blockchain fetch fails
			const fallbackTotal = token.supply ?? 0n;
			const fallbackDistributed = token.distributed ?? 0n;
			const fallbackDecimals = token.decimalPlaces ?? 0;
			const fallbackFieldType = token.fieldType ?? 'decimalPlaces';
			const fallbackSupply: TokenSupplyState = {
				total: fallbackTotal,
				distributed: fallbackDistributed,
				unallocated: fallbackTotal - fallbackDistributed,
				decimalPlaces: fallbackDecimals,
				fieldType: fallbackFieldType,
				history: []
			};
			setTokenState({
				accessMode: token.accessMode || 'public',
				blockedAccounts: [],
				accountsWithAccess: [],
				supply: fallbackSupply
			});
			setSupplyState(fallbackSupply);
			setAdminCount(0); // Fallback to 0 if we can't fetch
			setAdminCountLoading(false);
			setAdminCountReady(true);
			setApprovedAccountsCount(0); // Fallback to 0 if we can't fetch
			setApprovedAccountsCountLoading(false);
		}
	}, [client]);

	// Fetch token state when selectedToken changes
	React.useEffect(() => {
		if (selectedToken && client) {
			fetchTokenState(selectedToken);
		} else {
			setSupplyState(null);
		}
	}, [selectedToken, client, fetchTokenState]);

	// Update wallet access mode when token state changes
	React.useEffect(() => {
		if (!tokenState) {
			return;
		}

		setWalletAccessMode(tokenState.accessMode);

		const supply = tokenState.supply;
		if (!supply) {
			return;
		}

		setSupplyState((previous) => {
			if (!previous) {
				return supply;
			}

			const hasChanged =
				previous.total !== supply.total ||
				previous.distributed !== supply.distributed ||
				previous.unallocated !== supply.unallocated ||
				previous.decimalPlaces !== supply.decimalPlaces ||
				previous.fieldType !== supply.fieldType;

			return hasChanged ? supply : previous;
		});
	}, [tokenState]);

	const [isSavingWalletAccess, setIsSavingWalletAccess] = React.useState(false);
	const [adminsReloadKey, setAdminsReloadKey] = React.useState(0);
	const [adminCount, setAdminCount] = React.useState(0);
	const [adminCountLoading, setAdminCountLoading] = React.useState(false);
	const [adminCountReady, setAdminCountReady] = React.useState(false);
	const [approvedAccountsCount, setApprovedAccountsCount] = React.useState(0);
	const [approvedAccountsCountLoading, setApprovedAccountsCountLoading] = React.useState(false);
	const [approvedAccountsReloadKey, setApprovedAccountsReloadKey] = React.useState(0);

	// Manage tokens state
	const [createdTokens, setCreatedTokens] = React.useState<TokenInfo[]>([]);
	const [, setTokensLoading] = React.useState(false);
	const [, setTokensRefreshing] = React.useState(false);
	const [, setTokensError] = React.useState<string | null>(null);
	const tokensRequestIdRef = React.useRef(0);
	const tokensFetchInFlightRef = React.useRef(false);
	const hasLoadedTokensRef = React.useRef(false);
	const deferredCreatedTokens = React.useDeferredValue(createdTokens);

	const _tokensResetKey = React.useMemo(() => {
		if (!deferredCreatedTokens.length) {
			return 'empty';
		}

		const firstToken = deferredCreatedTokens[0];
		return `${firstToken.address}:${firstToken.metadata ?? ''}`;
	}, [deferredCreatedTokens]);



	// Additional cleanup when Developer component is not active
	React.useEffect(() => {
		if (activeView !== 'main') {
			// Reset all internal state when not on main view
			setCreatedTokens([]);
			setTokensLoading(false);
			setTokensRefreshing(false);
			setTokensError(null);
			hasLoadedTokensRef.current = false;
			tokensFetchInFlightRef.current = false;
		}
	}, [activeView]);


	const adminAddress = React.useMemo(
		() => account?.publicKeyString?.toString?.() ?? '',
		[account]
	);

	// Navigation helpers built on top of the sliding panel transitions

	type NavigationOptions = {
		direction?: SlideDirection;
		skipHistory?: boolean;
		resetHistory?: boolean;
		duration?: number;
	};

	const navigateTo = React.useCallback(
		(view: DeveloperView, options?: NavigationOptions) => {
			if (view === activeView) {
				return;
			}

			if (view === 'token-detail-edit' && selectedToken) {
				setTokenDetailDraft({
					name: selectedToken.name ?? '',
					ticker: selectedToken.ticker ?? ''
				});
			}

			if (options?.resetHistory) {
				navigationStackRef.current = [];
			}

			goToView(view, {
				direction: options?.direction,
				duration: options?.duration,
				onTransitionStart: ({ current }) => {
					if (!options?.skipHistory) {
						navigationStackRef.current = [...navigationStackRef.current, current];
					}
				}
			});
		},
		[activeView, goToView, selectedToken]
	);

	const navigateBack = React.useCallback(
		(options?: { fallbackView?: DeveloperView }) => {
			const nextStack = [...navigationStackRef.current];
			let destination = nextStack.pop();

			if (!destination) {
				destination = options?.fallbackView ?? 'main';
			}

			navigationStackRef.current = nextStack;

			if (destination === activeView) {
				return;
			}

			goToView(destination, { direction: 'backward' });
		},
		[activeView, goToView]
	);

	const handleBackButtonClick = React.useCallback(() => {
		if (activeView === 'main') {
			onBack();
			return;
		}

		// If we started directly in token-detail view (from Manage Tokens), go back to Dashboard
		if (activeView === 'token-detail' && initialView === 'token-detail') {
			onBack();
			return;
		}

		// Special case: Token Supply -> Token Detail
		if (activeView === 'token-supply') {
			navigateTo('token-detail', {
				skipHistory: true,
				direction: 'backward',
				duration: 0
			});
			return;
		}

		// Special case: Token operation pages -> Token Supply
		if (activeView === 'burn-tokens' || activeView === 'mint-tokens' || activeView === 'distribute-tokens') {
			navigateTo('token-supply', {
				skipHistory: true,
				duration: 0
			});
			return;
		}

		// Special case: Token-related sub-views -> Token Detail
		const tokenDetailSubViews: DeveloperView[] = ['wallet-access', 'blocked-accounts', 'approved-accounts', 'admins'];
		if (tokenDetailSubViews.includes(activeView)) {
			navigateTo('token-detail', {
				skipHistory: true,
				direction: 'backward',
				duration: 0
			});
			return;
		}

		// Special case: Storage-related sub-views -> Storage Detail
		if (activeView === 'storage-admins') {
			navigateTo('storage-detail', {
				skipHistory: true,
				direction: 'backward',
				duration: 0
			});
			return;
		}

		navigateBack();
	}, [activeView, initialView, navigateBack, onBack, navigateTo]);

	// Load created tokens
	type LoadTokensOptions = {
		showSkeleton?: boolean;
		force?: boolean;
	};

	const loadCreatedTokens = React.useCallback(async (options?: LoadTokensOptions) => {
		if (!adminAddress || !client) {
			if (!client) {
				secureLogger.warn('Developer view attempted to load tokens without an active client');
			}
			return;
		}

		if (tokensFetchInFlightRef.current && !options?.force) {
			return;
		}

		const requestId = tokensRequestIdRef.current + 1;
		tokensRequestIdRef.current = requestId;
		tokensFetchInFlightRef.current = true;

		const shouldShowSkeleton = options?.showSkeleton ?? !hasLoadedTokensRef.current;

		setTokensError(null);

		if (shouldShowSkeleton) {
			setTokensRefreshing(false);
			setTokensLoading(true);
		} else {
			setTokensRefreshing(true);
		}

		try {
			const tokens = await listCreatedTokensHelper(client, adminAddress);

			if (!mountedRef.current || tokensRequestIdRef.current !== requestId) {
				return;
			}

			setCreatedTokens(tokens);
			if (!hasLoadedTokensRef.current) {
				hasLoadedTokensRef.current = true;
			}
		} catch (error) {
			const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
			const errorName = error instanceof Error ? error.name : 'UnknownError';

			secureLogger.error('Failed to load created tokens:', {
				name: errorName,
				message: errorMessage
			});

			if (mountedRef.current && tokensRequestIdRef.current === requestId) {
				// Provide more specific error messages to users
				let userFriendlyError = 'Failed to load created tokens';

				if (errorMessage.includes('network') || errorMessage.includes('connection')) {
					userFriendlyError = 'Network error - please check your connection';
				} else if (errorMessage.includes('unauthorized') || errorMessage.includes('authentication')) {
					userFriendlyError = 'Authentication error - please unlock your wallet';
				} else if (errorMessage.includes('timeout')) {
					userFriendlyError = 'Request timed out - please try again';
				}

				setTokensError(userFriendlyError);
			}
		} finally {
			if (tokensRequestIdRef.current === requestId) {
				tokensFetchInFlightRef.current = false;

				if (mountedRef.current) {
					if (shouldShowSkeleton) {
						setTokensLoading(false);
					} else {
						setTokensRefreshing(false);
					}
				}
			}
		}
	}, [adminAddress, client, mountedRef]);

	// Use shared KIS parsing utility (same as Dashboard)
	const _getTokenIconSrc = React.useCallback((token: TokenInfo): string | null => {
		try {
			// Try to get KIS icon from metadata
			let tokenIcon = token.metadata ? getTokenIconFromMetadata(token.metadata) : null;

			// If no KIS icon found, create fallback icon (same as Dashboard)
			if (!tokenIcon) {
				const fallbackIcon = createFallbackTokenIcon(token.ticker || 'T');
				return getTokenIconDataUrl(fallbackIcon);
			}

			// Return KIS icon if found
			return getTokenIconDataUrl(tokenIcon);
		} catch (err) {
			secureLogger.warn('Failed to parse token metadata for icon:', err);
			// Fallback to letter icon on error
			const fallbackIcon = createFallbackTokenIcon(token.ticker || 'T');
			return getTokenIconDataUrl(fallbackIcon);
		}
	}, []);

	// Use shared token amount formatting (same as Dashboard)
	const _formatTokenSupply = React.useCallback((token: TokenInfo): string => {
		try {
			// Use the same formatting as Dashboard
			return formatTokenAmount(token.supply || BigInt(0), {
				decimalPlaces: token.decimalPlaces || 8,
				fieldType: token.fieldType || 'decimalPlaces',
				ticker: token.ticker || ''
			});
		} catch (err) {
			secureLogger.warn('Failed to format token supply:', err);
			return token.supply.toString();
		}
	}, []);

	const _manageTokenSkeletons = React.useMemo(
		() =>
			Array.from({ length: 6 }, (_, index) => (
				<SkeletonCard key={`manage-token-skeleton-${index}`} className="token-card token-card--skeleton" />
			)),
		[]
	);


	React.useEffect(() => {
		hasLoadedTokensRef.current = false;
		tokensRequestIdRef.current += 1;
		tokensFetchInFlightRef.current = false;
		setCreatedTokens([]);
		setTokensError(null);
		setTokensLoading(false);
		setTokensRefreshing(false);
	}, [adminAddress, network]);

	React.useEffect(() => {
		if (typeof window === 'undefined' || typeof document === 'undefined') {
			return;
		}


		const handleVisibilityChange = () => {
			if (document.visibilityState === 'visible') {
				// Refresh tokens when component becomes visible
				void loadCreatedTokens({ showSkeleton: false });
			}
		};

		window.addEventListener('focus', handleVisibilityChange);
		document.addEventListener('visibilitychange', handleVisibilityChange);

		return () => {
			window.removeEventListener('focus', handleVisibilityChange);
			document.removeEventListener('visibilitychange', handleVisibilityChange);
		};
	}, [activeView, loadCreatedTokens]);

	// Animation cleanup is now handled by Dashboard

	const [tokenName, setTokenName] = React.useState('');
	const [tokenResult, setTokenResult] = React.useState<string | null>(null);
	const [tokenLoading, setTokenLoading] = React.useState(false);
	const [password, setPassword] = React.useState('');
	const [passwordError, setPasswordError] = React.useState<string | null>(null);
	const [processingVideoError, setProcessingVideoError] = React.useState(false);

	// New comprehensive token creation state
	const [tokenTicker, setTokenTicker] = React.useState('');
	const [tokenSupply, setTokenSupply] = React.useState('');
	const [tokenDecimals, setTokenDecimals] = React.useState('8');
	const [tokenAccess, setTokenAccess] = React.useState<'private' | 'public'>('public');
	const [uploadedImage, setUploadedImage] = React.useState<string | null>(null);
	const [uploadedIconPayload, setUploadedIconPayload] = React.useState<TokenIconPayload | null>(null);
	const [tokenImageError, setTokenImageError] = React.useState<string | null>(null);
	const fileInputRef = React.useRef<HTMLInputElement>(null);
	const [errors, setErrors] = React.useState<{
		name?: string;
		ticker?: string;
		supply?: string;
		decimalPlaces?: string;
	}>({});

	// Build a metadata base payload using the latest form values (without icon/supply)
	const buildTokenMetadataBase = React.useCallback((): TokenMetadataV2 => {
		const decimalsNumber = Number.parseInt(tokenDecimals, 10);
		const safeDecimals = Number.isNaN(decimalsNumber) || decimalsNumber < 0 ? 0 : decimalsNumber;

		const metadata: TokenMetadataV2 = {
			v: '2',
			ticker: tokenTicker || 'TOKEN',
			decimalPlaces: safeDecimals,
			accessMode: tokenAccess
		};

		const trimmedName = tokenName.trim();
		if (trimmedName) {
			metadata.name = trimmedName;
		}

		return metadata;
	}, [tokenAccess, tokenDecimals, tokenName, tokenTicker]);

	const calculateIconBudgetForDraft = React.useCallback((): number => {
		const metadataBase = buildTokenMetadataBase();
		return Math.max(64, calculateIconBudget(metadataBase));
	}, [buildTokenMetadataBase]);

	const doesIconFitMetadata = React.useCallback(
		(metadataBase: TokenMetadataV2, icon?: TokenIconPayload) => {
			const candidate = icon
				? buildMetadataWithIcon(
					metadataBase,
					icon.format === 'svg'
						? { format: 'svg', data: icon.data }
						: { format: 'raster', data: icon.data, iconType: icon.mimeType }
				)
				: buildMetadataWithIcon(metadataBase, undefined);

			return ({
				fits: candidate.fits,
				size: candidate.size,
				metadata: candidate.metadata
			});
		},
		[]
	);


	const pendingTokenMetadata = React.useMemo<TokenCreationMetadata | null>(() => {
		if (!pendingTokenCreation?.tokenInfo?.metadata) {
			return null;
		}

		const parsed = Schema.validateEither(TokenCreationMetadataSchema)(
			JSON.parse(pendingTokenCreation.tokenInfo.metadata)
		);

		if (Either.isLeft(parsed)) {
			return null;
		}

		return parsed.right;
	}, [pendingTokenCreation]);

	const handleCreateToken = React.useCallback(
		async (event: React.FormEvent) => {
			event.preventDefault();

			// Check if we have a valid admin address from either source
			const currentAdminAddress = adminAddress || client?.account?.publicKeyString?.toString?.() || '';
			if (!currentAdminAddress) {
				setErrors({ name: "Wallet is locked. Please unlock your wallet to create tokens." });
				return;
			}

			setTokenLoading(true);
			setTokenResult(null);

			try {
				// Validate required fields
				if (!tokenName.trim()) {
					setErrors({ name: "Token name is required." });
					return;
				}


				if (!tokenTicker.trim()) {
					setErrors({ ticker: "Token ticker is required." });
					return;
				}


				if (!tokenSupply.trim()) {
					setErrors({ supply: "Token supply is required." });
					return;
				}

				const supplyNumber = parseFloat(tokenSupply);
				if (isNaN(supplyNumber) || supplyNumber <= 0) {
					setErrors({ supply: "Token supply must be a positive number." });
					return;
				}

				if (!tokenDecimals.trim()) {
					setErrors({ decimalPlaces: "Token decimal places is required." });
					return;
				}

				const decimalsNumber = parseInt(tokenDecimals);

				if (isNaN(decimalsNumber) || decimalsNumber < 0 || decimalsNumber > 18) {
					setErrors({ decimalPlaces: "Token decimal places must be between 0 and 18." });
					return;
				}

				// Clear any previous errors
				setErrors({});

				// Convert the user-entered supply to base units by applying the decimals
				// If user enters "9" with 8 decimal places, they should get 9.00000000 tokens
				// This means we need to mint 900000000 raw units (9 * 10^8)
				const actualSupply = BigInt(tokenSupply) * (BigInt(10) ** BigInt(decimalsNumber));

				// Create metadata object with ticker and basic fields (V2 schema)
				const metadataBase = buildTokenMetadataBase();
				const metadata: TokenMetadataV2 = {
					...metadataBase,
					decimalPlaces: decimalsNumber
				};

				// V2: Attach icon metadata when available (SVG preferred, raster fallback)
				if (uploadedIconPayload) {
					if (uploadedIconPayload.format === 'svg') {
						metadata.iconSvg = uploadedIconPayload.data;
					} else {
						metadata.icon = uploadedIconPayload.data;
						metadata.iconType = uploadedIconPayload.mimeType ?? 'image/webp';
					}
				}

				// Guardrail: ensure metadata fits within the on-chain limit before proceeding
				const metadataSize = calculateMetadataSize(metadata);
				if (metadataSize > METADATA_CHAR_LIMIT) {
					setErrors({ name: 'Token metadata exceeds the 5,464-character limit. Please use a smaller icon.' });
					setTokenLoading(false);
					return;
				}

				// Set default permissions based on access mode
				// For Token Accounts, only ACCESS is allowed as default permission per Keeta documentation
				// The creator automatically gets OWNER permission which includes all admin operations
				const defaultPermissions = ['ACCESS'];

				// Check for duplicates (existing deployed tokens)
				try {
					if (!client) {
						throw new Error('Wallet session is locked. Please unlock to continue.');
					}

					const existingTokens = await listCreatedTokensHelper(client, adminAddress);
					const hasDuplicate = existingTokens.some((t) => {
						const existingTicker = (t.ticker || '').toString().toUpperCase();
						const existingName = getTokenDisplayName(t.metadata || '') || '';
						return (
							(tokenTicker && existingTicker === tokenTicker.toUpperCase()) ||
							(tokenName && existingName === tokenName)
						);
					});

					if (hasDuplicate) {
						setErrors({ name: 'A token with the same name or ticker already exists.' });
						return;
					}
				} catch (err) {
					// If duplicate check fails, log but continue with creation flow
					secureLogger.warn('Failed to check for duplicate tokens:', err);
				}

				// Store token creation data for review flow
				const tokenCreationData: PendingTokenCreation = {
					id: `token-creation-${Date.now()}`,
					tokenInfo: {
						name: tokenName,
						description: '',
						metadata: JSON.stringify(metadata),
						defaultPermission: defaultPermissions,
						supply: actualSupply.toString()
					},
					adminAddress,
					createdAt: Date.now()
				};


				// Store the token creation data
				await chrome.storage.local.set({
					[`pendingTokenCreation_${tokenCreationData.id}`]: tokenCreationData
				});

				if (mountedRef.current) {
					setPendingTokenCreation(tokenCreationData);
					setTokenResult('pending-review');
					navigateTo('review-token-creation');
				}
			} catch (error) {
				secureLogger.error('Token creation failed:', error);
			} finally {
				if (mountedRef.current) {
					setTokenLoading(false);
				}
			}
		},
		[
			adminAddress,
			tokenName,
			tokenTicker,
			tokenSupply,
			tokenDecimals,
			tokenAccess,
			uploadedIconPayload,
			client,
			mountedRef,
			navigateTo,
			buildTokenMetadataBase
		]
	);

	// Helper functions for comprehensive token creation
	const clearFieldError = (field: keyof typeof errors) => {
		if (errors[field]) {
			setErrors(prev => ({ ...prev, [field]: undefined }));
		}
	};

	// Handle image file upload
	const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		if (!file) return;

		setTokenImageError(null);

		// Validate file type
		if (!file.type.startsWith('image/')) {
			secureLogger.warn('Please select an image file (PNG, JPG, GIF, etc.)');
			setTokenImageError('Please select an image file (PNG, JPG, GIF, etc.)');
			return;
		}

		// Validate file size (5MB limit)
		if (file.size > 5 * 1024 * 1024) {
			setTokenImageError('Image size must be less than 5MB.');
			return;
		}

		try {
			const dataUrl = await new Promise<string>((resolve, reject) => {
				const reader = new FileReader();
				reader.onload = (e) => {
					const result = e.target?.result;
					if (!result || typeof result !== 'string') {
						reject(new Error('Invalid file data'));
						return;
					}
					resolve(result);
				};
				reader.onerror = () => reject(new Error('Failed to read image file'));
				reader.readAsDataURL(file);
			});

			const metadataBase = buildTokenMetadataBase();
			const iconBudget = calculateIconBudgetForDraft();

			const conversionAttempts = [
				{ maxDimension: 128, webpQuality: 0.75 },
				{ maxDimension: 96, webpQuality: 0.65 },
				{ maxDimension: 72, webpQuality: 0.55 },
				{ maxDimension: 48, webpQuality: 0.45 }
			];

			let chosenIcon: TokenIconPayload | null = null;
			let chosenResult: Awaited<ReturnType<typeof convertImageSmart>> | null = null;

			for (const options of conversionAttempts) {
				try {
					const result = await convertImageSmart(dataUrl, { ...options, maxSize: iconBudget });
					const payload: TokenIconPayload = result.format === 'svg'
						? { format: 'svg', data: result.data }
						: { format: 'raster', data: result.data, mimeType: 'image/webp' };

					const { fits } = doesIconFitMetadata(metadataBase, payload);
					if (fits) {
						chosenResult = result;
						chosenIcon = payload;
						break;
					}
				} catch (conversionError) {
					secureLogger.warn('Icon conversion attempt failed', conversionError);
				}
			}

			if (!chosenIcon || !chosenResult) {
				setTokenImageError('Image is too large to fit in token metadata. Using generated fallback.');
				setUploadedImage(null);
				setUploadedIconPayload(null);
				return;
			}

			setUploadedImage(getIconUrlFromResult(chosenResult));
			setUploadedIconPayload(chosenIcon);
			setTokenImageError(null);
		} catch (error) {
			secureLogger.error('Failed to process uploaded image:', error);
			setUploadedImage(null);
			setUploadedIconPayload(null);
			setTokenImageError('Failed to process uploaded image');
		}
	};

	// Remove uploaded image
	const removeImage = () => {
		setUploadedImage(null);
		setUploadedIconPayload(null);
		if (fileInputRef.current) {
			fileInputRef.current.value = '';
		}
	};

	// Handle image button click (upload or delete)
	const handleImageButtonClick = () => {
		if (uploadedImage) {
			removeImage();
		} else {
			fileInputRef.current?.click();
		}
	};

	// Render main view with 4 buttons
	const renderMainView = () => (
		<div className="contacts-content developer-content">
			<div className="contacts-header developer-header">
				<h1>Developer tools</h1>
				<p>Deploy experimental tokens or storage accounts directly from your wallet.</p>
				{!adminAddress && (
					<div className="developer-warning" role="alert">
						<AlertTriangle size={16} />
						<span>Unlock your wallet to use developer features.</span>
					</div>
				)}
			</div>
			<div className="developer-actions-grid">
				{/* Keeta Native Tokens Section */}
				<div className="developer-tokens-section">
					<h3 className="developer-section-label">Keeta Native Tokens</h3>
					<div className="developer-tokens-actions">

					</div>
				</div>

				{/* Keeta Storage Accounts Section */}
				<div className="developer-storage-section">
					<h3 className="developer-section-label">Keeta Storage Accounts</h3>
					<div className="developer-storage-actions">
						{/* Create Storage */}
						<div className="developer-action-section">
							<Button
								type="button"
								onClick={() => navigateTo('create-storage')}
								variant="surface"

							>
								<HardDrive size={16} />
								<span>Create storage</span>
							</Button>
						</div>
					</div>
				</div>
			</div>
		</div>
	);

	// Render create token view
	const _renderCreateTokenView = () => {
		const formId = 'createTokenForm';

		return (
			<div className="contacts-content developer-content developer-content--create-token token-form-page">
				<div className="unified-page-header token-form-header">
					<h1>Create Token</h1>
				</div>

				<form
					id={formId}
					className="page-form developer-form token-form"
					onSubmit={handleCreateToken}
					ref={formRef}
				>
					<div className="token-form-fields">
						{/* Token Icon Section */}
						<div className="token-icon-section">
							<div className="token-icon-content">
								<div className="upload-icon-section">
									<div className="upload-preview-row">
										<div className="icon-preview">
											<div className="icon-circle">
												{uploadedImage ? (
													<img
														src={uploadedImage}
														alt="Token icon preview"
														className="uploaded-image"
													/>
												) : (
													<Upload size={20} className="upload-placeholder" />
												)}
											</div>
										</div>

										<div className="upload-controls">
											<div className="upload-info">
												<span>Upload square image (500x500 recommended)</span>
											</div>

											<div>
												<input
													ref={fileInputRef}
													type="file"
													accept="image/*"
													onChange={handleImageUpload}
													disabled={tokenLoading}
													className="hidden-file-input"
													aria-label="Token icon image upload"
												/>
												<ActionButton
													label={uploadedImage ? "Delete Image" : "Choose Image"}
													icon={uploadedImage ? <Trash2 size={14} /> : <Upload size={14} />}
													variant="primary"
													fullWidth
													onClick={handleImageButtonClick}
													disabled={tokenLoading}
												/>
											</div>
										</div>
									</div>
								</div>
							</div>

							{tokenImageError ? (
								<p className="field-error" role="alert">{tokenImageError}</p>
							) : null}

							{/* Icon optimization is handled automatically to fit the metadata size limit */}
						</div>

						{/* Token Name */}
						<div className="token-field-section">
							<div className={`token-input-wrapper ${errors.name ? 'input-error' : ''}`}>
								<span className="token-field-label">Token Name:</span>
								<Input
									value={tokenName}
									onChange={(e) => {
										setTokenName(e.target.value);
										clearFieldError('name');
									}}
									disabled={tokenLoading}
									placeholder="Enter token name"
									className={`token-input ${errors.name ? 'input-error-text' : ''}`}
								/>
							</div>
							{errors.name && (
								<p className="field-error">{errors.name}</p>
							)}
						</div>

						{/* Token Ticker */}
						<div className="token-field-section">
							<div className={`token-input-wrapper ${errors.ticker ? 'input-error' : ''}`}>
								<span className="token-field-label">Token Ticker:</span>
								<Input
									value={tokenTicker}
									onChange={(e) => {
										const upperValue = e.target.value.toUpperCase();
										// Restrict input to uppercase alphanumeric characters for compatibility
										const filteredValue = upperValue.replace(/[^A-Z0-9]/g, '');
										setTokenTicker(filteredValue);
										clearFieldError('ticker');
									}}
									onBlur={() => {
										// Re-run sanitization on blur to catch pasted characters
										const filteredValue = tokenTicker.replace(/[^A-Z0-9]/g, '');
										if (filteredValue !== tokenTicker) {
											setTokenTicker(filteredValue);
										}
									}}
									maxLength={4}
									disabled={tokenLoading}
									placeholder="DEMO"
									className={`token-input ${errors.ticker ? 'input-error-text' : ''}`}
								/>
							</div>
							{errors.ticker && (
								<p className="field-error">{errors.ticker}</p>
							)}
						</div>

						{/* Supply */}
						<div className="token-field-section">
							<div className={`token-input-wrapper ${errors.supply ? 'input-error' : ''}`}>
								<span className="token-field-label">Supply:</span>
								<Input
									type="text"
									value={tokenSupply.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
									onChange={(e) => {
										const rawValue = e.target.value.replace(/,/g, '').replace(/[^0-9.]/g, '');
										setTokenSupply(rawValue);
										clearFieldError('supply');
									}}
									disabled={tokenLoading}
									placeholder="Total amount of tokens to be created"
									className={`token-input ${errors.supply ? 'input-error-text' : ''}`}
								/>
							</div>
							{errors.supply && (
								<p className="field-error">{errors.supply}</p>
							)}
						</div>

						{/* Decimals */}
						<div className="token-field-section">
							<div className={`token-input-wrapper ${errors.decimalPlaces ? 'input-error' : ''}`}>
								<span className="token-field-label">Decimal Places:</span>
								<input
									type="number"
									value={tokenDecimals}
									onChange={(e) => {
										setTokenDecimals(e.target.value);
										clearFieldError('decimalPlaces');
									}}
									disabled={tokenLoading}
									placeholder="Number of decimal places (e.g., 8 for 0.00000001)"
									className={`token-input ${errors.decimalPlaces ? 'input-error-text' : ''}`}
								/>
							</div>
							{errors.decimalPlaces && (
								<p className="field-error">{errors.decimalPlaces}</p>
							)}
						</div>

						{/* Access Mode */}
						<div className="access-mode-section">
							<label className="access-mode-label">Access Mode</label>
							<div className="access-mode-toggle">
								<div className={`toggle-background ${tokenAccess === 'private' ? 'toggle-left' : 'toggle-right'}`} />
								<Button
									type="button"
									onClick={() => setTokenAccess('private')}
									disabled={tokenLoading}
									className={`toggle-button ${tokenAccess === 'private' ? 'toggle-active' : 'toggle-inactive'}`}
									variant="surface"

								>
									Private
								</Button>
								<Button
									type="button"
									onClick={() => setTokenAccess('public')}
									disabled={tokenLoading}
									className={`toggle-button ${tokenAccess === 'public' ? 'toggle-active' : 'toggle-inactive'}`}
									variant="surface"

								>
									Public
								</Button>
							</div>
						</div>
					</div>
				</form>

				<div className="pinned-actions token-form-actions">
					<ActionButton
						type="submit"
						form={formId}
						label={tokenLoading ? 'Creating...' : 'Create token'}
						icon={tokenLoading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
						variant="primary"
						fullWidth
						disabled={tokenLoading || !adminAddress || !tokenName || !tokenTicker || !tokenSupply}
					/>
				</div>

				{showScrollHint && (
					<div className="scroll-hint-arrow">
						<ChevronDown size={20} />
					</div>
				)}
			</div>
		);
	};


	// Render token detail view
	const renderTokenDetailView = () => {
		if (!selectedToken) {
			return (
				<div className="developer-container">
					<div className="contacts-content developer-content">
						<div className="unified-page-header">
							<h1>Token Not Found</h1>
							<p>Selected token could not be found</p>
						</div>
					</div>
				</div>
			);
		}

		// Helper to shorten address for display
		const shortenAddress = (value: string): string =>
			value.length > 20 ? `${value.slice(0, 12)}...${value.slice(-6)}` : value;

		// Helper to render a compact detail card (horizontal layout with optional description)
		const DetailCard = ({
			icon,
			title,
			value,
			subValue,
			description,
			onClick,
			className
		}: {
			icon: React.ReactNode;
			title: string;
			value: React.ReactNode;
			subValue?: React.ReactNode;
			description?: string;
			onClick?: () => void;
			className?: string;
		}) => (
			<div
				className={`token-card ${onClick ? 'token-card--clickable' : ''} ${className || ''}`}
				onClick={onClick}
				role={onClick ? 'button' : undefined}
				tabIndex={onClick ? 0 : undefined}
				onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
				style={{
					minHeight: '44px',
					height: 'auto',
					padding: '10px 12px',
					gap: '10px',
					alignItems: 'center'
				}}
			>
				<div className="token-card-icon" style={{ width: '28px', height: '28px', flexShrink: 0 }}>
					{icon}
				</div>

				<div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', minWidth: 0, gap: '8px' }}>
					<div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
						<span
							className="text-text"
							style={{
								fontSize: '14px',
								fontWeight: '600',
								whiteSpace: 'nowrap'
							}}
						>
							{title}
						</span>

						{description && (
							<span
								className="text-muted"
								style={{
									fontSize: '12px',
									lineHeight: '1.4',
									whiteSpace: 'normal'
								}}
							>
								{description}
							</span>
						)}
					</div>

					<div
						className="text-muted"
						style={{
							display: 'flex',
							alignItems: 'center',
							gap: '4px',
							fontSize: '13px',
							fontWeight: '500',
							whiteSpace: 'nowrap',
							flexShrink: 0
						}}
					>
						{value}
						{subValue && (
							<span style={{ opacity: 0.7 }}>
								• {subValue}
							</span>
						)}
					</div>
				</div>

				{onClick && (
					<ArrowRight size={14} className="text-muted" style={{ flexShrink: 0 }} />
				)}
			</div>
		);


		// Get supply details
		const supplySnapshot = tokenState?.supply ?? supplyState;
		const totalFormatted = supplySnapshot
			? formatSupplyAmount(supplySnapshot.total, supplySnapshot.decimalPlaces, supplySnapshot.fieldType)
			: selectedToken.supply
				? formatTokenAmount(selectedToken.supply, { decimalPlaces: selectedToken.decimalPlaces ?? 0, fieldType: selectedToken.fieldType ?? 'decimalPlaces', ticker: selectedToken.ticker ?? '' })
				: '0';

		const supplyPercent = supplySnapshot && supplySnapshot.total > 0n
			? `${Number((supplySnapshot.distributed * 10000n) / supplySnapshot.total) / 100}% Distributed`
			: 'Loading distribution...';

		return (
			<div className="profile-identity-section">
				{/* Token Identity Header */}
				<div className="profile-avatar-view-container">
					<div className="profile-avatar-view" aria-hidden="true">
						<img
							src={_getTokenIconSrc(selectedToken) || ''}
							alt={selectedToken.name}
							className="profile-avatar-image"
						/>
					</div>

					<div className="send-review-grouped-card" style={{ marginTop: 24, textAlign: 'left', width: '100%' }}>
						{/* Token Name & Edit Row */}
						<div className="send-review-grouped-row">
							<div className="send-review-grouped-label">
								<Sparkles size={14} />
								<span>Name</span>
							</div>
							<div className="send-review-grouped-content" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
								<span className="send-review-grouped-value text-text" style={{ fontWeight: 600 }}>
									{getTokenDisplayName(selectedToken.metadata) || selectedToken.name || selectedToken.ticker || 'Unknown Token'}
								</span>
								<button
									type="button"
									className="profile-card-edit-button"
									onClick={() => navigateTo('token-detail-edit')}
									aria-label="Edit Metadata"
									style={{ position: 'static', padding: 4, margin: 0, height: 'auto' }}
								>
									<Settings size={14} />
								</button>
							</div>
						</div>

						{/* Address Row */}
						<div
							className="send-review-grouped-row profile-address-row-card"
							onClick={() => {
								if (navigator?.clipboard?.writeText && selectedToken) {
									void navigator.clipboard.writeText(selectedToken.address);
									setTokenAddressCopied(true);
									setTimeout(() => setTokenAddressCopied(false), 2000);
								}
							}}
							role="button"
							tabIndex={0}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									if (navigator?.clipboard?.writeText && selectedToken) {
										void navigator.clipboard.writeText(selectedToken.address);
										setTokenAddressCopied(true);
										setTimeout(() => setTokenAddressCopied(false), 2000);
									}
								}
							}}
						>
							<div className="send-review-grouped-label">
								<Code2 size={14} />
								<span>Address</span>
							</div>
							<div className="send-review-grouped-content">
								<span className="send-review-grouped-value font-mono" style={{ fontSize: 13 }}>
									{shortenAddress(selectedToken.address)}
								</span>
								{tokenAddressCopied ? <Check size={14} className="text-success" /> : <Copy size={14} className="text-muted" />}
							</div>
						</div>
					</div>
				</div>

				{/* Configuration Group */}
				<div className="send-payout-section" style={{ marginTop: 24, padding: 0 }}>
					<div className="send-payout-section-label">Configuration</div>
					<div className="send-payout-list-grouped">
						{/* Access Control */}
						<button
							type="button"
							className="send-payout-item"
							onClick={() => navigateTo('wallet-access')}
						>
							<div className="send-payout-item-icon" aria-hidden="true">
								{tokenState?.accessMode === 'private' ? <Lock size={18} /> : <Globe size={18} />}
							</div>
							<div className="send-payout-item-meta">
								<span className="send-payout-item-label">Access Control</span>
								<span className="send-payout-item-subtitle">
									{tokenState?.accessMode === 'private' ? 'Private access only' : 'Public access'}
								</span>
							</div>
							<div className="send-payout-item-arrow" aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
								<span className="text-muted" style={{ fontSize: 13 }}>
									{tokenState?.accessMode === 'private' ? 'Private' : 'Public'}
								</span>
								<ArrowRight size={16} />
							</div>
						</button>

						{/* Blocked / Approved Accounts */}
						{tokenState?.accessMode === 'private' ? (
							<button
								type="button"
								className="send-payout-item"
								onClick={() => navigateTo('approved-accounts')}
							>
								<div className="send-payout-item-icon" aria-hidden="true">
									<CheckCircle size={18} />
								</div>
								<div className="send-payout-item-meta">
									<span className="send-payout-item-label">Approved Accounts</span>
									<span className="send-payout-item-subtitle">{approvedAccountsCountLoading ? 'Loading...' : `${approvedAccountsCount} accounts`}</span>
								</div>
								<div className="send-payout-item-arrow" aria-hidden="true">
									<ArrowRight size={16} />
								</div>
							</button>
						) : (
							<button
								type="button"
								className="send-payout-item"
								onClick={() => navigateTo('blocked-accounts')}
							>
								<div className="send-payout-item-icon" aria-hidden="true">
									<UserX size={18} />
								</div>
								<div className="send-payout-item-meta">
									<span className="send-payout-item-label">Blocked Accounts</span>
									<span className="send-payout-item-subtitle">{tokenState?.blockedAccounts.length || 0} accounts</span>
								</div>
								<div className="send-payout-item-arrow" aria-hidden="true">
									<ArrowRight size={16} />
								</div>
							</button>
						)}

						{/* Admins */}
						<button
							type="button"
							className="send-payout-item"
							onClick={() => navigateTo('admins')}
						>
							<div className="send-payout-item-icon" aria-hidden="true">
								<ShieldCheck size={18} />
							</div>
							<div className="send-payout-item-meta">
								<span className="send-payout-item-label">Admins</span>
								<span className="send-payout-item-subtitle">Manage administrative roles</span>
							</div>
							<div className="send-payout-item-arrow" aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
								<span className="text-muted" style={{ fontSize: 13 }}>
									{adminCountReady ? `${adminCount}` : <Loader2 size={12} className="animate-spin" />}
								</span>
								<ArrowRight size={16} />
							</div>
						</button>
					</div>
				</div>

				{/* Economics Group */}
				<div className="send-payout-section" style={{ marginTop: 24, padding: 0 }}>
					<div className="send-payout-section-label">Economics</div>
					<div className="send-payout-list-grouped">
						<button
							type="button"
							className="send-payout-item"
							onClick={() => navigateTo('token-supply', {
								skipHistory: true,
								duration: VIEW_TRANSITION_DURATION
							})}
						>
							<div className="send-payout-item-icon" aria-hidden="true">
								<Coins size={18} />
							</div>
							<div className="send-payout-item-meta">
								<span className="send-payout-item-label">Total Supply</span>
								<span className="send-payout-item-subtitle" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
									Mint, burn, and distribute
								</span>
							</div>
							<div className="send-payout-item-arrow" aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
								<span className="text-text" style={{ fontSize: 13, fontWeight: 500 }}>
									{totalFormatted}
								</span>
								<span className="text-muted" style={{ fontSize: 11 }}>
									{supplyPercent}
								</span>
							</div>
						</button>
					</div>
				</div>
			</div>
		);
	};


	const refreshSupplyState = React.useCallback(
		async (options: { withHistory?: boolean } = {}) => {
			if (!client || !selectedToken) {
				return;
			}

			const { withHistory = false } = options;

			try {
				setIsRefreshingSupply(true);
				const tokenAccount = toTokenAddress(selectedToken.address);
				const decimalPlaces = selectedToken.decimalPlaces ?? 0;
				const fieldType = selectedToken.fieldType ?? 'decimalPlaces';

				if (!withHistory) {
					const state = await client.state({ account: tokenAccount });
					const totalSupply = readAccountSupply(state.info) ?? selectedToken.supply ?? 0n;
					const balances = state.balances ?? [];

					let distributedFromBalances = 0n;
					let tokenAccountBalance = 0n;
					for (const balanceEntry of balances) {
						const principal = balanceEntry.token.publicKeyString.get();
						const amount = balanceEntry.balance ?? 0n;
						if (principal === tokenAccount.publicKeyString.get()) {
							tokenAccountBalance = amount;
							continue;
						}
						distributedFromBalances += amount;
					}

					const unallocated = tokenAccountBalance !== 0n
						? tokenAccountBalance
						: (() => {
							const fallback = totalSupply - distributedFromBalances;
							return fallback > 0n ? fallback : 0n;
						})();
					const distributed = totalSupply > unallocated ? totalSupply - unallocated : 0n;
					const previousHistory = supplyStateRef.current?.history ?? [];

					const quickState: TokenSupplyState = {
						total: totalSupply,
						distributed,
						unallocated,
						decimalPlaces,
						fieldType,
						history: previousHistory
					};

					setSupplyState(quickState);
					setTokenState((prev) => (prev ? { ...prev, supply: quickState } : prev));
				} else {
					const state = await fetchTokenSupplyState(client, tokenAccount, decimalPlaces, fieldType);
					secureLogger.debug('Refreshed supply state after operation', {
						total: state.total.toString(),
						distributed: state.distributed.toString(),
						unallocated: state.unallocated.toString()
					});
					setSupplyState(state);
					setTokenState((prev) => (prev ? { ...prev, supply: state } : prev));
				}
			} catch (error) {
				secureLogger.error('Failed to refresh supply state', error);
				setSupplyState(null);
			} finally {
				setIsRefreshingSupply(false);
			}
		},
		[client, selectedToken]
	);

	const handleMintTokens = React.useCallback(() => {
		navigateTo('mint-tokens', {
			skipHistory: true,
			duration: 0
		});
	}, [navigateTo]);

	const handleMintConfirm = React.useCallback(async (amount: bigint) => {
		if (!client || !selectedToken) return;

		try {
			setIsRefreshingSupply(true);
			secureLogger.info('Starting mint operation', {
				tokenAddress: selectedToken.address,
				amount: amount.toString(),
				network,
				clientReady: !!client
			});

			const tokenAccount = toTokenAddress(selectedToken.address);
			secureLogger.debug('Derived token account for mint operation', {
				tokenAccount: tokenAccount.publicKeyString.get()
			});

			const builder = client.initBuilder();

			const signerAccount = client.signer ?? undefined;
			const bundle = buildTokenSupplyBundle({
				tokenAddress: selectedToken.address,
				action: 'mint',
				amount
			});

			await applyBuilderPlanAsync(builder, bundle.plan, {
				account: tokenAccount,
				signer: signerAccount
			});
			secureLogger.debug('Publishing mint transaction');

			await client.publishBuilder(builder);
			secureLogger.info('Mint operation completed successfully');
			showToast('Tokens minted successfully!', 'success');
			// refreshSupplyState only refreshes this page's own state; Manage
			// Tokens renders supply from its separately cached list.
			await invalidateCreatedTokensQueries(queryClient);
			await invalidateTokenBalancesQueries(queryClient);
			await refreshSupplyState({ withHistory: true });
		} catch (error) {
			secureLogger.error('Failed to mint tokens', error);

			// Provide more specific error messages based on error type
			let errorMessage = 'Unknown error occurred';
			if (error instanceof Error) {
				if (error.message.includes('Failed to fetch') || error.message.includes('ERR_NETWORK')) {
					errorMessage = 'Network connection failed. Please check your internet connection and try again.';
				} else if (error.message.includes('500')) {
					errorMessage = 'Server error occurred. The Keeta network may be temporarily unavailable. Please try again later.';
				} else if (error.message.includes('timeout')) {
					errorMessage = 'Request timed out. Please check your connection and try again.';
				} else {
					errorMessage = error.message;
				}
			}

			showToast(`Mint failed: ${errorMessage}`, 'error');
		} finally {
			setIsRefreshingSupply(false);
		}
	}, [client, selectedToken, refreshSupplyState, network]);

	const handleBurnTokens = React.useCallback(() => {
		// Log current network status before navigating
		secureLogger.debug('Current network status before burn operation', {
			network,
			clientReady: !!client,
			accountReady: !!account
		});
		navigateTo('burn-tokens', {
			skipHistory: true,
			duration: 0
		});
	}, [navigateTo, network, client, account]);

	const handleBurnConfirm = React.useCallback(async (amount: bigint) => {
		if (!client || !selectedToken) return;

		try {
			setIsRefreshingSupply(true);
			globalThis.console.log('Burn operation starting', {
				tokenAddress: selectedToken.address,
				amount: amount.toString(),
				network,
				clientReady: !!client
			});

			const tokenAccount = toTokenAddress(selectedToken.address);
			globalThis.console.log('Token account derived', {
				tokenAccount: tokenAccount.publicKeyString.get()
			});

			// Verify balance before attempting burn to avoid 500 errors from node
			const state = await retryNetworkOperation(() => client.state({ account: tokenAccount }));
			const balances = state.balances ?? [];
			const currentBalance = balances.find(
				(balanceEntry) => balanceEntry.token.publicKeyString.get() === tokenAccount.publicKeyString.get()
			)?.balance ?? 0n;

			if (amount > currentBalance) {
				throw new Error(`Insufficient balance. Available: ${formatSupplyAmount(currentBalance, selectedToken.decimalPlaces ?? 8, selectedToken.fieldType ?? 'decimalPlaces')}, Attempted: ${formatSupplyAmount(amount, selectedToken.decimalPlaces ?? 8, selectedToken.fieldType ?? 'decimalPlaces')}`);
			}

			const builder = client.initBuilder();

			const signerAccount = client.signer ?? undefined;
			const bundle = buildTokenSupplyBundle({
				tokenAddress: selectedToken.address,
				action: 'burn',
				amount
			});

			globalThis.console.log('Built bundle', bundle);

			await applyBuilderPlanAsync(builder, bundle.plan, {
				account: tokenAccount,
				signer: signerAccount
			});
			globalThis.console.log('Applied builder plan');

			globalThis.console.log('Publishing burn transaction');
			await client.publishBuilder(builder);
			showToast('Tokens burned successfully!', 'success');
			await invalidateCreatedTokensQueries(queryClient);
			await invalidateTokenBalancesQueries(queryClient);

			await refreshSupplyState({ withHistory: true });
		} catch (error) {
			globalThis.console.error('Burn operation failed:', error);

			// Provide more specific error messages based on error type
			let errorMessage = 'Unknown error occurred';
			if (error instanceof Error) {
				if (error.message.includes('Failed to fetch') || error.message.includes('ERR_NETWORK')) {
					errorMessage = 'Network connection failed. Please check your internet connection and try again.';
				} else if (error.message.includes('500')) {
					errorMessage = 'Server error occurred. The Keeta network may be temporarily unavailable. Please try again later.';
				} else if (error.message.includes('timeout')) {
					errorMessage = 'Request timed out. Please check your connection and try again.';
				} else if (error.message.includes('negative') || error.message.includes('Insufficient balance')) {
					errorMessage = error.message.includes('Insufficient balance') ? error.message : 'Insufficient balance. The unallocated supply may have changed.';
				} else {
					errorMessage = error.message;
				}
			}

			showToast(`Burn failed: ${errorMessage}`, 'error');
		} finally {
			setIsRefreshingSupply(false);
		}
	}, [client, selectedToken, refreshSupplyState, network]);

	const handleDistributeTokens = React.useCallback(() => {
		navigateTo('distribute-tokens', {
			skipHistory: true,
			duration: 0
		});
	}, [navigateTo]);

	const handlePastDistribution = React.useCallback(() => {
		if (!supplyStateRef.current?.history || supplyStateRef.current.history.length === 0) {
			void refreshSupplyState({ withHistory: true });
		}
		navigateTo('past-distribution', { duration: 0 });
	}, [navigateTo, refreshSupplyState]);

	const handleDistributeConfirm = React.useCallback(async (recipient: string, amount: bigint | string) => {
		if (!client || !selectedToken) return;

		const supplyState = supplyStateRef.current;
		const decimalPlaces = supplyState?.decimalPlaces ?? selectedToken.decimalPlaces ?? 8;
		const fieldType = supplyState?.fieldType ?? 'decimalPlaces';
		const maxAmount = supplyState?.unallocated;
		const sanitizedRecipient = sanitizeUserInput(recipient, { mode: 'address', maxLength: 128 }).trim();

		if (sanitizedRecipient !== recipient) {
			securityMonitor.logEvent('unauthorized_access', 'medium', 'Distribution recipient normalized before confirmation', {
				context: 'developer.distribute'
			});
		}

		const submissionSchema = createDistributionSubmissionSchema({
			decimalPlaces,
			maxAmount,
			formatMaxAmount: (value) => formatSupplyAmount(value, decimalPlaces, fieldType),
			maxAmountMessage: (formatted) => `Amount cannot exceed ${formatted} ${selectedToken.ticker ?? 'tokens'}`,
			addressValidator: (value) => {
				KeetaNet.lib.Account.fromPublicKeyString(value);
			}
		});

		try {
			const normalizedAmount: bigint = typeof amount === 'bigint'
				? amount
				: parseDecimalStringToBigInt(
					sanitizeUserInput(String(amount), { mode: 'numeric', maxLength: 64 }).replace(/,/g, '').trim(),
					decimalPlaces
				);

			const validationResult = Schema.validateEither(submissionSchema)({
				recipient: sanitizedRecipient,
				amount: normalizedAmount
			}); if (Either.isLeft(validationResult)) {
				const message = 'Invalid distribution parameters';
				securityMonitor.logEvent('unauthorized_access', 'high', 'Distribution validation failed before publishing', {
					context: 'developer.distribute',
					message
				});
				throw new Error(message);
			}

			const { recipient: validatedRecipient, amount: validatedAmount } = validationResult.right;

			setIsRefreshingSupply(true);
			secureLogger.info('Starting distribution operation', {
				tokenAddress: selectedToken.address,
				recipient: validatedRecipient,
				amount: validatedAmount.toString(),
				network,
				clientReady: !!client
			});

			const recipientAccount = await KeetaNet.lib.Account.fromPublicKeyString(validatedRecipient);
			const tokenAccount = toTokenAddress(selectedToken.address);
			secureLogger.debug('Prepared accounts for distribution', {
				tokenAccount: tokenAccount.publicKeyString.get(),
				recipientAccount: recipientAccount.publicKeyString.get()
			});

			// Verify balance before attempting distribution
			const state = await retryNetworkOperation(() => client.state({ account: tokenAccount }));
			const balances = state.balances ?? [];
			const currentBalance = balances.find(
				(balanceEntry) => balanceEntry.token.publicKeyString.get() === tokenAccount.publicKeyString.get()
			)?.balance ?? 0n;

			if (validatedAmount > currentBalance) {
				throw new Error(`Insufficient balance. Available: ${formatSupplyAmount(currentBalance, selectedToken.decimalPlaces ?? 8, selectedToken.fieldType ?? 'decimalPlaces')}, Attempted: ${formatSupplyAmount(validatedAmount, selectedToken.decimalPlaces ?? 8, selectedToken.fieldType ?? 'decimalPlaces')}`);
			}

			const builder = client.initBuilder();

			const signerAccount = client.signer ?? undefined;
			const bundle = buildTokenDistributeBundle({
				tokenAddress: selectedToken.address,
				recipientAddress: validatedRecipient,
				amount: validatedAmount
			});

			await applyBuilderPlanAsync(builder, bundle.plan, {
				account: tokenAccount,
				signer: signerAccount
			});
			secureLogger.debug('Publishing distribution transaction');

			await client.publishBuilder(builder);
			secureLogger.info('Distribution operation completed successfully');
			showToast('Tokens distributed successfully!', 'success');
			await invalidateCreatedTokensQueries(queryClient);
			await invalidateTokenBalancesQueries(queryClient);
			await refreshSupplyState({ withHistory: true });
		} catch (error) {
			secureLogger.error('Failed to distribute tokens', error);

			// Provide more specific error messages based on error type
			let errorMessage = 'Unknown error occurred';
			if (error instanceof Error) {
				if (error.message.includes('Failed to fetch') || error.message.includes('ERR_NETWORK')) {
					errorMessage = 'Network connection failed. Please check your internet connection and try again.';
				} else if (error.message.includes('500')) {
					errorMessage = 'Server error occurred. The Keeta network may be temporarily unavailable. Please try again later.';
				} else if (error.message.includes('timeout')) {
					errorMessage = 'Request timed out. Please check your connection and try again.';
				} else {
					errorMessage = error.message;
				}
			}

			showToast(`Distribution failed: ${errorMessage}`, 'error');
		} finally {
			setIsRefreshingSupply(false);
		}
	}, [client, selectedToken, refreshSupplyState, network]);

	React.useEffect(() => {
		if (activeView === 'token-supply' && !supplyStateRef.current) {
			void refreshSupplyState();
		}
	}, [activeView, refreshSupplyState]);

	const renderTokenSupplyView = () => {
		if (!selectedToken) {
			return (
				<div className="developer-container">
					<div className="contacts-content developer-content">
						<div className="unified-page-header">
							<h1>Supply</h1>
							<p>No token selected</p>
						</div>
					</div>
				</div>
			);
		}

		const viewSupply = supplyState ?? tokenState?.supply ?? null;
		const isLoading = !viewSupply;

		return (
			<div className="developer-container">
				<div className="contacts-content developer-content">
					<div className="token-supply-container">
						<div className="unified-page-header">
							<h1>Token Supply</h1>
							<p>Review and manage the token supply</p>
						</div>

						<div className="token-supply-summary-card">
							<div className="token-supply-summary">
								<div className="token-supply-summary-row">
									<span className="token-supply-summary-label">Total Supply</span>
									<span className="token-supply-summary-value">
										{viewSupply
											? formatSupplyAmount(viewSupply.total, viewSupply.decimalPlaces, viewSupply.fieldType)
											: <Loader2 size={14} className="animate-spin" />}
									</span>
								</div>
								<div className="token-supply-summary-divider"></div>
								<div className="token-supply-summary-subrow">
									<span className="token-supply-summary-sub-label">Distributed</span>
									<span className="token-supply-summary-sub-value">
										{viewSupply
											? (() => {
												const formattedDistributed = formatSupplyAmount(viewSupply.distributed, viewSupply.decimalPlaces, viewSupply.fieldType);
												const distributedPercent = viewSupply.total > 0n
													? `${Number((viewSupply.distributed * 10000n) / viewSupply.total) / 100}%`
													: '0%';
												return `${formattedDistributed} (${distributedPercent})`;
											})()
											: <Loader2 size={14} className="animate-spin" />}
									</span>
								</div>
								<div className="token-supply-summary-subrow">
									<span className="token-supply-summary-sub-label">Unallocated</span>
									<span className="token-supply-summary-sub-value">
										{viewSupply
											? (() => {
												const formattedUnallocated = formatSupplyAmount(viewSupply.unallocated, viewSupply.decimalPlaces, viewSupply.fieldType);
												const unallocatedPercent = viewSupply.total > 0n
													? `${Number((viewSupply.unallocated * 10000n) / viewSupply.total) / 100}%`
													: '0%';
												return `${formattedUnallocated} (${unallocatedPercent})`;
											})()
											: <Loader2 size={14} className="animate-spin" />}
									</span>
								</div>
							</div>
						</div>

						<div className="token-supply-actions">
							<ActionButton
								type="button"
								label="Burn Tokens"
								icon={<Flame size={16} />}
								variant="primary"
								onClick={handleBurnTokens}
								disabled={isRefreshingSupply}
							/>
							<ActionButton
								type="button"
								label="Mint Tokens"
								icon={<Plus size={16} />}
								variant="primary"
								onClick={handleMintTokens}
								disabled={isRefreshingSupply}
							/>
							<ActionButton
								type="button"
								label="Distribute Tokens"
								icon={<Send size={16} />}
								variant="primary"
								onClick={handleDistributeTokens}
								disabled={isRefreshingSupply}
							/>
							<ActionButton
								type="button"
								label="Past Distribution"
								icon={<Activity size={16} />}
								variant="primary"
								onClick={handlePastDistribution}
								disabled={isRefreshingSupply}
							/>
						</div>

						{isLoading ? (
							<div className="token-supply-history-empty">Fetching token supply information…</div>
						) : null}
					</div>
				</div>
			</div>
		);
	};

	const renderTokenDetailEditView = () => {
		if (!selectedToken) {
			return (
				<PopupShellAction
					title="Token Not Found"
					titleIcon={<Settings size={16} />}
					onBack={handleBackButtonClick}
					className="developer-page"
				>
					<div className="contacts-content developer-content">
						<div style={{ margin: '24px 0' }}>
							<PopupPageHeader
								title="Token Not Found"
								subtitle="Selected token could not be found"
							/>
						</div>
					</div>
				</PopupShellAction>
			);
		}

		const footerContent = (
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
					type="button"
					label={isSavingTokenDetails ? 'Saving…' : 'Save'}
					icon={isSavingTokenDetails ? <Loader2 size={16} className="animate-spin" /> : undefined}
					variant="primary"
					fullWidth
					disabled={isSavingTokenDetails}
					onClick={async () => {
						if (!selectedToken) {
							navigateBack({ fallbackView: 'token-detail' });
							return;
						}

						const trimmedName = tokenDetailDraft.name.trim();
						const trimmedTicker = tokenDetailDraft.ticker.trim().toUpperCase();

						try {
							setIsSavingTokenDetails(true);

							if (!client) {
								throw new Error('Wallet session is locked. Please unlock to continue.');
							}

							// First check permissions before attempting to update
							if (!adminAddress) {
								throw new Error('Admin address is required to update token information.');
							}

							const token = toTokenAddress(selectedToken.address);
							const permissionCheck = await getTokenPermissionSummary({
								client,
								token,
								accountAddress: adminAddress
							});

							if (!permissionCheck.hasPermissions) {
								throw new Error(`You don't have permission to edit this token. ${permissionCheck.error ?? ''}`.trim());
							}

							if (!permissionCheck.isOwner && !permissionCheck.isAdmin && !permissionCheck.canUpdateInfo) {
								throw new Error(
									`You need OWNER, ADMIN, or UPDATE_INFO permissions to edit this token. Current permissions: ${permissionCheck.permissions.join(', ')}`
								);
							}

							await updateTokenInfoHelper({
								client,
								token,
								adminAddress,
								name: trimmedName || selectedToken.name,
								ticker: trimmedTicker || selectedToken.ticker || ''
							});

							// Manage Tokens lists name and ticker from its own cached
							// query, which would otherwise keep the pre-edit values.
							await invalidateCreatedTokensQueries(queryClient);
							await invalidateTokenBalancesQueries(queryClient);

							// Reflect in local UI state after successful publish
							setselectedToken({
								...selectedToken,
								name: trimmedName || selectedToken.name,
								ticker: trimmedTicker || selectedToken.ticker
							});

							// Navigate back on success
							navigateBack({ fallbackView: 'token-detail' });
						} catch (error) {
							secureLogger.error('Failed to save token details:', error);

							// Show user-friendly error message
							const errorMessage = error instanceof Error ? error.message : 'Failed to save token details';
							alert(`Error: ${errorMessage}\n\nThis token may have been created by a different account. Only the token owner or admin can edit token information.`);
						} finally {
							setIsSavingTokenDetails(false);
						}
					}}
				/>
			</>
		);

		return (
			<PopupShellAction
				title="Token Details"
				titleIcon={<Settings size={16} />}
				onBack={handleBackButtonClick}
				footer={footerContent}
				className="developer-page"
			>
				<div className="contacts-content developer-content developer-content--token-detail-edit">
					<div className="token-detail-edit-layout">
						<div style={{ margin: '0 0 24px 0' }}>
							<PopupPageHeader
								title="Token Details"
								subtitle="Edit the basic token information visible to users"
							/>
						</div>

						<div className="token-detail-edit-body" style={{ marginTop: '24px' }}>
							<form className="token-detail-form token-detail-edit-form">
								<div className="send-form-grouped-card">
									<div className="send-form-grouped-row">
										<label className="send-form-label" htmlFor="tokenDetailName">
											Name
										</label>
										<div className="send-form-input-wrapper">
											<input
												id="tokenDetailName"
												className="send-form-grouped-input"
												type="text"
												placeholder={selectedToken.name || 'Enter token name'}
												value={tokenDetailDraft.name}
												onChange={(event) => {
													setTokenDetailDraft((prev) => ({ ...prev, name: event.target.value }));
												}}
											/>
										</div>
									</div>

									<div className="send-form-grouped-row">
										<label className="send-form-label" htmlFor="tokenDetailTicker">
											Ticker
										</label>
										<div className="send-form-input-wrapper">
											<input
												id="tokenDetailTicker"
												className="send-form-grouped-input"
												type="text"
												placeholder={selectedToken.ticker || 'Enter ticker'}
												value={tokenDetailDraft.ticker}
												onChange={(event) => {
													const value = event.target.value.toUpperCase();
													setTokenDetailDraft((prev) => ({ ...prev, ticker: value }));
												}}
												maxLength={4}
											/>
										</div>
									</div>
								</div>
								<div style={{ padding: '0 8px', marginTop: '8px' }}>
									<span className="token-detail-input-hint text-muted" style={{ fontSize: '11px' }}>
										Ticker up to 4 letters
									</span>
								</div>
							</form>
						</div>
					</div>
				</div>
			</PopupShellAction>
		);
	};

	// Render review token creation view
	const renderReviewTokenCreationView = () => (
		<div className="send-review">
			<header className="send-review-header">
				<h2 className="send-review-title">Review Token Creation</h2>
				<p className="send-review-subtitle">Please review the token details before creation</p>
			</header>

			<div className="send-review-container">
				<section className="send-review-section">
					<div className="send-review-grid">
						{/* Row 1: Token Name and Symbol */}
						<div className="send-review-grid-row">
							<div className="send-review-grid-item send-review-grid-item--token-name">
								<span className="send-review-label">Token Name</span>
								<span className="send-review-value">{pendingTokenCreation?.tokenInfo.name}</span>
							</div>
							<div className="send-review-grid-item">
								<span className="send-review-label">Ticker</span>
								<span className="send-review-value">{pendingTokenMetadata?.ticker ?? ''}</span>
							</div>
						</div>
						{/* Row 2: Supply and Decimals */}
						<div className="send-review-grid-row">
							<div className="send-review-grid-item">
								<span className="send-review-label">Supply</span>
								<span className="send-review-value">
									{pendingTokenMetadata ? (() => {
										const rawSupply = BigInt(pendingTokenCreation?.tokenInfo.supply || '0');
										const decimalPlaces = pendingTokenMetadata.decimalPlaces ?? 0;

										// Convert back to user-friendly format
										if (decimalPlaces === 0) {
											return rawSupply.toString();
										}

										const divisor = BigInt(10) ** BigInt(decimalPlaces);
										const quotient = rawSupply / divisor;
										const remainder = rawSupply % divisor;

										if (remainder === 0n) {
											return quotient.toString();
										}

										const remainderStr = remainder.toString().padStart(decimalPlaces, '0');
										const displayFractional = remainderStr.replace(/0+$/, '');

										if (displayFractional === '') {
											return quotient.toString();
										}

										return `${quotient}.${displayFractional}`;
									})() : ''}
								</span>
							</div>
							<div className="send-review-grid-item">
								<span className="send-review-label">Decimal Places</span>
								<span className="send-review-value">{pendingTokenMetadata?.decimalPlaces ?? ''}</span>
							</div>
						</div>
						{/* Row 3: Access Mode and Permissions */}
						<div className="send-review-grid-row">
							<div className="send-review-grid-item">
								<span className="send-review-label">Access Mode</span>
								<span className="send-review-value">{pendingTokenMetadata ? (pendingTokenMetadata.accessMode === 'public' ? 'PUBLIC' : 'PRIVATE') : ''}</span>
							</div>
							<div className="send-review-grid-item">
								<span className="send-review-label">Default Permissions</span>
								<span className="send-review-value">{pendingTokenCreation?.tokenInfo.defaultPermission.join(', ')}</span>
							</div>
						</div>
					</div>
				</section>
			</div>

			<div className="send-review-actions">
				<ActionButton
					label="Create Token"
					icon={<Plus size={18} />}
					variant="primary"
					fullWidth
					onClick={handleConfirmTokenCreation}
					disabled={!pendingTokenCreation}
				/>
			</div>
		</div>
	);

	// Render password view (reusing Send flow pattern)
	const renderPasswordView = () => (
		<form className="send-password" onSubmit={handlePasswordSubmit}>
			<div className="send-password-content">
				<header className="send-review-header">
					<h2 className="send-review-title">Confirm password</h2>
					<p className="send-review-subtitle">
						This extra step is required because "Password per transaction" is enabled in your wallet settings.
						To change this, go to <strong>Settings</strong> in the main menu.
					</p>
				</header>
				<div className="send-password-input-wrapper">
					<h3 className="send-section-title">Password</h3>
					<Input
						type="password"
						value={password}
						onChange={(e) => {
							setPassword(e.target.value);
							setPasswordError(null);
						}}
						className={`send-input ${passwordError ? 'input-error-text' : ''}`}
						placeholder="Enter your wallet password"
						autoComplete="current-password"
						required
					/>
					{passwordError && (
						<span className="field-error">
							{passwordError}
						</span>
					)}
				</div>
				<div className="send-password-actions">
					<ActionButton
						type="submit"
						label="Confirm"
						icon={<LockKeyhole size={18} />}
						variant="primary"
						fullWidth
					/>
				</div>
			</div>
		</form>
	);

	// Render processing view (reusing Send flow pattern)
	const renderProcessingView = () => (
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
				<h2 className="send-processing-title">Processing</h2>
				<p className="send-processing-description">
					Please wait while your token is being created...
				</p>
			</div>
		</div>
	);

	// Render result view (reusing Send flow pattern - handles both success and error)
	const renderResultView = () => {
		const isSuccess = !tokenCreationError && tokenResult;
		const isError = !!tokenCreationError;

		return (
			<div className="send-result" role="status" aria-live="polite">
				<div className="send-result-content">
					<div className="send-result-icon">
						{isSuccess ? <CheckCircle size={48} /> : <AlertTriangle size={48} />}
					</div>
					<h2 className="send-result-title">
						{isSuccess ? 'Transaction Complete' : 'Transaction Failed'}
					</h2>
					<p className="send-result-description">
						{isSuccess
							? 'Your token has been created on the Keeta network'
							: (tokenCreationError || 'An unexpected error occurred while creating the token.')
						}
					</p>
					{isError && (
						<div className="send-review-actions">
							<ActionButton
								label="Acknowledge"
								icon={<CheckCircle size={18} />}
								variant="primary"
								fullWidth
								onClick={handleAcknowledgeError}
							/>
						</div>
					)}
					<p className="send-result-hint">
						{isSuccess
							? 'Closing shortly or tap anywhere to dismiss.'
							: 'Please try again after acknowledging this error.'
						}
					</p>
				</div>
			</div>
		);
	};

	// Render wallet access view
	const renderWalletAccessView = () => {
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
					type="button"
					variant="primary"
					label={isSavingWalletAccess ? "Saving..." : "Save"}
					icon={isSavingWalletAccess ? <Loader2 size={16} className="animate-spin" /> : undefined}
					disabled={isSavingWalletAccess}
					onClick={async () => {
						if (!selectedToken || !client) {
							secureLogger.error('No selected token or client available');
							return;
						}

						setIsSavingWalletAccess(true);
						try {
							secureLogger.info('Saving wallet access', {
								mode: walletAccessMode,
								tokenAddress: selectedToken.address
							});

							// Get the token account
							const tokenAccount = toTokenAddress(selectedToken.address);

							// Set the token access using our SDK function
							const transactionHash = await setTokenAccessSDK(client, tokenAccount, walletAccessMode);

							secureLogger.info('Wallet access saved successfully', { transactionHash });

							// Update the selected token's access mode in local state
							setselectedToken({
								...selectedToken,
								accessMode: walletAccessMode
							});

							// Refresh token state from blockchain
							await fetchTokenState({
								...selectedToken,
								accessMode: walletAccessMode
							});

							// Navigate back to token detail
							navigateBack({ fallbackView: 'token-detail' });
						} catch (error) {
							secureLogger.error('❌ Failed to save wallet access:', error);
							// You could add a toast notification here
							const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
							alert(`Failed to save wallet access: ${errorMessage}`);
						} finally {
							setIsSavingWalletAccess(false);
						}
					}}
				/>
			</>
		);

		return (
			<PopupShellAction
				title="Public Access"
				titleIcon={<Globe2 size={16} />}
				onBack={() => navigateBack({ fallbackView: 'token-detail' })}
				footer={footer}
				className="token-form-page"
			>
				<PopupPageHeader
					title="Public Access"
					subtitle="Configure who can access and use this token"
				/>

				<div className="token-form-fields">
					<div className="wallet-access-container">
						{/* Private Mode Option */}
						<div
							className={`wallet-access-option ${walletAccessMode === 'private' ? 'selected' : ''}`}
							onClick={() => setWalletAccessMode('private')}
						>
							<div className="wallet-access-option-content">
								<div className="wallet-access-option-icon">
									<Lock size={20} />
								</div>
								<div className="wallet-access-option-text">
									<div className="wallet-access-option-title">Private Mode</div>
									<div className="wallet-access-option-description">All wallets blocked; approve exceptions</div>
								</div>
								<div className="wallet-access-option-radio">
									<div className={`radio-button ${walletAccessMode === 'private' ? 'selected' : ''}`} />
								</div>
							</div>
						</div>

						{/* Public Mode Option */}
						<div
							className={`wallet-access-option ${walletAccessMode === 'public' ? 'selected' : ''}`}
							onClick={() => setWalletAccessMode('public')}
						>
							<div className="wallet-access-option-content">
								<div className="wallet-access-option-icon">
									<Globe size={20} />
								</div>
								<div className="wallet-access-option-text">
									<div className="wallet-access-option-title">Public Mode</div>
									<div className="wallet-access-option-description">Open to all wallets; block exceptions</div>
								</div>
								<div className="wallet-access-option-radio">
									<div className={`radio-button ${walletAccessMode === 'public' ? 'selected' : ''}`} />
								</div>
							</div>
						</div>
					</div>
				</div>
			</PopupShellAction>
		);
	};

	// Render blocked accounts view
	const renderBlockedAccountsView = () => {
		const tokenAccount = safeTokenAddress(selectedToken?.address);

		return (
			<BlockedAccounts
				onAddBlockedAccount={() => navigateTo('add-blocked-account')}
				userClient={client || undefined}
				tokenAccount={tokenAccount}
				onAccountChange={() => {
					// Refresh token state when accounts change
					if (selectedToken) {
						fetchTokenState(selectedToken);
					}
				}}
			/>
		);
	};

	// Render admins view
	const renderAdminsView = () => {
		const tokenAccount = safeTokenAddress(selectedToken?.address);

		return (
			<Admins
				onAddAdmin={() => navigateTo('add-admin')}
				userClient={client || undefined}
				account={tokenAccount}
				reloadKey={adminsReloadKey}
				onAccountChange={() => {
					// Refresh token state when accounts change
					if (selectedToken) {
						fetchTokenState(selectedToken);
					}
				}}
			/>
		);
	};

	// Render storage admins view
	const renderStorageAdminsView = () => {
		if (!selectedStorageAddress) return null;

		let storageAccount: InstanceType<typeof KeetaNet.lib.Account> | undefined;
		try {
			if (selectedStorageAddress) {
				storageAccount = KeetaNet.lib.Account.fromPublicKeyString(selectedStorageAddress);
			}
		} catch (e) {
			// invalid address
		}

		return (
			<Admins
				onAddAdmin={() => navigateTo('storage-add-admin')}
				userClient={client || undefined}
				account={storageAccount}
				// reloadKey={adminsReloadKey} // Re-use same reload key or add new one? For now share or ignore since Admins fetches on mount
				onAccountChange={() => {
					// Force re-render/fetch if needed - Admins component handles its own fetching
				}}
			/>
		);
	};

	// Render add storage admin view
	const renderAddStorageAdminView = () => {
		if (!selectedStorageAddress) return null;

		return (
			<AddStorageAdmin
				onClose={() =>
					navigateTo('storage-admins', {
						skipHistory: true,
						duration: VIEW_TRANSITION_DURATION
					})
				}
				userClient={client || undefined}
				storageAddress={selectedStorageAddress}
				onAdminAdded={() => {
					// Trigger reload if needed
				}}
			/>
		);
	};

	// Render add admin view
	const renderAddAdminView = () => {
		const tokenAccount = safeTokenAddress(selectedToken?.address);

		return (
			<AddAdmin
				onClose={() =>
					navigateTo('admins', {
						skipHistory: true,
						duration: VIEW_TRANSITION_DURATION
					})
				}
				userClient={client || undefined}
				tokenAccount={tokenAccount}
				onAdminAdded={() => {
					// Trigger reload of admins list
					setAdminsReloadKey(prev => prev + 1);
					// Refresh token state when admin is added (this will update admin count)
					if (selectedToken) {
						fetchTokenState(selectedToken);
					}
				}}
				onNavigateToAddContact={onNavigateToAddContact}
			/>
		);
	};

	// Render add blocked account view
	const renderAddBlockedAccountView = () => {
		const tokenAccount = safeTokenAddress(selectedToken?.address);

		return (
			<AddBlockedAccount
				onComplete={() => {
					// Refresh token state when account is added
					if (selectedToken) {
						fetchTokenState(selectedToken);
					}
					navigateBack();
				}}
				onBack={handleBackButtonClick}
				userClient={client || undefined}
				tokenAccount={tokenAccount}
			/>
		);
	};

	// Render approved accounts view
	const renderApprovedAccountsView = () => {
		const tokenAccount = safeTokenAddress(selectedToken?.address);

		return (
			<ApprovedAccounts
				onAddApprovedAccount={() => navigateTo('add-approved-account')}
				userClient={client || undefined}
				tokenAccount={tokenAccount}
				reloadKey={approvedAccountsReloadKey}
				onAccountChange={() => {
					// Refresh token state when accounts change
					if (selectedToken) {
						fetchTokenState(selectedToken);
					}
					// Trigger reload of approved accounts list
					setApprovedAccountsReloadKey(prev => prev + 1);
				}}
			/>
		);
	};

	// Render add approved account view
	const renderAddApprovedAccountView = () => {
		const tokenAccount = safeTokenAddress(selectedToken?.address);

		return (
			<AddApprovedAccount
				onComplete={() => {
					// Refresh token state when account is added
					if (selectedToken) {
						fetchTokenState(selectedToken);
					}
					// Trigger reload of approved accounts list
					setApprovedAccountsReloadKey(prev => prev + 1);
					navigateBack();
				}}
				onBack={handleBackButtonClick}
				userClient={client || undefined}
				tokenAccount={tokenAccount}
			/>
		);
	};

	const renderBurnTokensView = () => {
		if (!selectedToken || !supplyState) return null;

		const isNativeToken = selectedToken.address === normalizeAccountPublicKey(client?.baseToken);

		return (
			<BurnTokensPage
				selectedToken={selectedToken}
				supplyState={supplyState}
				client={client ?? undefined}
				isNativeToken={isNativeToken}
				onBack={() =>
					navigateTo('token-supply', {
						skipHistory: true,
						duration: 0
					})
				}
				onConfirm={handleBurnConfirm}
			/>
		);
	};

	const renderMintTokensView = () => {
		if (!selectedToken || !supplyState) return null;

		return (
			<MintTokensPage
				selectedToken={selectedToken}
				supplyState={supplyState}
				client={client ?? undefined}
				onBack={() =>
					navigateTo('token-supply', {
						skipHistory: true,
						duration: 0
					})
				}
				onConfirm={handleMintConfirm}
			/>
		);
	};

	const renderDistributeTokensView = () => {
		if (!selectedToken || !supplyState) return null;

		const isNativeToken = selectedToken.address === normalizeAccountPublicKey(client?.baseToken);

		return (
			<DistributeTokensPage
				selectedToken={selectedToken}
				supplyState={supplyState}
				client={client ?? undefined}
				isNativeToken={isNativeToken}
				onBack={() =>
					navigateTo('token-supply', {
						skipHistory: true,
						duration: 0
					})
				}
				onConfirm={handleDistributeConfirm}
				onNavigateToAddContact={onNavigateToAddContact}
			/>
		);
	};

	const renderPastDistributionView = React.useCallback(() => {
		if (!selectedToken) return null;

		const viewSupply = supplyState ?? tokenState?.supply ?? null;

		// Compute the history entries directly (no useMemo inside callback)
		const historyEntries = (!viewSupply || !viewSupply.history || viewSupply.history.length === 0)
			? []
			: viewSupply.history;

		return (
			<PopupShellAction
				title="Past Distribution"
				titleIcon={<Activity size={16} />}
				onBack={() => navigateTo('token-supply', {
					skipHistory: true,
					duration: 0
				})}
			>
				<PopupPageHeader
					title="Past Distribution"
					subtitle="View the history of token distributions and supply activities"
				/>

				<div className="unified-section-header">
					<h3>Distribution History</h3>
					<Button
						type="button"
						className="contacts-add-text"
						onClick={() => refreshSupplyState({ withHistory: true })}
						disabled={isRefreshingSupply}
						variant="surface"

					>
						{isRefreshingSupply ? (
							<Loader2 size={14} className="animate-spin" />
						) : (
							<RefreshCcw size={14} />
						)}
						<span>Refresh</span>
					</Button>
				</div>

				<div className="virtualized-contacts-list">
					<div className="contacts-list" aria-live="polite">
						{!viewSupply || (historyEntries.length === 0 && isRefreshingSupply) ? (
							<div className="contacts-empty">
								<Loader2 size={18} className="animate-spin" />
								<span>Fetching distribution history...</span>
							</div>
						) : historyEntries.length === 0 ? (
							<div className="contacts-empty">
								<Activity size={18} />
								<p>No supply activity yet.</p>
							</div>
						) : (
							historyEntries.map((entry) => (
								<div key={entry.id} className="contacts-row">
									<div className="contacts-row-avatar" aria-hidden="true">
										<Activity size={18} />
									</div>
									<div className="contacts-row-info">
										<div className="contacts-row-name">
											{entry.type === 'mint' ? 'Minted' :
												entry.type === 'burn' ? 'Burned' :
													entry.type === 'distribute' ? 'Distributed' : entry.type}
										</div>
										<div className="contacts-row-address">
											{entry.formattedAmount} {selectedToken.ticker}
											{entry.counterparty && ` → ${entry.counterparty}`}
										</div>
									</div>
									<div className="contacts-row-actions">
										<div className="contacts-row-date">
											{new Date(entry.timestamp).toLocaleString()}
										</div>
									</div>
								</div>
							))
						)}
					</div>
				</div>
			</PopupShellAction>
		);
	}, [selectedToken, supplyState, tokenState, isRefreshingSupply, refreshSupplyState]);

	const renderView = (view: DeveloperView): React.ReactNode => {
		switch (view) {
			case 'main':
				return renderMainView();
			case 'manage-storage':
				return (
					<ManageStorage
						onSelectStorage={(address: string) => {
							setSelectedStorageAddress(address);
							navigateTo('storage-detail');
						}}
					/>
				);
			case 'storage-detail':
				return selectedStorageAddress ? (
					<StorageDetailContent
						storageAddress={selectedStorageAddress}
						onNavigate={(view) => {
							// Handle sub-view navigation
							if (view === 'storage-admins') {
								navigateTo('storage-admins');
								return;
							}
							secureLogger.info('StorageDetailContent navigation:', { view });
						}}
					/>
				) : null;
			case 'token-detail':
				return renderTokenDetailView();
			case 'token-detail-edit':
				return renderTokenDetailEditView();
			case 'token-supply':
				return renderTokenSupplyView();
			case 'review-token-creation':
				return renderReviewTokenCreationView();
			case 'token-creation-password':
				return renderPasswordView();
			case 'token-creation-processing':
				return renderProcessingView();
			case 'token-creation-result':
				return renderResultView();
			case 'wallet-access':
				return renderWalletAccessView();
			case 'create-storage':
				return (
					<CreateStorage
						onBack={() => navigateBack({ fallbackView: 'main' })}
					/>
				);
			case 'blocked-accounts':
				return renderBlockedAccountsView();
			case 'add-blocked-account':
				return renderAddBlockedAccountView();
			case 'approved-accounts':
				return renderApprovedAccountsView();
			case 'add-approved-account':
				return renderAddApprovedAccountView();
			case 'admins':
				return renderAdminsView();
			case 'add-admin':
				return renderAddAdminView();
			case 'burn-tokens':
				return renderBurnTokensView();
			case 'mint-tokens':
				return renderMintTokensView();
			case 'distribute-tokens':
				return renderDistributeTokensView();
			case 'past-distribution':
				return renderPastDistributionView();
			case 'storage-admins':
				return renderStorageAdminsView();
			case 'storage-add-admin':
				return renderAddStorageAdminView();
			default:
				return null;
		}
	};

	// Handle token creation confirmation
	const handleConfirmTokenCreation = async () => {
		if (!pendingTokenCreation) return;

		// Check if password is required (similar to Send flow logic)
		const settings = await getWalletSettings();
		if (settings.requirePasswordPerTransaction) {
			navigateTo('token-creation-password');
		} else {
			handleTokenCreation();
		}
	};

	// Handle actual token creation (after password check if needed)
	const handleTokenCreation = async () => {
		if (!pendingTokenCreation) return;

		try {
			navigateTo('token-creation-processing');

			// Parse the metadata to get the parameters
			const metadata = pendingTokenMetadata;
			if (!metadata) {
				throw new Error('Token metadata is unavailable or invalid');
			}

			const supply = BigInt(pendingTokenCreation.tokenInfo.supply || '0');
			const decimals = metadata.decimalPlaces ?? 9; // Default to 9 if not specified
			const validDecimals = Number.isNaN(decimals) ? 9 : decimals; // Ensure we have a valid number

			// V2: Extract icon data - SVG preferred, raster fallback
			let iconData: TokenIconData | undefined;
			if (metadata.iconSvg && typeof metadata.iconSvg === 'string') {
				// SVG icon (preferred - vector, scalable, most efficient)
				iconData = {
					type: 'svg',
					svgData: metadata.iconSvg
				};
			} else if (metadata.icon && typeof metadata.icon === 'string') {
				// Raster fallback (WebP/PNG)
				const mimeType = metadata.iconType || 'image/webp';
				const fullDataUrl = metadata.icon.startsWith('data:')
					? metadata.icon
					: `data:${mimeType};base64,${metadata.icon}`;

				iconData = {
					type: 'image',
					imageData: fullDataUrl
				};
			}

			// Call createTokenWithMetadata with direct parameters (matching working dApp signature)
			if (!client) {
				throw new Error('Wallet session is locked. Please unlock to continue.');
			}

			// Ensure admin address is available at token creation time
			if (!adminAddress && !client?.account) {
				throw new Error('Wallet session is locked. Please unlock your wallet to create tokens.');
			}

			// Use client account as fallback if adminAddress is empty
			const currentAdminAddress = adminAddress || client?.account?.publicKeyString?.toString?.() || '';

			if (!currentAdminAddress) {
				throw new Error('Unable to determine admin address. Please ensure your wallet is unlocked.');
			}

			const result = await createTokenWithMetadata({
				client,
				adminAddress: currentAdminAddress, // Use current admin address with fallback
				name: pendingTokenCreation.tokenInfo.name,
				initialSupply: supply,
				ticker: metadata.ticker,
				decimalPlaces: validDecimals,
				accessMode: metadata.accessMode,
				icon: iconData
				// kisMetadata removed to force V2 generation in createTokenWithMetadata
			});

			if (mountedRef.current) {
				setTokenResult(result.transactionHash);

				// Clear the pending token creation data from storage
				await chrome.storage.local.remove(`pendingTokenCreation_${pendingTokenCreation.id}`);

				// Trigger activity refresh by sending a message to the background script
				// This will cause the activity page to refresh when the user navigates to it
				void sendRuntimeMessage({
					type: 'TOKEN_CREATED',
					tokenAddress: result.tokenAddress,
					transactionHash: result.transactionHash
				}).catch((error) => {
					void error;
				});

				navigateTo('token-creation-result');
			}
		} catch (error) {
			secureLogger.error('Token creation failed:', error);
			if (mountedRef.current) {
				setTokenCreationError(error instanceof Error ? error.message : 'Failed to create token');
				navigateTo('token-creation-result');
			}
		}
	};

	// Handle password submission for token creation
	const handlePasswordSubmit = async (e: React.FormEvent) => {
		e.preventDefault();

		if (!password.trim()) {
			setPasswordError('Password is required');
			return;
		}

		try {
			// Prefer provider unlock to ensure client/account are restored
			const result = await unlockSession(password.trim());
			if (!result.success) {
				setPasswordError(result.error);
				return;
			}
			setPasswordError(null);
			setPassword('');
			handleTokenCreation();
		} catch {
			setPasswordError('Invalid password');
		}
	};

	// Handle error acknowledgment
	const handleAcknowledgeError = React.useCallback(() => {
		setTokenCreationError(null);
		navigateTo('create-token', { direction: 'backward', resetHistory: true, skipHistory: true });
	}, [navigateTo]);

	// Auto-dismiss result view (only for success, not errors)
	React.useEffect(() => {
		if (activeView === 'token-creation-result' && !tokenCreationError) {
			const dismiss = () => navigateTo('main', { direction: 'backward', resetHistory: true, skipHistory: true });
			const timeoutId = window.setTimeout(dismiss, 3000);

			// Add click listener to dismiss on tap
			const handleClick = () => dismiss();
			document.addEventListener('click', handleClick);

			return () => {
				clearTimeout(timeoutId);
				document.removeEventListener('click', handleClick);
			};
		}
	}, [activeView, navigateTo, tokenCreationError]);

	const stageClasses = ['developer-stage', 'sliding-stage'];
	if (isViewAnimating) {
		stageClasses.push('developer-stage--animating', 'sliding-stage--animating');
	}
	if (isViewInstant) {
		stageClasses.push('sliding-stage--instant');
	}

	const getPageTitle = (view: DeveloperView) => {
		switch (view) {
			case 'main': return 'Developer tools';
			case 'review-token-creation': return 'Review Token Creation';
			case 'token-creation-password': return 'Confirm Transaction';
			case 'token-creation-processing': return 'Processing';
			case 'token-creation-result': return 'Transaction Complete';
			case 'create-storage': return 'Create Storage';
			case 'manage-storage': return 'Manage Storage';
			case 'storage-detail': return 'Storage Details';
			case 'token-detail': return 'Token Overview';
			case 'token-detail-edit': return 'Token Details';
			case 'token-supply': return 'Token Supply';
			case 'mint-tokens': return 'Mint Tokens';
			case 'distribute-tokens': return 'Distribute Tokens';
			case 'past-distribution': return 'Past Distribution';
			case 'burn-tokens': return 'Burn Tokens';
			case 'wallet-access': return 'Access Control';
			case 'blocked-accounts': return 'Blocked Accounts';
			case 'admins': return 'Admins';
			case 'add-admin': return 'Add Admin';
			case 'add-blocked-account': return 'Add Blocked Account';
			case 'approved-accounts': return 'Approved Accounts';
			case 'add-approved-account': return 'Add Approved Account';
			case 'storage-admins': return 'Storage Admins';
			case 'storage-add-admin': return 'Add Storage Admin';
			default: return 'Developer tools';
		}
	};

	const getPageIcon = (view: DeveloperView) => {
		switch (view) {
			case 'main': return <Code2 size={16} />;
			case 'review-token-creation': return <ShieldCheck size={16} />;
			case 'token-creation-password': return <LockKeyhole size={16} />;
			case 'token-creation-processing': return <Loader2 size={16} className="animate-spin" />;
			case 'token-creation-result': return <CheckCircle size={16} />;
			case 'create-storage': return <HardDrive size={16} />;
			case 'manage-storage': return <Wrench size={16} />;
			case 'storage-detail': return <HardDrive size={16} />;
			case 'token-detail': return <Settings size={16} />;
			case 'token-detail-edit': return <Settings size={16} />;
			case 'token-supply': return <Settings size={16} />;
			case 'mint-tokens': return <Plus size={16} />;
			case 'distribute-tokens': return <Send size={16} />;
			case 'past-distribution': return <Activity size={16} />;
			case 'burn-tokens': return <Flame size={16} />;
			case 'wallet-access': return <Globe2 size={16} />;
			case 'blocked-accounts': return <UserX size={16} />;
			case 'admins': return <Shield size={16} />;
			case 'add-admin': return <Plus size={16} />;
			case 'add-blocked-account': return <UserX size={16} />;
			case 'approved-accounts': return <CheckCircle size={16} />;
			case 'add-approved-account': return <CheckCircle size={16} />;
			case 'storage-admins': return <Shield size={16} />;
			case 'storage-add-admin': return <Plus size={16} />;
			default: return <Code2 size={16} />;
		}
	};

	// List of views that handle their own shell (header/footer/scroll)
	const VIEWS_WITH_OWN_SHELL: DeveloperView[] = [
		'burn-tokens',
		'mint-tokens',
		'distribute-tokens',
		'wallet-access',
		'past-distribution',
		'add-approved-account',
		'add-admin',
		'add-blocked-account',
		'token-detail-edit'
	];

	const renderPanelContent = (view: DeveloperView) => {
		const content = renderView(view);
		const hasOwnShell = VIEWS_WITH_OWN_SHELL.includes(view);

		if (hasOwnShell) {
			return (
				<div className={`developer-content developer-content--${view}`} style={{ width: '100%', height: '100%' }}>
					{content}
				</div>
			);
		}

		return (
			<PopupShellAction
				title={getPageTitle(view)}
				titleIcon={getPageIcon(view)}
				onBack={view !== 'token-creation-processing' && view !== 'token-creation-result' ? handleBackButtonClick : undefined}
				className="developer-page"
			>
				<div className={`developer-content developer-content--${view}`} style={{ display: 'flex', flexDirection: 'column' }}>
					{content}
				</div>
			</PopupShellAction>
		);
	};

	return (
		<div className={stageClasses.join(' ')} data-direction={viewDirection}>
			<div className="developer-panel developer-panel--current sliding-panel sliding-panel--current">
				{renderPanelContent(activeView)}
			</div>
			{isViewAnimating && previousView ? (
				<div className="developer-panel developer-panel--previous sliding-panel sliding-panel--previous">
					{renderPanelContent(previousView)}
				</div>
			) : null}
		</div>
	);
};

export default Developer;
