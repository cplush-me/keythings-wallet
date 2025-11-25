import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  Code2,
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
  Activity,
} from 'lucide-react';
import { Button, Input } from '~/components/ui';
import './components/contacts-row.css';
import { z } from 'zod';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { TokenAccount } from '~/lib/keeta-account-types';
import { useUserClient } from '~/lib/use-user-client';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
// import { sessionManager } from '~/lib/session-manager';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { getWalletSettings } from '~/lib/settings';
import { sendRuntimeMessage } from '~/lib/runtime-messaging';
import { TokenInfo } from '~/types/token';
import { getTokenIconFromMetadata, getTokenIconDataUrl, createFallbackTokenIcon, getTokenDisplayName } from '~/lib/keeta-amount-utils';
import { formatTokenAmount } from '~/lib/token-service';
import { secureLogger } from '~/lib/secure-logger';
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION, type SlideDirection } from './hooks/useSlidingPanels';
import { listCreatedTokens as listCreatedTokensHelper } from '~/lib/list-created-tokens';
import { getTokenPermissionSummary } from '~/lib/token-permissions';
import { setTokenAccess as setTokenAccessSDK } from '~/lib/token-access-control';
import { getBlockedAccountsFromSDK, getAccountsWithAccess } from '~/lib/blocked-accounts';
import { updateTokenInfo as updateTokenInfoHelper } from '~/lib/token-metadata';
import { createTokenWithMetadata } from '~/lib/token-creation';
import { assertTokenPublicKeyString, isTokenPublicKeyString } from '~/lib/keeta-utils';
import { NetworkErrorHandler, retryNetworkOperation } from '~/lib/network-error-handler';
import { safeParseJson } from '~/lib/safe-json';
import ActionButton from './components/ActionButton';
import SkeletonCard from './components/SkeletonCard';
import BlockedAccounts from './BlockedAccounts';
import AddBlockedAccount from './AddBlockedAccount';
import ApprovedAccounts from './ApprovedAccounts';
import AddApprovedAccount from './AddApprovedAccount';
import Admins from './Admins';
import AddAdmin from './AddAdmin';
import {
  fetchTokenSupplyState,
  formatSupplyAmount,
  TokenSupplyState,
} from '~/lib/token-supply';
import { BurnTokensPage } from '~/popup/components/BurnTokensPage';
import { MintTokensPage } from '~/popup/components/MintTokensPage';
import { DistributeTokensPage } from '~/popup/components/DistributeTokensPage';
import { sanitizeUserInput } from '~/lib/ui-security';
import { createDistributionSubmissionSchema } from '~/lib/validation/distribution';
import { securityMonitor } from '~/lib/security-monitor';

const PROCESSING_AVATAR_URL = new URL('../../icons/animated2.mp4', import.meta.url).href;

// Animation is now handled by Dashboard


const toTokenAccount = (address: string): TokenAccount => {
  if (!isTokenPublicKeyString(address)) {
    throw new Error('Invalid token account address');
  }
  return assertTokenPublicKeyString(address);
};

const safeTokenAccount = (address?: string | null) => (
  address && isTokenPublicKeyString(address) ? toTokenAccount(address) : undefined
);


type DeveloperProps = {
  onBack: () => void;
  initialView?: DeveloperView;
  selectedToken?: TokenInfo | null;
  onNavigateToAddContact?: (prefillAddress?: string) => void;
};

const TokenIconDataSchema = z
  .object({
    type: z.enum(['letter', 'image']).optional(),
    letter: z.string().optional(),
    bgColor: z.string().optional(),
    textColor: z.string().optional(),
    shape: z.enum(['circle', 'square']).optional(),
    imageData: z.string().optional(),
  })
  .passthrough();

type TokenIconData = z.infer<typeof TokenIconDataSchema>;

const TokenCreationMetadataSchema = z
  .object({
    symbol: z.string(),
    decimalPlaces: z.string(),
    supply: z.string(),
    access: z.enum(['private', 'public']),
    name: z.string(),
    kis: z
      .object({
        version: z.literal('1.0'),
        icon: z.object({
          type: z.literal('image'),
          imageData: z.string(),
          format: z.literal('base64'),
          mimeType: z.string(),
        }),
      })
      .optional(),
    icon: TokenIconDataSchema.optional(),
  })
  .passthrough();

type TokenCreationMetadata = z.infer<typeof TokenCreationMetadataSchema>;

type PendingTokenCreation = {
  id: string;
  tokenInfo: {
    name: string;
    description: string;
    metadata: string;
    defaultPermission: string[];
  };
  adminAddress: string;
  createdAt: number;
};

type DeveloperView =
  | 'main'
  | 'create-token'
  | 'create-storage'
  | 'manage-storage'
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
  | 'past-distribution';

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
  'burn-tokens',
  'mint-tokens',
  'distribute-tokens',
  'past-distribution',
];

const Developer: React.FC<DeveloperProps> = ({ onBack, initialView = 'main', selectedToken: propSelectedToken, onNavigateToAddContact }) => {
  const { account, client, network } = useUserClient();
  const { unlockSession } = useKeeta(state => ({ unlockSession: state.unlockSession }), shallow);
  const mountedRef = useMountedRef();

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
    goTo: goToView,
  } = useSlidingPanels<DeveloperView>({
    initial: initialView,
    order: DEVELOPER_VIEW_ORDER,
    duration: VIEW_TRANSITION_DURATION,
  });

  const navigationStackRef = React.useRef<DeveloperView[]>([]);
  const [pendingTokenCreation, setPendingTokenCreation] = React.useState<PendingTokenCreation | null>(null);
  const [tokenCreationError, setTokenCreationError] = React.useState<string | null>(null);
  const [selectedToken, setSelectedToken] = React.useState<TokenInfo | null>(propSelectedToken || null);

  // Sync prop with internal state
  React.useEffect(() => {
    if (propSelectedToken) {
      setSelectedToken(propSelectedToken);
    }
  }, [propSelectedToken]);
  const [tokenState, setTokenState] = React.useState<{
    accessMode: 'public' | 'private';
    blockedAccounts: Array<{account: string, permissions: string[]}>;
    accountsWithAccess: Array<{account: string, permissions: string[]}>;
    supply?: TokenSupplyState;
  } | null>(null);
  const [tokenDetailDraft, setTokenDetailDraft] = React.useState<{ name: string; symbol: string }>({ name: '', symbol: '' });
  const [isSavingTokenDetails, setIsSavingTokenDetails] = React.useState(false);
  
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
      ? toTokenAccount(selectedTokenAddress)
      : undefined
  ), [selectedTokenAddress]);
  const isWalletAccessFeeEnabled = !!client && !!tokenAccount && typeof walletAccessMode === 'string';

  const { feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
    client: client ?? undefined,
    operation: 'setInfo',
    tokenAccount,
    accessMode: walletAccessMode,
    enabled: isWalletAccessFeeEnabled,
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
      const tokenAccount = toTokenAccount(token.address);

      // Get the token's current state with retry protection for transient errors
      const tokenInfo = await retryNetworkOperation(() => client.state({ account: tokenAccount }));

      const decimals = token.decimals ?? 0;
      const fieldType = token.fieldType ?? 'decimals';
      const totalSupply = tokenInfo.info?.supply ?? token.supply ?? 0n;
      const balances = tokenInfo.balances ?? [];

      let distributed = 0n;
      for (const balanceEntry of balances) {
        const principal = balanceEntry.token.publicKeyString.get();
        const amount = balanceEntry.balance ?? 0n;
        if (principal !== tokenAccount.publicKeyString.get()) {
          distributed += amount;
        }
      }

      const unallocated = totalSupply - distributed;
      const overviewSupply: TokenSupplyState = {
        total: totalSupply,
        distributed,
        unallocated,
        decimals,
        fieldType,
        history: [],
      };

      // Determine access mode based on default permissions
      const hasDefaultAccess = tokenInfo.info.defaultPermission?.base.flags?.includes('ACCESS');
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
        })(),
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
        adminCount,
      });

      setTokenState({
        accessMode,
        blockedAccounts,
        accountsWithAccess,
        supply: overviewSupply,
      });
      setSupplyState(overviewSupply);
      setAdminCount(adminCount);
      setAdminCountLoading(false);
      setApprovedAccountsCount(accountsWithAccess.length);
      setApprovedAccountsCountLoading(false);
    } catch (error) {
      const reason = NetworkErrorHandler.getUserFriendlyMessage(error);
      secureLogger.error('Failed to fetch token state', { reason });
      // Fallback to local state if blockchain fetch fails
      const fallbackTotal = token.supply ?? 0n;
      const fallbackDistributed = token.distributed ?? 0n;
      const fallbackDecimals = token.decimals ?? 0;
      const fallbackFieldType = token.fieldType ?? 'decimals';
      const fallbackSupply: TokenSupplyState = {
        total: fallbackTotal,
        distributed: fallbackDistributed,
        unallocated: fallbackTotal - fallbackDistributed,
        decimals: fallbackDecimals,
        fieldType: fallbackFieldType,
        history: [],
      };
      setTokenState({
        accessMode: token.accessMode || 'public',
        blockedAccounts: [],
        accountsWithAccess: [],
        supply: fallbackSupply,
      });
      setSupplyState(fallbackSupply);
      setAdminCount(0); // Fallback to 0 if we can't fetch
      setAdminCountLoading(false);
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
        previous.decimals !== supply.decimals ||
        previous.fieldType !== supply.fieldType;

      return hasChanged ? supply : previous;
    });
  }, [tokenState]);

  const [isSavingWalletAccess, setIsSavingWalletAccess] = React.useState(false);
  const [adminsReloadKey, setAdminsReloadKey] = React.useState(0);
  const [adminCount, setAdminCount] = React.useState(0);
  const [adminCountLoading, setAdminCountLoading] = React.useState(false);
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
    [account],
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
          symbol: selectedToken.ticker ?? selectedToken.symbol ?? '',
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
        },
      });
    },
    [activeView, goToView, selectedToken],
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
    [activeView, goToView],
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
        duration: 0,
      });
      return;
    }

    // Special case: Token operation pages -> Token Supply
    if (activeView === 'burn-tokens' || activeView === 'mint-tokens' || activeView === 'distribute-tokens') {
      navigateTo('token-supply', {
        skipHistory: true,
        duration: 0,
      });
      return;
    }

    // Special case: Token-related sub-views -> Token Detail
    if (activeView === 'wallet-access' || activeView === 'blocked-accounts' || activeView === 'approved-accounts' || activeView === 'admins') {
      navigateTo('token-detail', {
        skipHistory: true,
        direction: 'backward',
        duration: 0,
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
      secureLogger.error('Failed to load created tokens:', error);
      if (mountedRef.current && tokensRequestIdRef.current === requestId) {
        setTokensError('Failed to load created tokens');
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
        decimals: token.decimals || 8,
        fieldType: token.fieldType || 'decimals',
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
    [],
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
  const [tokenSymbol, setTokenSymbol] = React.useState('');
  const [tokenSupply, setTokenSupply] = React.useState('');
  const [tokenDecimals, setTokenDecimals] = React.useState('8');
  const [tokenAccess, setTokenAccess] = React.useState<'private' | 'public'>('public');
  const [uploadedImage, setUploadedImage] = React.useState<string | null>(null);
  const [tokenImageError, setTokenImageError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [errors, setErrors] = React.useState<{
    name?: string;
    symbol?: string;
    supply?: string;
    decimals?: string;
  }>({});


  const pendingTokenMetadata = React.useMemo<TokenCreationMetadata | null>(() => {
    if (!pendingTokenCreation?.tokenInfo?.metadata) {
      return null;
    }

    const parsed = safeParseJson(
      pendingTokenCreation.tokenInfo.metadata,
      TokenCreationMetadataSchema,
      'Developer.pendingTokenMetadata'
    );

    if (!parsed.success) {
      return null;
    }

    return parsed.data;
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


        if (!tokenSymbol.trim()) {
          setErrors({ symbol: "Token symbol is required." });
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
          setErrors({ decimals: "Token decimal places is required." });
          return;
        }

        const decimalsNumber = parseInt(tokenDecimals);
        
        if (isNaN(decimalsNumber) || decimalsNumber < 0 || decimalsNumber > 18) {
          setErrors({ decimals: "Token decimal places must be between 0 and 18." });
          return;
        }

        // Clear any previous errors
        setErrors({});

        // Convert the user-entered supply to base units by applying the decimals
        // If user enters "9" with 8 decimal places, they should get 9.00000000 tokens
        // This means we need to mint 900000000 raw units (9 * 10^8)
        const actualSupply = BigInt(tokenSupply) * (BigInt(10) ** BigInt(decimalsNumber));
        
        // Create metadata object with symbol and icon data
        const metadata: TokenCreationMetadata = {
          symbol: tokenSymbol,
          decimalPlaces: decimalsNumber.toString(), // Use decimalPlaces for proper token formatting
          supply: actualSupply.toString(), // Store the calculated supply amount
          access: tokenAccess,
          name: tokenName  // Also store name in metadata for consistency
        };
        
        

        // Attach icon metadata when available, ensuring it respects on-chain size limits
        if (uploadedImage) {
          try {
            // Extract raw base64 data (remove data:image/... prefix)
            const rawBase64 = uploadedImage.split(',')[1];
            if (rawBase64 && rawBase64.length > 0) {
              // Calculate the serialized KIS payload size
              const kisData = {
                version: "1.0",
                icon: {
                  type: 'image',
                  imageData: rawBase64,
                  format: 'base64',
                  mimeType: uploadedImage.split(';')[0].split(':')[1]
                }
              };

              const kisJson = JSON.stringify(kisData);
              const kisBase64Length = btoa(kisJson).length;
              const MAX_METADATA_SIZE = 5464; // Keeta network limit

              // Check against 5,464 character limit (Keeta network constraint)
              if (kisBase64Length <= MAX_METADATA_SIZE) {
                // Create a KIS structure that aligns with SDK expectations
                metadata.kis = {
                  version: "1.0",
                  icon: {
                    type: 'image',
                    imageData: rawBase64, // Pass raw base64, not full data URL
                    format: 'base64',
                    mimeType: uploadedImage.split(';')[0].split(':')[1]
                  }
                };
              } else {
                const percentage = Math.round((kisBase64Length / MAX_METADATA_SIZE) * 100);
                secureLogger.warn(`⚠️ Image too large for blockchain storage: ${kisBase64Length} > ${MAX_METADATA_SIZE} (${percentage}% of limit)`);
                secureLogger.warn('  Will create token with letter-based icon instead');
                // Don't add icon data to metadata if too large
              }
            }
          } catch (error) {
            secureLogger.warn('Failed to process image for metadata:', error);
            // Continue without image data if processing fails
          }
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
            const existingSymbol = (t.ticker || '').toString().toUpperCase();
            const existingName = getTokenDisplayName(t.metadata || '') || '';
            return (
              (tokenSymbol && existingSymbol === tokenSymbol.toUpperCase()) ||
              (tokenName && existingName === tokenName)
            );
          });

          if (hasDuplicate) {
            setErrors({ name: 'A token with the same name or symbol already exists.' });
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
      tokenSymbol,
      tokenSupply,
      tokenDecimals,
      tokenAccess,
      uploadedImage,
      client,
      mountedRef,
      navigateTo,
    ],
  );

  // Helper functions for comprehensive token creation
  const clearFieldError = (field: keyof typeof errors) => {
    if (errors[field]) {
      setErrors(prev => ({ ...prev, [field]: undefined }));
    }
  };

  // Handle image file upload
  const compressImage = async (file: File, maxWidth = 500, quality = 0.85): Promise<string> => {
    return new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        try {
          const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * ratio);
          canvas.height = Math.round(img.height * ratio);
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('Canvas context unavailable'));
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          // Prefer webp if supported, fallback to jpeg
          let dataUrl: string;
          try {
            dataUrl = canvas.toDataURL('image/webp', quality);
            if (!dataUrl || dataUrl.indexOf('data:') !== 0) throw new Error('webp failed');
          } catch {
            dataUrl = canvas.toDataURL('image/jpeg', quality);
          }
          resolve(dataUrl);
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Failed to load image for compression'));

      const reader = new FileReader();
      reader.onload = (e) => {
        const result = e.target?.result as string | ArrayBuffer | null;
        if (!result || typeof result !== 'string') return reject(new Error('Invalid file data'));
        img.src = result;
      };
      reader.onerror = () => reject(new Error('Failed to read file for compression'));
      reader.readAsDataURL(file);
    });
  };

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setTokenImageError(null);

    // Validate file type
    if (!file.type.startsWith('image/')) {
      secureLogger.warn("Please select an image file (PNG, JPG, GIF, etc.)");
      setTokenImageError('Please select an image file (PNG, JPG, GIF, etc.)');
      return;
    }

    // Try compressing the image with progressive fallbacks until under limit
    const MAX_METADATA_SIZE = 5464;
    const tryCompressions = [0.85, 0.7, 0.5, 0.35];
    const tryWidths = [500, 400, 300, 200];

    try {
      let compressedDataUrl: string | null = null;
      outer: for (const q of tryCompressions) {
        for (const w of tryWidths) {
          try {
            const candidate = await compressImage(file, w, q);
            // Compute KIS size
            const rawBase64 = candidate.split(',')[1] || '';
            const kisData = {
              version: '1.0',
              icon: {
                type: 'image',
                imageData: rawBase64,
                format: 'base64',
                mimeType: candidate.split(';')[0].split(':')[1]
              }
            };
            const kisJson = JSON.stringify(kisData);
            const kisBase64Length = btoa(kisJson).length;
            if (kisBase64Length <= MAX_METADATA_SIZE) {
              compressedDataUrl = candidate;
              break outer;
            }
            // else try next size/quality
          } catch {
            // ignore and try next
          }
        }
      }

      if (!compressedDataUrl) {
        // Could not compress under limit — fail early per requirement
        secureLogger.error('Image exceeds Keeta metadata size limit after compression attempts');
        setTokenImageError('Image too large to store on-chain; please use a smaller image.');
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }

      setUploadedImage(compressedDataUrl);
    } catch (error) {
      secureLogger.error('Failed to process uploaded image:', error);
      setTokenImageError('Failed to process uploaded image');
    }
  };

  // Remove uploaded image
  const removeImage = () => {
    setUploadedImage(null);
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
                    disabled
                    className="developer-button--disabled"
                    variant="surface"
                    size="compact"
                  >
                    <HardDrive size={16} />
                    <span>Create storage</span>
                  </Button>
                </div>

                {/* Manage Storage */}
                <div className="developer-action-section">
                  <Button
                    type="button"
                    disabled
                    className="developer-button--disabled"
                    variant="surface"
                    size="compact"
                  >
                    <Wrench size={16} />
                    <span>Manage storage</span>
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
        <div className="token-form-layout">
          <div className="unified-page-header token-form-header">
            <h1>Create Token</h1>
          </div>

          <div className="token-form-body">
            <form
              id={formId}
              className="developer-form token-form"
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

                  {/* KIS Data Size Indicator */}
                  {uploadedImage && (
                    <div className="token-kis-card" role="status" aria-live="polite">
                      {(() => {
                        // Calculate the serialized KIS payload size
                        const rawBase64Data = uploadedImage.split(',')[1];
                        const kisData = {
                          version: '1.0',
                          icon: {
                            type: 'image',
                            imageData: rawBase64Data,
                            format: 'base64',
                            mimeType: uploadedImage.split(';')[0].split(':')[1]
                          }
                        };
                        const kisJson = JSON.stringify(kisData);
                        const kisBase64Length = btoa(kisJson).length;
                        const isOverLimit = kisBase64Length > 5464;
                        const percentage = Math.round((kisBase64Length / 5464) * 100);

                        return (
                          <div className="token-kis-stack">
                            <div className="token-kis-row">
                              <span className="token-kis-label">Blockchain Data Size</span>
                              <span className={`token-kis-value ${isOverLimit ? 'token-kis-value--error' : 'token-kis-value--success'}`}>
                                {kisBase64Length.toLocaleString()} / 5,464 chars ({percentage}%)
                              </span>
                            </div>

                            {/* Progress bar */}
                            <div className="token-kis-progress" aria-hidden="true">
                              <progress
                                className={`token-kis-progress-bar ${isOverLimit ? 'token-kis-progress-bar--error' : 'token-kis-progress-bar--success'}`}
                                value={Math.min(kisBase64Length, 5464)}
                                max={5464}
                                aria-valuemin={0}
                                aria-valuemax={5464}
                                aria-valuenow={kisBase64Length}
                              />
                            </div>

                            {isOverLimit && (
                              <div className="token-kis-helper token-kis-helper--error">
                                <span className="token-kis-helper-icon" aria-hidden="true">⚠️</span>
                                <span>
                                  <strong>Warning:</strong> Image exceeds the metadata limit. Try a smaller image or PNG format with compression.
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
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

                {/* Token Symbol */}
                <div className="token-field-section">
                  <div className={`token-input-wrapper ${errors.symbol ? 'input-error' : ''}`}>
                    <span className="token-field-label">Token Symbol:</span>
                    <Input
                      value={tokenSymbol}
                      onChange={(e) => {
                        const upperValue = e.target.value.toUpperCase();
                        // Restrict input to uppercase alphanumeric characters for compatibility
                        const filteredValue = upperValue.replace(/[^A-Z0-9]/g, '');
                        setTokenSymbol(filteredValue);
                        clearFieldError('symbol');
                      }}
                      onBlur={() => {
                        // Re-run sanitization on blur to catch pasted characters
                        const filteredValue = tokenSymbol.replace(/[^A-Z0-9]/g, '');
                        if (filteredValue !== tokenSymbol) {
                          setTokenSymbol(filteredValue);
                        }
                      }}
                      maxLength={4}
                      disabled={tokenLoading}
                      placeholder="DEMO"
                      className={`token-input ${errors.symbol ? 'input-error-text' : ''}`}
                    />
                  </div>
                  {errors.symbol && (
                    <p className="field-error">{errors.symbol}</p>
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
                  <div className={`token-input-wrapper ${errors.decimals ? 'input-error' : ''}`}>
                    <span className="token-field-label">Decimal Places:</span>
                    <input
                      type="number"
                      value={tokenDecimals}
                      onChange={(e) => {
                        setTokenDecimals(e.target.value);
                        clearFieldError('decimals');
                      }}
                      disabled={tokenLoading}
                      placeholder="Number of decimal places (e.g., 8 for 0.00000001)"
                      className={`token-input ${errors.decimals ? 'input-error-text' : ''}`}
                    />
                  </div>
                  {errors.decimals && (
                    <p className="field-error">{errors.decimals}</p>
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
                      size="compact"
                    >
                      Private
                    </Button>
                    <Button
                      type="button"
                      onClick={() => setTokenAccess('public')}
                      disabled={tokenLoading}
                      className={`toggle-button ${tokenAccess === 'public' ? 'toggle-active' : 'toggle-inactive'}`}
                      variant="surface"
                      size="compact"
                    >
                      Public
                    </Button>
                  </div>
                </div>
              </div>
            </form>
          </div>

          <div className="pinned-actions token-form-actions">
            <ActionButton
              type="submit"
              form={formId}
              label={tokenLoading ? 'Creating...' : 'Create token'}
              icon={tokenLoading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              variant="primary"
              fullWidth
              disabled={tokenLoading || !adminAddress || !tokenName || !tokenSymbol || !tokenSupply}
            />
          </div>

          {/* Scroll hint arrow */}
          {showScrollHint && (
            <div className="scroll-hint-arrow">
              <ChevronDown size={20} />
            </div>
          )}
        </div>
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


    return (
      <div className="contacts-content developer-content">
        <div className="unified-page-header">
          <h1>{selectedToken.name}</h1>
          <p>{selectedToken.ticker} • Token Overview</p>
        </div>
        <div className="token-detail-container">

          {/* Access Control */}
          <div className="token-detail-section-header">
            <h3>Access Control</h3>
            <Button 
              className="token-detail-edit-btn" 
              title="Edit access control settings"
              onClick={() => navigateTo('wallet-access')}
              variant="surface"
              size="compact"
            >
              <ArrowRight size={14} />
            </Button>
          </div>
          <div className="token-detail-section-content">
            <span className="token-detail-access-status">
              {tokenState?.accessMode === 'private' ? 'Restricted' : 'No restrictions'}
            </span>
          </div>
          
          <div className="token-detail-divider"></div>

          {/* Dynamic Access Management */}
          {tokenState?.accessMode === 'private' ? (
            /* Approved Accounts - for Private Mode */
            <>
              <div className="token-detail-section-header">
                <h3>Approved Accounts</h3>
                <Button 
                  className="token-detail-edit-btn" 
                  title="Edit approved accounts"
                  onClick={() => navigateTo('approved-accounts')}
                  variant="surface"
                  size="compact"
                >
                  <ArrowRight size={14} />
                </Button>
              </div>
              <div className="token-detail-section-content">
                <span className="token-detail-access-status">
                  {approvedAccountsCountLoading ? (
                    <div className="token-detail-loading">
                      <Loader2 size={14} className="animate-spin" />
                      <span>Loading approved accounts...</span>
                    </div>
                  ) : (
                    `${approvedAccountsCount} Approved`
                  )}
                </span>
              </div>
            </>
          ) : (
            /* Blocked Accounts - for Public Mode */
            <>
              <div className="token-detail-section-header">
                <h3>Blocked Accounts</h3>
                <Button 
                  className="token-detail-edit-btn" 
                  title="Edit blocked accounts"
                  onClick={() => navigateTo('blocked-accounts')}
                  variant="surface"
                  size="compact"
                >
                  <ArrowRight size={14} />
                </Button>
              </div>
              <div className="token-detail-section-content">
                <span className="token-detail-access-status">
                  {tokenState?.blockedAccounts.length || 0} Blocked
                </span>
              </div>
            </>
          )}
          
          <div className="token-detail-divider"></div>

          {/* Supply Section */}
            <div className="token-detail-section-header">
              <h3>Supply</h3>
            <Button
              className="token-detail-edit-btn"
              title="View supply details"
              type="button"
              onClick={() => navigateTo('token-supply', {
                skipHistory: true,
                duration: VIEW_TRANSITION_DURATION,
              })}
              variant="surface"
              size="compact"
            >
              <ArrowRight size={14} />
            </Button>
            </div>
          <div className="token-detail-section-content">
            <div className="token-detail-supply">
              {(() => {
                const supplySnapshot = tokenState?.supply ?? supplyState;
                if (!supplySnapshot) {
                  const supplyValue = selectedToken.supply ?? 0n;
                  const decimals = selectedToken.decimals ?? 0;
                  const distributedValue = selectedToken.distributed ?? 0n;
                  const unallocatedValue = supplyValue - distributedValue;
                  
                  const formattedTotal = (Number(supplyValue) / Math.pow(10, decimals || 0)).toLocaleString();
                  const formattedDistributed = (Number(distributedValue) / Math.pow(10, decimals || 0)).toLocaleString();
                  const formattedUnallocated = (Number(unallocatedValue) / Math.pow(10, decimals || 0)).toLocaleString();
                  
                  const distributedPercent = supplyValue > 0n
                    ? `${Math.round(Number(distributedValue * 100n / supplyValue))}%`
                    : '0%';
                  const unallocatedPercent = supplyValue > 0n
                    ? `${Math.round(Number(unallocatedValue * 100n / supplyValue))}%`
                    : '0%';

                  return (
                    <>
                      <div className="token-detail-supply-row">
                        <span className="token-detail-supply-label">Total:</span>
                        <span className="token-detail-supply-value">{formattedTotal}</span>
                      </div>
                      <div className="token-detail-supply-row">
                        <span className="token-detail-supply-label">Distributed:</span>
                        <span className="token-detail-supply-value">{formattedDistributed} ({distributedPercent})</span>
                      </div>
                      <div className="token-detail-supply-row">
                        <span className="token-detail-supply-label">Unallocated:</span>
                        <span className="token-detail-supply-value">{formattedUnallocated} ({unallocatedPercent})</span>
                      </div>
                    </>
                  );
                }

                const formattedTotal = formatSupplyAmount(
                  supplySnapshot.total,
                  supplySnapshot.decimals,
                  supplySnapshot.fieldType,
                );
                const formattedDistributed = formatSupplyAmount(
                  supplySnapshot.distributed,
                  supplySnapshot.decimals,
                  supplySnapshot.fieldType,
                );
                const formattedUnallocated = formatSupplyAmount(
                  supplySnapshot.unallocated,
                  supplySnapshot.decimals,
                  supplySnapshot.fieldType,
                );
                
                const distributedPercent = supplySnapshot.total > 0n
                  ? `${Number((supplySnapshot.distributed * 10000n) / supplySnapshot.total) / 100}%`
                  : '0%';
                const unallocatedPercent = supplySnapshot.total > 0n
                  ? `${Number((supplySnapshot.unallocated * 10000n) / supplySnapshot.total) / 100}%`
                  : '0%';

                return (
                  <>
                    <div className="token-detail-supply-row">
                      <span className="token-detail-supply-label">Total:</span>
                      <span className="token-detail-supply-value">{formattedTotal}</span>
                    </div>
                    <div className="token-detail-supply-row">
                      <span className="token-detail-supply-label">Distributed:</span>
                      <span className="token-detail-supply-value">{formattedDistributed} ({distributedPercent})</span>
                    </div>
                    <div className="token-detail-supply-row">
                      <span className="token-detail-supply-label">Unallocated:</span>
                      <span className="token-detail-supply-value">{formattedUnallocated} ({unallocatedPercent})</span>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
          
          <div className="token-detail-divider"></div>

          {/* Admins Section */}
          <div className="token-detail-section-header">
            <h3>Admins</h3>
            <Button 
              className="token-detail-edit-btn" 
              title="Edit admins"
              onClick={() => navigateTo('admins', {
                skipHistory: true,
                duration: VIEW_TRANSITION_DURATION,
              })}
              variant="surface"
              size="compact"
            >
              <ArrowRight size={14} />
            </Button>
          </div>
          <div className="token-detail-section-content">
            <div className="token-detail-admins">
              {adminCountLoading ? (
                <div className="token-detail-loading">
                  <Loader2 size={14} className="animate-spin" />
                  <span>Loading admins...</span>
                </div>
              ) : (
                `${adminCount} Admin${adminCount !== 1 ? 's' : ''}`
              )}
            </div>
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
        const tokenAccount = toTokenAccount(selectedToken.address);
        const decimals = selectedToken.decimals ?? 0;
        const fieldType = selectedToken.fieldType ?? 'decimals';

        if (!withHistory) {
          const state = await client.state({ account: tokenAccount });
          const totalSupply = state.info?.supply ?? selectedToken.supply ?? 0n;
          const balances = state.balances ?? [];

          let distributed = 0n;
          for (const balanceEntry of balances) {
            const principal = balanceEntry.token.publicKeyString.get();
            const amount = balanceEntry.balance ?? 0n;
            if (principal !== tokenAccount.publicKeyString.get()) {
              distributed += amount;
            }
          }

          const unallocated = totalSupply - distributed;
          const previousHistory = supplyStateRef.current?.history ?? [];

          const quickState: TokenSupplyState = {
            total: totalSupply,
            distributed,
            unallocated,
            decimals,
            fieldType,
            history: previousHistory,
          };

          setSupplyState(quickState);
          setTokenState((prev) => (prev ? { ...prev, supply: quickState } : prev));
        } else {
          const state = await fetchTokenSupplyState(client, tokenAccount, decimals, fieldType);
          secureLogger.debug('Refreshed supply state after operation', {
            total: state.total.toString(),
            distributed: state.distributed.toString(),
            unallocated: state.unallocated.toString(),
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
    [client, selectedToken],
  );

  const handleMintTokens = React.useCallback(() => {
    navigateTo('mint-tokens', {
      skipHistory: true,
      duration: 0,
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
        clientReady: !!client,
      });

      const tokenAccount = toTokenAccount(selectedToken.address);
      secureLogger.debug('Derived token account for mint operation', {
        tokenAccount: tokenAccount.publicKeyString.get(),
      });

      const builder = client.initBuilder();

      // CRITICAL: Update accounts context to establish proper permission checks
      const signerAccount = client.signer ?? undefined;
      builder.updateAccounts({
        account: tokenAccount,
        ...(signerAccount ? { signer: signerAccount } : {}),
      });

      builder.modifyTokenSupply(amount, { account: tokenAccount });
      secureLogger.debug('Publishing mint transaction');

      await client.publishBuilder(builder);
      secureLogger.info('Mint operation completed successfully');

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
      
      alert(`Mint failed: ${errorMessage}`);
    } finally {
      setIsRefreshingSupply(false);
    }
  }, [client, selectedToken, refreshSupplyState, network]);

  const handleBurnTokens = React.useCallback(() => {
    // Log current network status before navigating
    secureLogger.debug('Current network status before burn operation', {
      network,
      clientReady: !!client,
      accountReady: !!account,
    });
    navigateTo('burn-tokens', {
      skipHistory: true,
      duration: 0,
    });
  }, [navigateTo, network, client, account]);

  const handleBurnConfirm = React.useCallback(async (amount: bigint) => {
    if (!client || !selectedToken) return;

    try {
      setIsRefreshingSupply(true);
      secureLogger.info('Starting burn operation', {
        tokenAddress: selectedToken.address,
        amount: amount.toString(),
        network,
        clientReady: !!client,
      });

      const tokenAccount = toTokenAccount(selectedToken.address);
      secureLogger.debug('Derived token account for burn operation', {
        tokenAccount: tokenAccount.publicKeyString.get(),
      });

      const builder = client.initBuilder();

      // CRITICAL: Update accounts context to establish proper permission checks
      const signerAccount = client.signer ?? undefined;
      builder.updateAccounts({
        account: tokenAccount,
        ...(signerAccount ? { signer: signerAccount } : {}),
      });

      builder.modifyTokenSupply(-amount, { account: tokenAccount });
      secureLogger.debug('Publishing burn transaction');

      await client.publishBuilder(builder);
      secureLogger.info('Burn operation completed successfully');

      await refreshSupplyState({ withHistory: true });
    } catch (error) {
      secureLogger.error('Failed to burn tokens', error);
      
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
      
      alert(`Burn failed: ${errorMessage}`);
    } finally {
      setIsRefreshingSupply(false);
    }
  }, [client, selectedToken, refreshSupplyState, network]);

  const handleDistributeTokens = React.useCallback(() => {
    navigateTo('distribute-tokens', {
      skipHistory: true,
      duration: 0,
    });
  }, [navigateTo]);

  const handlePastDistribution = React.useCallback(() => {
    if (!supplyStateRef.current?.history || supplyStateRef.current.history.length === 0) {
      void refreshSupplyState({ withHistory: true });
    }
    navigateTo('past-distribution', { duration: 0 });
  }, [navigateTo, refreshSupplyState]);

  const handleDistributeConfirm = React.useCallback(async (recipient: string, amount: bigint) => {
    if (!client || !selectedToken) return;

    const supplyState = supplyStateRef.current;
    const decimals = supplyState?.decimals ?? selectedToken.decimals ?? 8;
    const fieldType = supplyState?.fieldType ?? 'decimals';
    const maxAmount = supplyState?.unallocated;
    const sanitizedRecipient = sanitizeUserInput(recipient, { mode: 'address', maxLength: 128 }).trim();

    if (sanitizedRecipient !== recipient) {
      securityMonitor.logEvent('unauthorized_access', 'medium', 'Distribution recipient normalized before confirmation', {
        context: 'developer.distribute',
      });
    }

    const submissionSchema = createDistributionSubmissionSchema({
      maxAmount,
      formatMaxAmount: (value) => formatSupplyAmount(value, decimals, fieldType),
      maxAmountMessage: (formatted) => `Amount cannot exceed ${formatted} ${selectedToken.ticker ?? 'tokens'}`,
      addressValidator: (value) => {
        KeetaNet.lib.Account.fromPublicKeyString(value);
      },
    });

    const validationResult = submissionSchema.safeParse({ recipient: sanitizedRecipient, amount });

    if (!validationResult.success) {
      const firstIssue = validationResult.error.issues[0];
      const message = firstIssue?.message ?? 'Invalid distribution parameters';
      securityMonitor.logEvent('unauthorized_access', 'high', 'Distribution validation failed before publishing', {
        context: 'developer.distribute',
        message,
      });
      throw new Error(message);
    }

    const { recipient: validatedRecipient, amount: validatedAmount } = validationResult.data;

    try {
      setIsRefreshingSupply(true);
      secureLogger.info('Starting distribution operation', {
        tokenAddress: selectedToken.address,
        recipient: validatedRecipient,
        amount: validatedAmount.toString(),
        network,
        clientReady: !!client,
      });

      const recipientAccount = await KeetaNet.lib.Account.fromPublicKeyString(validatedRecipient);
      const tokenAccount = toTokenAccount(selectedToken.address);
      secureLogger.debug('Prepared accounts for distribution', {
        tokenAccount: tokenAccount.publicKeyString.get(),
        recipientAccount: recipientAccount.publicKeyString.get(),
      });

      const builder = client.initBuilder();

      // CRITICAL: Update accounts context to establish proper permission checks
      // The operation must be performed on the token account, not the signer account
      const signerAccount = client.signer ?? undefined;
      builder.updateAccounts({
        account: tokenAccount,
        ...(signerAccount ? { signer: signerAccount } : {}),
      });

      // Distribute tokens from unallocated supply to recipient
      // This sends tokens from the token account to the recipient
      builder.send(recipientAccount, validatedAmount, tokenAccount);
      secureLogger.debug('Publishing distribution transaction');

      await client.publishBuilder(builder);
      secureLogger.info('Distribution operation completed successfully');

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
      
      alert(`Distribution failed: ${errorMessage}`);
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
                    ? formatSupplyAmount(viewSupply.total, viewSupply.decimals, viewSupply.fieldType)
                    : '—'}
                </span>
              </div>
              <div className="token-supply-summary-divider"></div>
              <div className="token-supply-summary-subrow">
                <span className="token-supply-summary-sub-label">Distributed</span>
                <span className="token-supply-summary-sub-value">
                  {viewSupply
                    ? (() => {
                        const formattedDistributed = formatSupplyAmount(viewSupply.distributed, viewSupply.decimals, viewSupply.fieldType);
                        const distributedPercent = viewSupply.total > 0n
                          ? `${Number((viewSupply.distributed * 10000n) / viewSupply.total) / 100}%`
                          : '0%';
                        return `${formattedDistributed} (${distributedPercent})`;
                      })()
                    : '—'}
                </span>
              </div>
              <div className="token-supply-summary-subrow">
                <span className="token-supply-summary-sub-label">Unallocated</span>
                <span className="token-supply-summary-sub-value">
                  {viewSupply
                    ? (() => {
                        const formattedUnallocated = formatSupplyAmount(viewSupply.unallocated, viewSupply.decimals, viewSupply.fieldType);
                        const unallocatedPercent = viewSupply.total > 0n
                          ? `${Number((viewSupply.unallocated * 10000n) / viewSupply.total) / 100}%`
                          : '0%';
                        return `${formattedUnallocated} (${unallocatedPercent})`;
                      })()
                    : '—'}
                </span>
              </div>
            </div>
          </div>

          <div className="token-supply-actions">
            <ActionButton
              type="button"
              label="Burn Tokens"
              icon={<Flame size={16} />}
              variant="surface"
              onClick={handleBurnTokens}
              disabled={isRefreshingSupply}
            />
            <ActionButton
              type="button"
              label="Mint Tokens"
              icon={<Plus size={16} />}
              variant="surface"
              onClick={handleMintTokens}
              disabled={isRefreshingSupply}
            />
            <ActionButton
              type="button"
              label="Distribute Tokens"
              icon={<Send size={16} />}
              variant="surface"
              onClick={handleDistributeTokens}
              disabled={isRefreshingSupply}
            />
            <ActionButton
              type="button"
              label="Past Distribution"
              icon={<Activity size={16} />}
              variant="surface"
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
        <div className="contacts-content developer-content">
          <div className="unified-page-header">
            <h1>Token Not Found</h1>
            <p>Selected token could not be found</p>
          </div>
        </div>
      );
    }

    return (
      <div className="contacts-content developer-content developer-content--token-detail-edit">
        <div className="token-detail-edit-layout">
          <div className="unified-page-header token-detail-edit-header">
            <h1>Token Details</h1>
            <p>Edit the basic token information visible to users</p>
          </div>

          <div className="token-detail-edit-body">
            <form className="token-detail-form token-detail-edit-form">
              <div className="token-detail-form-fields">
                <div className="token-detail-form-group">
                  <label className="token-detail-form-label" htmlFor="tokenDetailName">
                    Token Name
                  </label>
                  <input
                    id="tokenDetailName"
                    className="token-detail-input"
                    type="text"
                    placeholder={selectedToken.name || 'Enter token name'}
                    value={tokenDetailDraft.name}
                    onChange={(event) => {
                      setTokenDetailDraft((prev) => ({ ...prev, name: event.target.value }));
                    }}
                  />
                </div>

                <div className="token-detail-form-group">
                  <label className="token-detail-form-label" htmlFor="tokenDetailSymbol">
                    Token Symbol
                    <span className="token-detail-input-hint">4 letters maximum</span>
                  </label>
                  <input
                    id="tokenDetailSymbol"
                    className="token-detail-input"
                    type="text"
                    placeholder={selectedToken.ticker || 'Enter symbol'}
                    value={tokenDetailDraft.symbol}
                    onChange={(event) => {
                      const value = event.target.value.toUpperCase();
                      setTokenDetailDraft((prev) => ({ ...prev, symbol: value }));
                    }}
                    maxLength={4}
                  />
                </div>

              </div>
            </form>
          </div>

          <div className="token-detail-edit-actions pinned-actions">
            <div className="operation-fee-row">
              <span className="operation-fee-label">Operation Fee:</span>
              <span className="operation-fee-value">
                {!isFeeEnabled
                  ? 'Add details to see fee'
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
                const trimmedSymbol = tokenDetailDraft.symbol.trim().toUpperCase();

                try {
                  setIsSavingTokenDetails(true);

                  if (!client) {
                    throw new Error('Wallet session is locked. Please unlock to continue.');
                  }

                  // First check permissions before attempting to update
                  if (!adminAddress) {
                    throw new Error('Admin address is required to update token information.');
                  }

                  const tokenAccount = toTokenAccount(selectedToken.address);
                  const permissionCheck = await getTokenPermissionSummary({
                    client,
                    tokenAccount,
                    accountAddress: adminAddress,
                  });

                  if (!permissionCheck.hasPermissions) {
                    throw new Error(`You don't have permission to edit this token. ${permissionCheck.error ?? ''}`.trim());
                  }

                  if (!permissionCheck.isOwner && !permissionCheck.isAdmin && !permissionCheck.canUpdateInfo) {
                    throw new Error(
                      `You need OWNER, ADMIN, or UPDATE_INFO permissions to edit this token. Current permissions: ${permissionCheck.permissions.join(', ')}`,
                    );
                  }

                  await updateTokenInfoHelper({
                    client,
                    tokenAccount,
                    adminAddress,
                    name: trimmedName || selectedToken.name,
                    symbol: trimmedSymbol || selectedToken.ticker || '',
                  });

                  // Reflect in local UI state after successful publish
                  setSelectedToken({
                    ...selectedToken,
                    name: trimmedName || selectedToken.name,
                    ticker: trimmedSymbol || selectedToken.ticker,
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
          </div>
        </div>
      </div>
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
                <span className="send-review-label">Symbol</span>
                <span className="send-review-value">{pendingTokenMetadata?.symbol ?? ''}</span>
              </div>
            </div>
            {/* Row 2: Supply and Decimals */}
            <div className="send-review-grid-row">
              <div className="send-review-grid-item">
                <span className="send-review-label">Supply</span>
                <span className="send-review-value">
                  {pendingTokenMetadata ? (() => {
                    const rawSupply = BigInt(pendingTokenMetadata.supply || '0');
                    const decimalPlaces = Number.parseInt(pendingTokenMetadata.decimalPlaces || '0', 10);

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
                <span className="send-review-value">{pendingTokenMetadata ? (pendingTokenMetadata.access === 'public' ? 'PUBLIC' : 'PRIVATE') : ''}</span>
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
            To change this, click{' '}
            <Button
              type="button"
              className="send-settings-link"
              onClick={() => {/* TODO: Navigate to settings */}}
              variant="surface"
              size="compact"
            >
              Settings
            </Button>{' '}
            in the main menu.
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
    return (
      <div className="contacts-content developer-content developer-content--token-form developer-content--wallet-access token-form-page">
        <div className="token-form-layout">
          <div className="unified-page-header token-form-header">
            <h1>Public Access</h1>
            <p>Configure who can access and use this token</p>
          </div>

          <div className="token-form-body">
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
          </div>

          <div className="pinned-actions token-form-actions">
            <div className="operation-fee-row">
              <span className="operation-fee-label">Operation Fee:</span>
              <span className="operation-fee-value">
                {!isFeeEnabled
                  ? 'Add details to see fee'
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
                  tokenAddress: selectedToken.address,
                });
                
                // Get the token account
                const tokenAccount = toTokenAccount(selectedToken.address);
                
                // Set the token access using our SDK function
                const transactionHash = await setTokenAccessSDK(client, tokenAccount, walletAccessMode);
                
                secureLogger.info('Wallet access saved successfully', { transactionHash });
                
                // Update the selected token's access mode in local state
                setSelectedToken({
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
        </div>
      </div>
    </div>
  );
  };

  // Render blocked accounts view
  const renderBlockedAccountsView = () => {
    const tokenAccount = safeTokenAccount(selectedToken?.address);
    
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
    const tokenAccount = safeTokenAccount(selectedToken?.address);
    
    return (
      <Admins
        onAddAdmin={() => navigateTo('add-admin')}
        userClient={client || undefined}
        tokenAccount={tokenAccount}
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

  // Render add admin view
  const renderAddAdminView = () => {
    const tokenAccount = safeTokenAccount(selectedToken?.address);
    
    return (
      <AddAdmin
        onClose={() =>
          navigateTo('admins', {
            skipHistory: true,
            duration: VIEW_TRANSITION_DURATION,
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
    const tokenAccount = safeTokenAccount(selectedToken?.address);
    
    return (
      <AddBlockedAccount
        onComplete={() => {
          // Refresh token state when account is added
          if (selectedToken) {
            fetchTokenState(selectedToken);
          }
          navigateBack();
        }}
        userClient={client || undefined}
        tokenAccount={tokenAccount}
      />
    );
  };

  // Render approved accounts view
  const renderApprovedAccountsView = () => {
    const tokenAccount = safeTokenAccount(selectedToken?.address);
    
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
    const tokenAccount = safeTokenAccount(selectedToken?.address);
    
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
        userClient={client || undefined}
        tokenAccount={tokenAccount}
      />
    );
  };

  const renderBurnTokensView = () => {
    if (!selectedToken || !supplyState) return null;

    return (
      <BurnTokensPage
        selectedToken={selectedToken}
        supplyState={supplyState}
        client={client ?? undefined}
        onBack={() =>
          navigateTo('token-supply', {
            skipHistory: true,
            duration: 0,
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
            duration: 0,
          })
        }
        onConfirm={handleMintConfirm}
      />
    );
  };

  const renderDistributeTokensView = () => {
    if (!selectedToken || !supplyState) return null;

    return (
      <DistributeTokensPage
        selectedToken={selectedToken}
        supplyState={supplyState}
        client={client ?? undefined}
        onBack={() =>
          navigateTo('token-supply', {
            skipHistory: true,
            duration: 0,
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
      <div className="developer-container">
        {/* Content */}
        <div className="contacts-content developer-content">
          <div className="unified-page-header">
            <h1>Past Distribution</h1>
            <p>View the history of token distributions and supply activities</p>
          </div>
          
            <div className="unified-section-header">
              <h3>Distribution History</h3>
              <Button
                type="button"
                className="contacts-add-text"
                onClick={() => refreshSupplyState({ withHistory: true })}
                disabled={isRefreshingSupply}
                variant="surface"
                size="compact"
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
                        {entry.formattedAmount} {selectedToken.symbol || selectedToken.ticker}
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
        </div>
      </div>
    );
  }, [selectedToken, supplyState, tokenState, isRefreshingSupply, refreshSupplyState]);

  const renderView = (view: DeveloperView): React.ReactNode => {
    switch (view) {
      case 'main':
        return renderMainView();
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

      const supply = BigInt(metadata.supply || '0');
      const decimals = Number.parseInt(metadata.decimalPlaces || '8', 10); // Default to 8 if not specified
      const validDecimals = Number.isNaN(decimals) ? 8 : decimals; // Ensure we have a valid number


      // Extract icon data from KIS structure for SDK
      let iconData: TokenIconData | undefined;
      if (metadata.kis && metadata.kis.icon) {
        // Convert KIS structure to SDK format
        iconData = {
          type: 'image',
          imageData: `data:${metadata.kis.icon.mimeType};base64,${metadata.kis.icon.imageData}`
        };
      } else if (metadata.icon) {
        // Legacy format support
        iconData = metadata.icon;
      } else {
        // No icon data available
      }
      
      // Call createToken with direct parameters (matching working dApp signature)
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
        symbol: metadata.symbol,
        decimals: validDecimals,
        accessMode: metadata.access,
        icon: iconData,
        kisMetadata: metadata.kis,
      });
      
      if (mountedRef.current) {
        setTokenResult(result);
        
        // Clear the pending token creation data from storage
        await chrome.storage.local.remove(`pendingTokenCreation_${pendingTokenCreation.id}`);
        
        // Trigger activity refresh by sending a message to the background script
        // This will cause the activity page to refresh when the user navigates to it
        void sendRuntimeMessage({ type: 'TOKEN_CREATED', tokenAddress: result }).catch((error) => {
          if (import.meta.env.DEV) {
            secureLogger.warn('Developer: failed to broadcast token creation event', error);
          }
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

  return (
    <div className="developer-page contacts-page">
      <div className={`contacts-navbar developer-navbar ${activeView === 'token-creation-processing' ? 'developer-navbar--processing' : ''} ${activeView === 'token-creation-result' ? 'developer-navbar--result' : ''}`}>
        <div className="contacts-navbar-left">
          {activeView !== 'token-creation-processing' && activeView !== 'token-creation-result' && (
            <Button type="button" className="back-chip" onClick={handleBackButtonClick} variant="ghost" size="compact">
              <ArrowLeft size={14} />
              <span>Back</span>
            </Button>
          )}
        </div>
        <div className="contacts-navbar-center" />
        <div className="contacts-navbar-right">
          <div className="contacts-navbar-title developer-navbar-title">
            {activeView === 'main' && (
              <>
                <Code2 size={16} />
                <span>Developer tools</span>
              </>
            )}
            {activeView === 'review-token-creation' && (
              <>
                <ShieldCheck size={16} />
                <span>Review Token Creation</span>
              </>
            )}
            {activeView === 'token-creation-password' && (
              <>
                <LockKeyhole size={16} />
                <span>Confirm Transaction</span>
              </>
            )}
            {activeView === 'token-creation-processing' && (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>Processing</span>
              </>
            )}
            {activeView === 'token-creation-result' && (
              <>
                <CheckCircle size={16} />
                <span>Transaction Complete</span>
              </>
            )}
            {activeView === 'create-storage' && (
              <>
                <HardDrive size={16} />
                <span>Create Storage</span>
              </>
            )}
            {activeView === 'manage-storage' && (
              <>
                <Wrench size={16} />
                <span>Manage Storage</span>
              </>
            )}
            {activeView === 'token-detail' && (
              <>
                <Settings size={16} />
                <span>Token Overview</span>
              </>
            )}
            {activeView === 'token-detail-edit' && (
              <>
                <Settings size={16} />
                <span>Token Details</span>
              </>
            )}
            {activeView === 'token-supply' && (
              <>
                <Settings size={16} />
                <span>Token Supply</span>
              </>
            )}
            {activeView === 'mint-tokens' && (
              <>
                <Plus size={16} />
                <span>Mint Tokens</span>
              </>
            )}
            {activeView === 'distribute-tokens' && (
              <>
                <Send size={16} />
                <span>Distribute Tokens</span>
              </>
            )}
            {activeView === 'past-distribution' && (
              <>
                <Activity size={16} />
                <span>Past Distribution</span>
              </>
            )}
            {activeView === 'burn-tokens' && (
              <>
                <Flame size={16} />
                <span>Burn Tokens</span>
              </>
            )}
            {activeView === 'wallet-access' && (
              <>
                <Globe2 size={16} />
                <span>Access Control</span>
              </>
            )}
            {activeView === 'blocked-accounts' && (
              <>
                <UserX size={16} />
                <span>Blocked Accounts</span>
              </>
            )}
            {activeView === 'admins' && (
              <>
                <Shield size={16} />
                <span>Admins</span>
              </>
            )}
            {activeView === 'add-admin' && (
              <>
                <Plus size={16} />
                <span>Add Admin</span>
              </>
            )}
            {activeView === 'add-blocked-account' && (
              <>
                <UserX size={16} />
                <span>Add Blocked Account</span>
              </>
            )}
            {activeView === 'approved-accounts' && (
              <>
                <CheckCircle size={16} />
                <span>Approved Accounts</span>
              </>
            )}
            {activeView === 'add-approved-account' && (
              <>
                <CheckCircle size={16} />
                <span>Add Approved Account</span>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="developer-content">
        <div className={stageClasses.join(' ')} data-direction={viewDirection}>
          <div className="developer-panel developer-panel--current sliding-panel sliding-panel--current">
            {renderView(activeView)}
          </div>
          {isViewAnimating && previousView ? (
            <div className="developer-panel developer-panel--previous sliding-panel sliding-panel--previous">
              {renderView(previousView)}
            </div>
          ) : null}
        </div>
      </div>

    </div>
  );
};

export default Developer;
