import React, { useCallback, useState, useEffect, useRef } from 'react';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import type { TokenMetadata } from '~/lib/keeta-provider';
import type { TokenInfo, TokenRow, TokenFieldType } from '~/types/token';
import { useTokenBalance } from '~/lib/use-token-balance';
import Storage from './Storage';
import { TabsList, TabTrigger, Modal, Input, Button } from '~/components/ui';
import { AssetMovement } from '@keetanetwork/anchor';
import type {
  KeetaAssetMovementTransaction,
  MovableAsset,
  AssetLocationLike,
} from '@keetanetwork/anchor/services/asset-movement/common.js';

const NETWORK_LABELS: Record<'test' | 'main', string> = {
  test: 'Keeta Testnet',
  main: 'Keeta Mainnet',
};
import {
  Send,
  QrCode,
  ChevronDown,
  Check,
  PanelRight,
  Minimize2,
  ArrowLeftRight,
  CreditCard,
  Copy,
  Download,
  Share2,
} from 'lucide-react';
import QRCode from 'react-qr-code';
import {
  getTokenIconFromMetadata,
  getTokenIconDataUrl,
  fetchKtaPriceData,
  createFallbackTokenIcon,
  getBaseTokenIcon,
  formatKtaWithUsdValue,
  type KtaPriceData
} from '~/lib/keeta-amount-utils';
import { useTokenService, processTokenMetadata } from '~/lib/token-service';
import type { NormalizedBalance } from '~/lib/keeta-provider';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { secureLogger } from '~/lib/secure-logger';
import { saveWalletSettings, type WalletDefaultLayout } from '~/lib/settings';
import { sanitizeAndReportInput } from '~/lib/ui-security';
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION, type SlideDirection } from './hooks/useSlidingPanels';
import ActionButton from './components/ActionButton';
import SkeletonCard from './components/SkeletonCard';
import Profile from './Profile';
import Certificates from './Certificates';
import SettingsPanel from './Settings';
import Preferences from './Preferences';
import SendFlow, { prepareTipReviewData, type ReviewData } from './SendFlow';
import ContactsPage from './Contacts';
import AddContact from './AddContact';
import AddResolver from './AddResolver';
import ConnectedDapps from './ConnectedDapps';
import DeveloperTools from './Developer';
import History from './History';
import ManageTokens from './ManageTokens';
import CreateToken from './CreateToken';
import BuyCoffee, { KEYTHINGS_TIP_ADDRESS } from './BuyCoffee';
import BuyOnRamp from './BuyOnRamp';
import Swap from './Swap';
import type { BottomNavView } from './components/BottomNavbar';
const BottomNavbar = React.lazy(() => import('./components/BottomNavbar'));


const VIEW_TRANSITION_DURATION = SLIDING_PANEL_TRANSITION_DURATION;
const TOKEN_REFRESH_DEBOUNCE_MS = 5000;

const ASSET_MOVEMENT_KEETA_NETWORK_ID = 21378n;
const ASSET_MOVEMENT_BASE_CHAIN_ID = 8453n;

type WebShareData = {
  title?: string;
  text?: string;
  url?: string;
};


type DashboardView =
  | 'overview'
  | 'manage-tokens'
  | 'create-token'
  | 'settings'
  | 'preferences'
  | 'contacts'
  | 'connected-dapps'
  | 'certificates'
  | 'developer'
  | 'send'
  | 'swap'
  | 'add-contact'
  | 'add-resolver'
  | 'buy-fiat'
  | 'buy-coffee';

const TOKEN_SKELETON_COUNT = 6;
const VIEW_HIERARCHY: readonly DashboardView[] = [
  'overview',
  'manage-tokens',
  'create-token',
  'certificates',
  'buy-coffee',
  'contacts',
  'connected-dapps',
  'developer',
  'add-contact',
  'send',
  'swap',
  'add-resolver',
  'preferences',
  'settings',
];
const ADD_CONTACT_SOURCE_RESET_DELAY = VIEW_TRANSITION_DURATION + 50;

const TokenCardSkeleton: React.FC = () => (
  <SkeletonCard
    className="token-card token-card--skeleton"
    iconSkeleton={true}
    metaSkeletons={1}
    amountSkeleton={true}
  />
);

export default function Dashboard() {
  const {
    client,
    account,
    network,
    setNetwork,
    getBalance,
    disconnect,
    allBalances,
    lockSession,
    isConnected,
    recoverFromVotingConflict,
  } = useKeeta(
    state => ({
      client: state.client,
      account: state.account,
      network: state.network,
      setNetwork: state.setNetwork,
      getBalance: state.getBalance,
      disconnect: state.disconnect,
      allBalances: state.allBalances,
      lockSession: state.lockSession,
      isConnected: state.isConnected,
      recoverFromVotingConflict: state.recoverFromVotingConflict,
    }),
    shallow,
  );

  const { baseTokenAddress, getTokenMetadata } = useTokenService();
  const { formatBalance } = useTokenBalance();
  const [balance, setBalance] = React.useState<string>('—');
  const [activeTab, setActiveTab] = React.useState<'tokens' | 'storage' | 'history'>('tokens');
  const {
    active: activeView,
    previous: previousView,
    direction: viewDirection,
    animating: isViewAnimating,
    goTo: goToViewInternal,
  } = useSlidingPanels<DashboardView>({
    initial: 'overview',
    order: VIEW_HIERARCHY,
    duration: VIEW_TRANSITION_DURATION,
  });
  const [showNetworkSelector, setShowNetworkSelector] = useState(false);
  const [addContactSource, setAddContactSource] = useState<DashboardView | null>(null);

  const networkSelectorRef = useRef<HTMLDivElement | null>(null);
  const clearAddContactSourceTimeoutRef = useRef<number | null>(null);
  const recoveryResetTimeoutRef = useRef<number | null>(null);
  const receiveCopyTimeoutRef = useRef<number | null>(null);
  const anchorCopyTimeoutRef = useRef<number | null>(null);
  const baseTokenMetadataCacheRef = useRef<Map<string, { decimals: number; fieldType: TokenFieldType; ticker: string }>>(
    new Map(),
  );
  const tokenLoadStateRef = useRef<{
    key: string | null;
    inFlight: boolean;
    lastUpdated: number;
    balances: NormalizedBalance[] | null;
  }>({ key: null, inFlight: false, lastUpdated: 0, balances: null });
  const latestTokenRequestRef = useRef<string | null>(null);
  const lastTokenSnapshotRef = useRef<{
    key: string;
    balance: string;
    baseInfo: { amount: bigint; decimals: number; fieldType: TokenFieldType; ticker: string } | null;
    tokens: TokenRow[];
    malformed: TokenRow[];
  } | null>(null);
  const lastWalletEventTimestampRef = useRef<number>(0);

  // Token data state
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [malformedTokens, setMalformedTokens] = useState<TokenRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [ktaPriceData, setKtaPriceData] = useState<KtaPriceData | null>(null);
  const [baseTokenBalanceInfo, setBaseTokenBalanceInfo] = useState<{
    amount: bigint;
    decimals: number;
    fieldType: TokenFieldType;
    ticker: string;
  } | null>(null);
  const [contactPrefillAddress, setContactPrefillAddress] = useState<string | null>(null);
  const [sendPrefill, setSendPrefill] = useState<{
    to?: string;
    name?: string;
    amount?: string;
    reviewData?: unknown; // ReviewData type from SendFlow
    initialStep?: 'form' | 'review';
  } | null>(null);
  const [historyMounted, setHistoryMounted] = useState(false);
  const [selectedTokenForSend, setSelectedTokenForSend] = useState<string | null>(null);
  const [receiveCopied, setReceiveCopied] = useState(false);
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryCompleted, setRecoveryCompleted] = useState(false);
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [receiveTab, setReceiveTab] = useState<'address' | 'payment' | 'anchor'>('address');
  const [receiveAmount, setReceiveAmount] = useState('');
  const [showPaymentQr, setShowPaymentQr] = useState(false);
  const [anchorDepositAddress, setAnchorDepositAddress] = useState<string | null>(null);
  const [anchorLoading, setAnchorLoading] = useState(false);
  const [anchorError, setAnchorError] = useState<string | null>(null);
  const [anchorCopied, setAnchorCopied] = useState(false);
  const [anchorTransactions, setAnchorTransactions] = useState<KeetaAssetMovementTransaction[] | null>(null);
  const [anchorTransactionsLoading, setAnchorTransactionsLoading] = useState(false);
  const [anchorTransactionsError, setAnchorTransactionsError] = useState<string | null>(null);

  const activeAccountKey = React.useMemo(() => {
    const accountKey = account?.publicKeyString?.toString?.() ?? 'anonymous';
    return `${accountKey}:${network ?? 'unknown'}`;
  }, [account?.publicKeyString, network]);

  const handleRecoverFromVotingConflict = useCallback(async () => {
    if (!recoverFromVotingConflict) {
      secureLogger.warn('Recovery function not available');
      return;
    }

    setRecoveryLoading(true);
    setRecoveryCompleted(false);
    try {
      await recoverFromVotingConflict();
      setRecoveryCompleted(true);
      if (recoveryResetTimeoutRef.current) {
        clearTimeout(recoveryResetTimeoutRef.current);
      }
      // Show completion state for 3 seconds
      recoveryResetTimeoutRef.current = window.setTimeout(() => {
        setRecoveryCompleted(false);
        recoveryResetTimeoutRef.current = null;
      }, 3000);
    } catch (error) {
      secureLogger.error('Failed to recover from voting conflict:', error);
      // Optionally show an error message
    } finally {
      setRecoveryLoading(false);
    }
  }, [recoverFromVotingConflict]);

  const skeletonItems = React.useMemo(
    () =>
      Array.from({ length: TOKEN_SKELETON_COUNT }, (_, index) => (
        <TokenCardSkeleton key={`token-skeleton-${index}`} />
      )),
    [],
  );

  // Get address early to avoid hoisting issues
  const address = account?.publicKeyString?.toString?.() ?? '';

  const assetMovementClient = React.useMemo(() => {
    if (!client) {
      return null;
    }

    try {
      return new AssetMovement.Client(client);
    } catch (error) {
      secureLogger.warn('Failed to initialize asset movement client', error);
      return null;
    }
  }, [client]);

  // Fetch KTA price data from CoinGecko
  const fetchKtaPrice = useCallback(async () => {
    try {
      const priceData = await fetchKtaPriceData();
      setKtaPriceData(priceData);
    } catch (error) {
      secureLogger.warn('Failed to fetch KTA price data:', error);
    }
  }, []);

  useEffect(() => {
    void fetchKtaPrice();
  }, [fetchKtaPrice]);


  // Process token metadata efficiently
  const fetchTokenMetadata = useCallback(
    async (tokenAddress: string): Promise<TokenMetadata | null> => {
      if (!getTokenMetadata) return null;
      try {
        return await getTokenMetadata(tokenAddress);
      } catch {
        return null;
      }
    },
    [getTokenMetadata]
  );

  // Load token data with proper metadata handling
  const resolveBaseTokenBalance = useCallback(
    async (
      balances?: NormalizedBalance[],
    ): Promise<{ formatted: string; info: { amount: bigint; decimals: number; fieldType: TokenFieldType; ticker: string } | null }> => {
      if (!account) {
        return { formatted: '—', info: null };
      }

      const metadataKey = `${network ?? 'unknown'}:${baseTokenAddress ?? 'base-token'}`;

      try {
        let workingBalances = balances;

        if (!workingBalances) {
          workingBalances = tokenLoadStateRef.current.balances ?? undefined;
        }

        if (!workingBalances && allBalances && client) {
          workingBalances = await allBalances();
        }

        if (workingBalances && workingBalances.length > 0) {
          const baseEntry = baseTokenAddress
            ? workingBalances.find((entry) => entry.token === baseTokenAddress) ?? workingBalances[0]
            : workingBalances[0];

          if (baseEntry) {
            const balanceValue = baseEntry.balance ?? 0n;
            const cachedMetadata = baseTokenMetadataCacheRef.current.get(metadataKey);

            if (cachedMetadata) {
              return {
                formatted: formatBalance(balanceValue, cachedMetadata.decimals, cachedMetadata.fieldType, cachedMetadata.ticker),
                info: {
                  amount: balanceValue,
                  decimals: cachedMetadata.decimals,
                  fieldType: cachedMetadata.fieldType,
                  ticker: cachedMetadata.ticker,
                },
              };
            }

            const processedBase = await processTokenMetadata(
              baseEntry.token,
              baseEntry.metadata,
              undefined,
              baseTokenAddress,
              fetchTokenMetadata,
            );

            const decimals =
              typeof processedBase.decimals === 'number' && processedBase.decimals >= 0
                ? processedBase.decimals
                : 0;
            const fieldType: TokenFieldType = processedBase.fieldType || 'decimals';
            const ticker = processedBase.ticker || '';

            baseTokenMetadataCacheRef.current.set(metadataKey, { decimals, fieldType, ticker });

            return {
              formatted: formatBalance(balanceValue, decimals, fieldType, ticker),
              info: {
                amount: balanceValue,
                decimals,
                fieldType,
                ticker,
              },
            };
          }
        }

        if (getBalance) {
          const baseBalance = await getBalance();
          if (baseBalance !== null && baseBalance !== undefined) {
            const cachedMetadata = baseTokenMetadataCacheRef.current.get(metadataKey);
            if (cachedMetadata) {
              return {
                formatted: formatBalance(baseBalance, cachedMetadata.decimals, cachedMetadata.fieldType, cachedMetadata.ticker),
                info: {
                  amount: baseBalance,
                  decimals: cachedMetadata.decimals,
                  fieldType: cachedMetadata.fieldType,
                  ticker: cachedMetadata.ticker,
                },
              };
            }

            return {
              formatted: formatBalance(baseBalance, 0, 'decimals', ''),
              info: {
                amount: baseBalance,
                decimals: 0,
                fieldType: 'decimals',
                ticker: '',
              },
            };
          }
        }
      } catch (error) {
        secureLogger.warn('Balance fetch error', error);
      }

      return { formatted: '—', info: null };
    },
    [account, allBalances, baseTokenAddress, client, fetchTokenMetadata, formatBalance, getBalance, network],
  );

  const loadTokenData = useCallback(
    async ({ force }: { force?: boolean } = {}) => {
      if (!account || !allBalances || !client) {
        lastTokenSnapshotRef.current = null;
        tokenLoadStateRef.current = { key: activeAccountKey, inFlight: false, lastUpdated: Date.now(), balances: null };
        setTokens([]);
        setMalformedTokens([]);
        setBalance('—');
        setBaseTokenBalanceInfo(null);
        setLoading(false);
        return;
      }

      const requestKey = activeAccountKey;
      const now = Date.now();

      if (
        !force &&
        tokenLoadStateRef.current.key === requestKey &&
        now - tokenLoadStateRef.current.lastUpdated < TOKEN_REFRESH_DEBOUNCE_MS
      ) {
        return;
      }

      if (!force && tokenLoadStateRef.current.inFlight && tokenLoadStateRef.current.key === requestKey) {
        return;
      }

      if (!force && lastTokenSnapshotRef.current && lastTokenSnapshotRef.current.key === requestKey) {
        setBalance(lastTokenSnapshotRef.current.balance);
        setBaseTokenBalanceInfo(lastTokenSnapshotRef.current.baseInfo);
        setTokens(lastTokenSnapshotRef.current.tokens);
        setMalformedTokens(lastTokenSnapshotRef.current.malformed);
        if (!tokenLoadStateRef.current.inFlight) {
          setLoading(false);
        }
      }

      const requestId = `${Date.now()}-${Math.random()}`;
      latestTokenRequestRef.current = requestId;
      tokenLoadStateRef.current = {
        key: requestKey,
        inFlight: true,
        lastUpdated: tokenLoadStateRef.current.lastUpdated,
        balances: tokenLoadStateRef.current.key === requestKey ? tokenLoadStateRef.current.balances : null,
      };

      setLoading(true);

      try {
        const balances = await allBalances();

        tokenLoadStateRef.current = {
          key: requestKey,
          inFlight: true,
          lastUpdated: tokenLoadStateRef.current.lastUpdated,
          balances,
        };

        if (latestTokenRequestRef.current !== requestId || activeAccountKey !== requestKey) {
          return;
        }

        const baseBalanceResult = await resolveBaseTokenBalance(balances);

        if (latestTokenRequestRef.current !== requestId || activeAccountKey !== requestKey) {
          return;
        }

        const nonZeroBalances = balances.filter((entry) => entry.balance > 0n);

        if (nonZeroBalances.length === 0) {
          const snapshot = {
            key: requestKey,
            balance: baseBalanceResult.formatted,
            baseInfo: baseBalanceResult.info,
            tokens: [] as TokenRow[],
            malformed: [] as TokenRow[],
          };

          lastTokenSnapshotRef.current = snapshot;

          setTokens([]);
          setMalformedTokens([]);
          setBalance(snapshot.balance);
          setBaseTokenBalanceInfo(snapshot.baseInfo);
          return;
        }

        const tokenMetadata = await Promise.all(
          nonZeroBalances.map(async (balanceEntry) => {
            try {
              const processedData = await processTokenMetadata(
                balanceEntry.token,
                balanceEntry.metadata,
                undefined,
                baseTokenAddress,
                fetchTokenMetadata,
              );

              const tokenRow: TokenRow = {
                token: balanceEntry.token,
                amount: balanceEntry.balance,
                name: processedData.name,
                ticker: processedData.ticker,
                decimals: typeof processedData.decimals === 'number' ? processedData.decimals : 0,
                fieldType: processedData.fieldType || 'decimals',
                metadata: processedData.metadata,
              };

              return { tokenRow, malformed: false } as const;
            } catch (error) {
              secureLogger.warn('Failed to process token metadata', { token: balanceEntry.token, error });
              const fallback: TokenRow = {
                token: balanceEntry.token,
                amount: balanceEntry.balance,
                name: balanceEntry.token,
                ticker: balanceEntry.token.slice(0, 4).toUpperCase(),
                decimals: 0,
                fieldType: 'decimals',
              };
              return { tokenRow: fallback, malformed: true } as const;
            }
          }),
        );

        if (latestTokenRequestRef.current !== requestId || activeAccountKey !== requestKey) {
          return;
        }

        const validTokens: TokenRow[] = [];
        const malformed: TokenRow[] = [];
        for (const entry of tokenMetadata) {
          if (entry.malformed) {
            malformed.push(entry.tokenRow);
          } else {
            validTokens.push(entry.tokenRow);
          }
        }

        const snapshot = {
          key: requestKey,
          balance: baseBalanceResult.formatted,
          baseInfo: baseBalanceResult.info,
          tokens: [...validTokens],
          malformed: [...malformed],
        };

        lastTokenSnapshotRef.current = snapshot;

        setBalance(snapshot.balance);
        setBaseTokenBalanceInfo(snapshot.baseInfo);
        setTokens(validTokens);
        setMalformedTokens(malformed);
      } catch (error) {
        secureLogger.error('Failed to load token data', error);
      } finally {
        if (tokenLoadStateRef.current.key === activeAccountKey) {
          tokenLoadStateRef.current = {
            key: activeAccountKey,
            inFlight: false,
            lastUpdated: Date.now(),
            balances: tokenLoadStateRef.current.balances,
          };
        } else {
          tokenLoadStateRef.current.inFlight = false;
        }

        if (latestTokenRequestRef.current === requestId) {
          setLoading(false);
        }
      }
    },
    [
      account,
      activeAccountKey,
      allBalances,
      baseTokenAddress,
      client,
      fetchTokenMetadata,
      resolveBaseTokenBalance,
    ],
  );

  useEffect(() => {
    if (activeView !== 'overview') {
      return;
    }

    const lastUpdated = tokenLoadStateRef.current.lastUpdated;
    const hasNeverLoaded =
      !tokenLoadStateRef.current.key ||
      tokenLoadStateRef.current.key !== activeAccountKey ||
      lastUpdated === 0;
    const hasNewActivity = lastWalletEventTimestampRef.current > lastUpdated;

    if (hasNeverLoaded || hasNewActivity) {
      void loadTokenData();
    }
  }, [activeView, activeAccountKey, loadTokenData]);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
      return;
    }

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: chrome.storage.AreaName,
    ) => {
      if (areaName !== 'local') {
        return;
      }

      const relevantKey = (['lastActivityEvent', 'lastTransaction', 'lastTokenCreation'] as const).find(
        (key) => changes[key],
      );

      if (!relevantKey) {
        return;
      }

      const change = changes[relevantKey];
      const candidateValue = change?.newValue as { timestamp?: number } | undefined;
      const timestamp = typeof candidateValue?.timestamp === 'number' ? candidateValue.timestamp : Date.now();

      if (!timestamp || timestamp <= lastWalletEventTimestampRef.current) {
        return;
      }

      lastWalletEventTimestampRef.current = timestamp;

      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        try {
          chrome.runtime.sendMessage(
            { type: 'SYNC_HISTORY', force: true },
            () => {
              const runtimeError = chrome.runtime.lastError;
              if (runtimeError && import.meta.env.DEV) {
                secureLogger.warn('Dashboard: SYNC_HISTORY message failed', runtimeError);
              }
            },
          );
        } catch (error) {
          if (import.meta.env.DEV) {
            secureLogger.warn('Dashboard: failed to trigger SYNC_HISTORY', error);
          }
        }
      }
    };

    chrome.storage.onChanged.addListener(handleStorageChange);

    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  useEffect(
    () => () => {
      if (clearAddContactSourceTimeoutRef.current) {
        clearTimeout(clearAddContactSourceTimeoutRef.current);
        clearAddContactSourceTimeoutRef.current = null;
      }
      if (recoveryResetTimeoutRef.current) {
        clearTimeout(recoveryResetTimeoutRef.current);
        recoveryResetTimeoutRef.current = null;
      }
      if (receiveCopyTimeoutRef.current) {
        clearTimeout(receiveCopyTimeoutRef.current);
        receiveCopyTimeoutRef.current = null;
      }
      if (anchorCopyTimeoutRef.current) {
        clearTimeout(anchorCopyTimeoutRef.current);
        anchorCopyTimeoutRef.current = null;
      }
    },
    [],
  );



  const goToView = useCallback(
    (next: DashboardView, options?: { direction?: SlideDirection }) =>
      goToViewInternal(next, {
        direction: ({ current, next: target, defaultDirection }) => {
          if (options?.direction) {
            return options.direction;
          }

          const isSendToAddContact = current === 'send' && target === 'add-contact';
          const isAddContactBack = current === 'add-contact' && addContactSource === target;
          const isToSendFlow = target === 'send';
          const isFromSendFlow = current === 'send';

          if (isSendToAddContact) {
            return 'forward';
          }
          if (isAddContactBack) {
            return 'backward';
          }
          if (isToSendFlow) {
            return 'forward';
          }
          if (isFromSendFlow) {
            return 'backward';
          }

          return defaultDirection;
        },
        onTransitionStart: ({ current }) => {
          if (next === 'add-contact') {
            setAddContactSource(current);
            if (clearAddContactSourceTimeoutRef.current) {
              clearTimeout(clearAddContactSourceTimeoutRef.current);
              clearAddContactSourceTimeoutRef.current = null;
            }
          }
        },
      }),
    [addContactSource, goToViewInternal],
  );

  const handleOpenSendFlow = useCallback(() => {
    setContactPrefillAddress(null);
    setSendPrefill(null);
    setSelectedTokenForSend(baseTokenAddress || null);
    goToView('send');
  }, [baseTokenAddress, goToView]);

  const handleOpenSwap = useCallback(() => {
    goToView('swap');
  }, [goToView]);

  const handleReceiveClick = useCallback(() => {
    if (!address) {
      secureLogger.error('No account address available when opening receive modal');
      return;
    }

    if (receiveCopyTimeoutRef.current) {
      clearTimeout(receiveCopyTimeoutRef.current);
      receiveCopyTimeoutRef.current = null;
    }

    setReceiveCopied(false);
    setReceiveAmount('');
    setReceiveTab('address');
    setShowPaymentQr(false);
    setAnchorDepositAddress(null);
    setAnchorError(null);
    setAnchorLoading(false);
    setAnchorCopied(false);
    setShowReceiveModal(true);
  }, [address]);

  const handleCloseReceiveModal = useCallback(() => {
    if (receiveCopyTimeoutRef.current) {
      clearTimeout(receiveCopyTimeoutRef.current);
      receiveCopyTimeoutRef.current = null;
    }
    if (anchorCopyTimeoutRef.current) {
      clearTimeout(anchorCopyTimeoutRef.current);
      anchorCopyTimeoutRef.current = null;
    }
    setShowReceiveModal(false);
    setReceiveCopied(false);
    setReceiveAmount('');
    setReceiveTab('address');
    setShowPaymentQr(false);
    setAnchorDepositAddress(null);
    setAnchorError(null);
    setAnchorLoading(false);
    setAnchorCopied(false);
  }, []);

  const handleReceiveAmountChange: React.ChangeEventHandler<HTMLInputElement> = useCallback(
    (event) => {
      const sanitized = sanitizeAndReportInput(event.target.value, 'receive.amount', {
        mode: 'numeric',
        maxLength: 64,
      })
        .replace(/,/g, '.')
        .trim();
      setReceiveAmount(sanitized);
    },
    [],
  );

  const getBaseTokenInfo = useCallback((): { symbol: string } => {
    if (!baseTokenAddress) {
      return { symbol: 'KTA' };
    }

    const baseToken = tokens.find((token) => token.token === baseTokenAddress);
    if (!baseToken) {
      return { symbol: 'KTA' };
    }

    if (baseToken.ticker && typeof baseToken.ticker === 'string') {
      return { symbol: baseToken.ticker };
    }

    if (baseToken.name && typeof baseToken.name === 'string') {
      return { symbol: baseToken.name };
    }

    return { symbol: 'KTA' };
  }, [baseTokenAddress, tokens]);

  const formatAnchorLocation = (location: string): string => {
    if (location.startsWith('chain:keeta:')) {
      return 'Keeta';
    }

    const baseChainIdString = ASSET_MOVEMENT_BASE_CHAIN_ID.toString();
    if (location === `chain:evm:${baseChainIdString}`) {
      return 'Base';
    }

    if (location.startsWith('chain:evm:')) {
      return 'EVM';
    }

    return location;
  };

  const generatePaymentRequestValue = useCallback((): string => {
    if (!address) {
      return '';
    }

    const networkValue: 'test' | 'main' = network === 'test' || network === 'main' ? network : 'test';
    const trimmedAmount = receiveAmount.trim();

    const payload: { address: string; network: 'test' | 'main'; amount?: string } = {
      address,
      network: networkValue,
    };

    if (trimmedAmount) {
      payload.amount = trimmedAmount;
    }

    return JSON.stringify(payload);
  }, [address, network, receiveAmount]);

  const handleCreateAnchorDepositAddress = useCallback(async () => {
    if (!assetMovementClient || !baseTokenAddress || !address) {
      setAnchorError('Anchor receive is not available.');
      setAnchorDepositAddress(null);
      return;
    }

    if (network !== 'main') {
      setAnchorError('Anchor receive is only available on Keeta Mainnet.');
      setAnchorDepositAddress(null);
      return;
    }

    setAnchorLoading(true);
    setAnchorError(null);

    try {
      const keetaLocation: AssetLocationLike = `chain:keeta:${ASSET_MOVEMENT_KEETA_NETWORK_ID}` as AssetLocationLike;

      const baseLocation: AssetLocationLike = `chain:evm:${ASSET_MOVEMENT_BASE_CHAIN_ID}` as AssetLocationLike;

      const providers = await assetMovementClient.getProvidersForTransfer({
        asset: baseTokenAddress as MovableAsset,
        from: baseLocation,
        to: keetaLocation,
      });

      if (!providers || providers.length === 0) {
        setAnchorError('No anchor providers available for this asset.');
        setAnchorDepositAddress(null);
        return;
      }

      const provider = providers[0];

      const response = await provider.createPersistentForwardingAddress({
        asset: baseTokenAddress as MovableAsset,
        destinationLocation: keetaLocation,
        destinationAddress: address,
        sourceLocation: baseLocation,
      });

      if (!response || !response.ok) {
        setAnchorError('Failed to create anchor deposit address.');
        setAnchorDepositAddress(null);
        return;
      }

      setAnchorDepositAddress(response.address);
    } catch (error) {
      secureLogger.error('Failed to create anchor deposit address', error);
      setAnchorError('Unable to contact anchor service.');
      setAnchorDepositAddress(null);
    } finally {
      setAnchorLoading(false);
    }
  }, [address, assetMovementClient, baseTokenAddress, network]);

  const loadAnchorTransactions = useCallback(async () => {
    if (!assetMovementClient || !baseTokenAddress || !address || !anchorDepositAddress) {
      setAnchorTransactions(null);
      setAnchorTransactionsError(null);
      setAnchorTransactionsLoading(false);
      return;
    }

    if (network !== 'main') {
      setAnchorTransactions(null);
      setAnchorTransactionsError(null);
      setAnchorTransactionsLoading(false);
      return;
    }

    setAnchorTransactionsLoading(true);
    setAnchorTransactionsError(null);

    try {
      const keetaLocation: AssetLocationLike = `chain:keeta:${ASSET_MOVEMENT_KEETA_NETWORK_ID}` as AssetLocationLike;

      const baseLocation: AssetLocationLike = `chain:evm:${ASSET_MOVEMENT_BASE_CHAIN_ID}` as AssetLocationLike;

      const providers = await assetMovementClient.getProvidersForTransfer({
        asset: baseTokenAddress as MovableAsset,
        from: baseLocation,
        to: keetaLocation,
      });

      if (!providers || providers.length === 0) {
        setAnchorTransactions([]);
        setAnchorTransactionsLoading(false);
        return;
      }

      const provider = providers[0];

      const response = await provider.listTransactions({
        persistentAddresses: [
          {
            location: baseLocation,
            persistentAddress: anchorDepositAddress,
          },
        ],
        to: {
          location: keetaLocation,
          userAddress: address,
          asset: baseTokenAddress as MovableAsset,
        },
        pagination: {
          limit: 5,
        },
      });

      if (!response || !response.ok) {
        setAnchorTransactions(null);
        setAnchorTransactionsError('Failed to load recent anchor transfers.');
        setAnchorTransactionsLoading(false);
        return;
      }

      setAnchorTransactions(response.transactions);
      setAnchorTransactionsLoading(false);
    } catch (error) {
      secureLogger.error('Failed to load anchor transactions', error);
      setAnchorTransactions(null);
      setAnchorTransactionsError('Unable to load anchor transfers.');
      setAnchorTransactionsLoading(false);
    }
  }, [address, anchorDepositAddress, assetMovementClient, baseTokenAddress, network]);

  const handleRefreshAnchorTransactions = useCallback(() => {
    void loadAnchorTransactions();
  }, [loadAnchorTransactions]);

  const handleCopyAddressInModal = useCallback(async () => {
    if (!address) {
      secureLogger.error('No account address available when copying from receive modal');
      return;
    }

    try {
      await copyTextToClipboardSecure(address);
      setReceiveCopied(true);
      if (receiveCopyTimeoutRef.current) {
        clearTimeout(receiveCopyTimeoutRef.current);
      }
      receiveCopyTimeoutRef.current = window.setTimeout(() => {
        setReceiveCopied(false);
        receiveCopyTimeoutRef.current = null;
      }, 2000);
      secureLogger.debug('Address copied to clipboard from receive modal', {
        address,
      });
    } catch (error) {
      secureLogger.error('Failed to copy address to clipboard from receive modal', error);
    }
  }, [address]);

  const handleDownloadReceiveQr = useCallback(() => {
    const targetId =
      receiveTab === 'address'
        ? 'receive-address-qr'
        : receiveTab === 'payment' && showPaymentQr
          ? 'receive-payment-qr'
          : null;

    if (!targetId) {
      secureLogger.warn('Receive QR download requested with no active QR');
      return;
    }

    if (typeof document === 'undefined') {
      secureLogger.warn('Receive QR download attempted without document available');
      return;
    }

    const svgElement = document.getElementById(targetId) as SVGSVGElement | null;

    if (!svgElement) {
      secureLogger.warn('Receive QR download: SVG element not found', { targetId });
      return;
    }

    try {
      const serializer = new XMLSerializer();
      const source = serializer.serializeToString(svgElement);

      const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);

      const link = document.createElement('a');
      link.href = url;
      link.download =
        receiveTab === 'payment' && showPaymentQr ? 'keeta-payment-request-qr.svg' : 'keeta-address-qr.svg';

      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (error) {
      secureLogger.error('Failed to download receive QR code', error);
    }
  }, [receiveTab, showPaymentQr]);

  const handleShareReceive = useCallback(async () => {
    try {
      let shareTitle: string;
      let shareText: string;

      if (receiveTab === 'address') {
        if (!address) {
          secureLogger.error('No account address available when sharing from receive modal');
          return;
        }
        shareTitle = 'Keeta address';
        shareText = address;
      } else if (receiveTab === 'payment' && showPaymentQr) {
        const payload = generatePaymentRequestValue();
        if (!payload) {
          secureLogger.warn('No payment request payload available for sharing');
          return;
        }
        shareTitle = 'Keeta payment request';
        shareText = payload;
      } else {
        secureLogger.warn('Receive share pressed without a sharable QR');
        return;
      }

      if (typeof navigator !== 'undefined') {
        const nav = navigator as Navigator & { share?: (data: WebShareData) => Promise<void> };
        if (typeof nav.share === 'function') {
          await nav.share({ title: shareTitle, text: shareText });
          return;
        }
      }

      await copyTextToClipboardSecure(shareText);
      setReceiveCopied(true);
      if (receiveCopyTimeoutRef.current) {
        clearTimeout(receiveCopyTimeoutRef.current);
      }
      receiveCopyTimeoutRef.current = window.setTimeout(() => {
        setReceiveCopied(false);
        receiveCopyTimeoutRef.current = null;
      }, 2000);
      secureLogger.debug('Receive share content copied to clipboard as fallback', {
        type: receiveTab,
      });
    } catch (error) {
      secureLogger.error('Failed to share from receive modal', error);
    }
  }, [address, receiveTab, showPaymentQr, generatePaymentRequestValue]);

  const handleCopyAnchorAddress = useCallback(async () => {
    if (!anchorDepositAddress) {
      return;
    }

    try {
      await copyTextToClipboardSecure(anchorDepositAddress);
      setAnchorCopied(true);
      if (anchorCopyTimeoutRef.current) {
        clearTimeout(anchorCopyTimeoutRef.current);
      }
      anchorCopyTimeoutRef.current = window.setTimeout(() => {
        setAnchorCopied(false);
        anchorCopyTimeoutRef.current = null;
      }, 2000);
      secureLogger.debug('Anchor deposit address copied to clipboard from receive modal', {
        address: anchorDepositAddress,
      });
    } catch (error) {
      secureLogger.error('Failed to copy anchor deposit address from receive modal', error);
    }
  }, [anchorDepositAddress]);

  useEffect(() => {
    if (!showReceiveModal || receiveTab !== 'anchor' || !anchorDepositAddress) {
      return;
    }

    void loadAnchorTransactions();
  }, [showReceiveModal, receiveTab, anchorDepositAddress, loadAnchorTransactions]);

  const handleCloseSendFlow = useCallback(() => {
    setSelectedTokenForSend(null);
    setSendPrefill(null);
    goToView('overview');
  }, [goToView]);

  const handleNavigateToAddContact = useCallback(
    (prefillAddress?: string) => {
      setContactPrefillAddress(prefillAddress && typeof prefillAddress === 'string' ? prefillAddress.trim() : null);
      goToView('add-contact');
    },
    [goToView],
  );

  const handleAddContactBack = useCallback(() => {
    const source = addContactSource || 'contacts';
    goToView(source);

    // Clear addContactSource after animation completes
    if (clearAddContactSourceTimeoutRef.current) {
      clearTimeout(clearAddContactSourceTimeoutRef.current);
    }
    clearAddContactSourceTimeoutRef.current = window.setTimeout(() => {
      setAddContactSource(null);
      clearAddContactSourceTimeoutRef.current = null;
    }, ADD_CONTACT_SOURCE_RESET_DELAY);
  }, [addContactSource, goToView]);

  const handleAddContactComplete = useCallback(() => {
    const source = addContactSource || 'contacts';
    if (clearAddContactSourceTimeoutRef.current) {
      clearTimeout(clearAddContactSourceTimeoutRef.current);
      clearAddContactSourceTimeoutRef.current = null;
    }
    setAddContactSource(null);

    goToView(source, { direction: 'backward' });
  }, [addContactSource, goToView]);

  const handleOpenContacts = useCallback(() => {
    setContactPrefillAddress(null);
    goToView('contacts');
  }, [goToView]);

  const handleOpenCertificates = useCallback(() => {
    goToView('certificates');
  }, [goToView]);

  const handleOpenConnectedDapps = useCallback(() => {
    goToView('connected-dapps');
  }, [goToView]);

  const handleConnectedDappsBack = useCallback(() => {
    goToView('overview');
  }, [goToView]);

  const handleOpenFiatOnRamp = useCallback(() => {
    setSendPrefill(null);
    goToView('buy-fiat');
  }, [goToView]);

  const handleOpenBuyCoffee = useCallback(() => {
    setSendPrefill(null);
    goToView('buy-coffee');
  }, [goToView]);

  const handleSubmitTip = useCallback(
    (amount: string) => {
      // Find the base token for the tip
      const baseToken = tokens.find(token => token.token === baseTokenAddress);
      if (!baseToken) {
        secureLogger.error('Base token not found for tip');
        return;
      }

      // Prepare review data for the tip
      const tipReviewData = prepareTipReviewData(
        KEYTHINGS_TIP_ADDRESS,
        'keythings.xyz',
        amount,
        baseToken,
        baseTokenAddress || ''
      );

      // Set the review data and go directly to review step
      setSendPrefill({
        to: KEYTHINGS_TIP_ADDRESS,
        name: 'keythings.xyz',
        amount,
        reviewData: tipReviewData,
        initialStep: 'review' as const
      });
      setSelectedTokenForSend(baseTokenAddress || null);
      goToView('send');
    },
    [baseTokenAddress, goToView, tokens],
  );

  const handleBuyFiatBack = useCallback(() => {
    goToView('overview', { direction: 'backward' });
  }, [goToView]);

  const handleBuyCoffeeBack = useCallback(() => {
    setSendPrefill(null);
    goToView('overview', { direction: 'backward' });
  }, [goToView]);



  const handleShowCreateToken = useCallback(() => {
    goToView('create-token');
  }, [goToView]);

  const handleCreateTokenBack = useCallback(() => {
    goToView('overview');
  }, [goToView]);

  const handleShowManageTokens = useCallback(() => {
    setSelectedToken(null);
    goToView('manage-tokens');
  }, [goToView]);

  const handleManageTokensBack = useCallback(() => {
    goToView('overview');
  }, [goToView]);

  const [selectedToken, setSelectedToken] = useState<TokenInfo | null>(null);

  const handleNavigateToTokenDetail = useCallback((token: TokenInfo) => {
    setSelectedToken(token);
    goToView('developer');
  }, [goToView]);

  // Navigate directly to SendFlow when a created token is clicked
  const handleSendToken = useCallback((token: TokenInfo) => {
    setSelectedTokenForSend(token.address);
    setSendPrefill(null);
    goToView('send');
  }, [goToView]);

  const isSidePanel = React.useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('view') === 'sidepanel';
  }, []);

  const handleToggleViewMode = useCallback(async () => {
    if (typeof chrome === 'undefined') return;

    const targetLayout: WalletDefaultLayout = isSidePanel ? 'popup' : 'sidepanel';
    try {
      await saveWalletSettings({ defaultLayout: targetLayout });
    } catch (error) {
      secureLogger.warn('Failed to update layout preference from navbar toggle:', error);
    }

    if (isSidePanel) {
      // Switch to popup mode
      try {
        // Attempt to open the popup - this requires a user gesture (which we have)
        // and a recent version of Chrome (127+)
        type ChromeActionWithOpenPopup = {
          openPopup?: () => Promise<void>;
        };
        const actionWithOpenPopup = chrome.action as ChromeActionWithOpenPopup | undefined;

        if (actionWithOpenPopup?.openPopup) {
          await actionWithOpenPopup.openPopup();
        }
        // Close the side panel
        window.close();
      } catch (error) {
        secureLogger.error('Failed to open popup', error);
      }
    } else {
      // Switch to side panel mode
      if (chrome.sidePanel && chrome.windows) {
        try {
          const browserWindow = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
          if (browserWindow.id) {
            await chrome.sidePanel.open({ windowId: browserWindow.id });
            window.close();
          }
        } catch (error) {
          secureLogger.error('Failed to open side panel', error);
        }
      }
    }
  }, [isSidePanel]);

  const handleNetworkChange = useCallback(async (newNetwork: 'test' | 'main') => {
    if (newNetwork !== network) {
      try {
        await setNetwork(newNetwork);
        setShowNetworkSelector(false);
      } catch (error) {
        secureLogger.error('Failed to switch network:', error);
      }
    }
  }, [network, setNetwork]);

  useEffect(() => {
    if (!showNetworkSelector) {
      return;
    }

    const handleClickOutside = (event: Event) => {
      if (!networkSelectorRef.current) {
        return;
      }

      const target = event.target as Node | null;
      if (!target) {
        return;
      }

      if (!networkSelectorRef.current.contains(target)) {
        setShowNetworkSelector(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [showNetworkSelector, setShowNetworkSelector]);

  const handleDeveloperBack = useCallback(() => {
    // If we came from Manage Tokens (via token detail), go back to Manage Tokens
    if (selectedToken) {
      setSelectedToken(null);
      goToView('manage-tokens');
    } else {
      // Otherwise go back to overview
      goToView('overview');
    }
  }, [goToView, selectedToken]);


  const handleContactsBack = useCallback(() => {
    setContactPrefillAddress(null);
    goToView('overview');
  }, [goToView]);

  const handleTabChange = useCallback(
    (tab: 'tokens' | 'storage' | 'history') => {
      secureLogger.debug('[WALLET POPUP] Tab change to:', tab);
      setActiveTab(tab);
      if (tab === 'history') {
        setHistoryMounted(true);
      }
      // Refresh token data when switching to tokens tab
      if (tab === 'tokens') {
        void loadTokenData();
      }
    },
    [loadTokenData],
  );

  // Calculate total wallet value

  const renderTokenCard = React.useCallback(
    (token: TokenRow) => {
      let tokenIcon = token.metadata ? getTokenIconFromMetadata(token.metadata) : null;
      if (!tokenIcon && token.ticker === 'KTA') {
        tokenIcon = getBaseTokenIcon();
      }

      const fallbackIcon = !tokenIcon ? createFallbackTokenIcon(token.ticker || 'T') : null;
      const iconSrc = tokenIcon
        ? getTokenIconDataUrl(tokenIcon)
        : fallbackIcon
          ? getTokenIconDataUrl(fallbackIcon)
          : null;
      const fallbackLabel = token.ticker?.substring(0, 2).toUpperCase() || 'T';
      const displayName =
        (token.name === 'Keeta Token' || token.name === 'Keeta' || token.name === 'KeetaNet Base Token for the Network') && token.ticker === 'KTA' ? 'Keeta' : token.name || 'Unknown';
      const formattedAmount = formatBalance(
        token.amount || BigInt(0),
        token.decimals || 0,
        token.fieldType || 'decimals',
        token.ticker
      );

      const handleTokenClick = () => {
        // Navigate to send flow with this token pre-selected
        setSelectedTokenForSend(token.token);
        // Use goToView to ensure proper forward animation
        setSendPrefill(null);
        goToView('send');
      };

      return (
        <div
          className="token-card token-card--clickable"
          key={token.token}
          onClick={handleTokenClick}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleTokenClick();
            }
          }}
        >
          <div className="token-card-icon">
            {iconSrc ? (
              <img src={iconSrc} alt={`${token.ticker || 'Token'} icon`} />
            ) : (
              <div className="token-card-fallback">
                <span>{fallbackLabel}</span>
              </div>
            )}
          </div>
          <div className="token-card-meta">
            <span className={`token-card-name ${token.ticker === 'KTA' ? 'text-yellow-400' : ''}`}>{displayName}</span>
            {token.ticker ? <span className="token-card-symbol">{token.ticker}</span> : null}
          </div>
          <div className="token-card-amount">
            <span className="token-card-amount-value">{formattedAmount}</span>
            {token.ticker ? <span className="token-card-amount-ticker">{token.ticker}</span> : null}
          </div>
        </div>
      );
    },
    [goToView, setSelectedTokenForSend, setSendPrefill, formatBalance],
  );


  if (!account) return null;

  const renderView = (view: DashboardView, options?: { isPrevious?: boolean }) => {
    if (view === 'preferences') {
      return <Preferences onClose={() => goToView('overview')} />;
    }

    if (view === 'settings') {
      return (
        <SettingsPanel
          onClose={() => goToView('overview')}
          onWalletDeleted={() => {
            goToView('overview');
            disconnect();
          }}
        />
      );
    }

    if (view === 'contacts') {
      return <ContactsPage onBack={handleContactsBack} onAddContact={() => goToView('add-contact')} />;
    }

    if (view === 'certificates') {
      return <Certificates onBack={handleContactsBack} />;
    }

    if (view === 'connected-dapps') {
      return <ConnectedDapps onBack={handleConnectedDappsBack} />;
    }


    if (view === 'add-contact') {
      return (
        <AddContact
          onBack={handleAddContactBack}
          onComplete={handleAddContactComplete}
          initialAddress={contactPrefillAddress}
        />
      );
    }

    if (view === 'buy-fiat') {
      return <BuyOnRamp onBack={handleBuyFiatBack} />;
    }

    if (view === 'buy-coffee') {
      return <BuyCoffee onBack={handleBuyCoffeeBack} onSubmitTip={handleSubmitTip} client={client || undefined} baseTokenAddress={baseTokenAddress} />;
    }

    if (view === 'send') {
      return (
        <SendFlow
          accountAddress={address}
          tokens={tokens}
          malformedTokens={malformedTokens}
          baseTokenAddress={baseTokenAddress}
          selectedTokenAddress={selectedTokenForSend}
          initialToAddress={sendPrefill?.to}
          initialToName={sendPrefill?.name}
          initialAmount={sendPrefill?.amount}
          initialStep={sendPrefill?.initialStep}
          initialReviewData={sendPrefill?.reviewData as ReviewData | undefined}
          onInitialDataApplied={() => setSendPrefill(null)}
          onClose={handleCloseSendFlow}
          onComplete={async () => {
            lastWalletEventTimestampRef.current = Date.now();
            await loadTokenData({ force: true });
          }}
          onNavigateToAddContact={handleNavigateToAddContact}
          onNavigateToSettings={() => goToView('settings')}
        />
      );
    }

    if (view === 'swap') {
      return (
        <Swap
          onBack={() => goToView('overview', { direction: 'backward' })}
          tokens={tokens}
          baseTokenAddress={baseTokenAddress}
          onNavigateToAddResolver={() => goToView('add-resolver')}
        />
      );
    }

    if (view === 'add-resolver') {
      return (
        <AddResolver
          onBack={() => goToView('swap', { direction: 'backward' })}
          onComplete={() => goToView('swap', { direction: 'backward' })}
          initialAddress={null}
        />
      );
    }

    if (view === 'manage-tokens') {
      return (
        <ManageTokens
          onBack={handleManageTokensBack}
          onNavigateToTokenDetail={handleNavigateToTokenDetail}
          onSendToken={handleSendToken}
        />
      );
    }

    if (view === 'create-token') {
      return <CreateToken onBack={handleCreateTokenBack} />;
    }

    if (view === 'developer') {
      const isPrevious = options?.isPrevious ?? false;
      return (
        <DeveloperTools
          key={`developer-${isPrevious ? 'previous' : 'current'}`}
          onBack={handleDeveloperBack}
          initialView={!isPrevious && selectedToken ? 'token-detail' : 'main'}
          selectedToken={!isPrevious ? selectedToken : null}
          onNavigateToAddContact={handleNavigateToAddContact}
        />
      );
    }

    return (
      <>
        <Modal
          open={showReceiveModal}
          onClose={handleCloseReceiveModal}
          title="Receive"
        >
          <div className="receive-modal">
            <div className="receive-modal-header">
              <div className="send-section-header" style={{ marginBottom: 8 }}>
                <span className="token-field-label">Your address</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%' }}>
                <div className="journey-wallet-address" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {address}
                </div>
                <Button
                  type="button"
                  variant="surface"
                  size="compact"
                  onClick={handleCopyAddressInModal}
                  style={{ flexShrink: 0, padding: '8px' }}
                  title={receiveCopied ? 'Copied!' : 'Copy address'}
                >
                  {receiveCopied ? <Check size={16} /> : <Copy size={16} />}
                </Button>
              </div>
            </div>

            <div className="dashboard-section" style={{ marginTop: 16 }}>
              <TabsList aria-label="Receive Tabs" style={{ justifyContent: 'center' }}>
                <TabTrigger
                  isActive={receiveTab === 'address'}
                  id="receive-tab-address"
                  aria-controls="receive-tabpanel-address"
                  onClick={() => {
                    setReceiveTab('address');
                    setShowPaymentQr(false);
                  }}
                >
                  Address
                </TabTrigger>
                <TabTrigger
                  isActive={receiveTab === 'payment'}
                  id="receive-tab-payment"
                  aria-controls="receive-tabpanel-payment"
                  onClick={() => {
                    setReceiveTab('payment');
                    setShowPaymentQr(false);
                  }}
                >
                  Payment Request
                </TabTrigger>
                <TabTrigger
                  isActive={receiveTab === 'anchor'}
                  id="receive-tab-anchor"
                  aria-controls="receive-tabpanel-anchor"
                  onClick={() => {
                    setReceiveTab('anchor');
                    setShowPaymentQr(false);
                  }}
                >
                  Anchor
                </TabTrigger>
              </TabsList>
            </div>

            <div className="dashboard-tab-content" style={{ marginTop: 12 }}>
              <section
                role="tabpanel"
                id="receive-tabpanel-address"
                aria-labelledby="receive-tab-address"
                hidden={receiveTab !== 'address'}
              >
                <div
                  className="token-tab-container"
                  style={{
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    paddingTop: '24px',
                    paddingBottom: '24px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                      <QRCode
                        value={address || ' '}
                        size={180}
                        id="receive-address-qr"
                      />
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                      <Button
                        type="button"
                        variant="surface"
                        size="compact"
                        onClick={handleDownloadReceiveQr}
                        style={{ padding: '8px 12px', height: '36px' }}
                        disabled={!address}
                      >
                        <Download size={16} />
                        <span style={{ marginLeft: 4 }}>Download</span>
                      </Button>
                      <Button
                        type="button"
                        variant="surface"
                        size="compact"
                        onClick={handleShareReceive}
                        style={{ padding: '8px 12px', height: '36px' }}
                        disabled={!address}
                      >
                        <Share2 size={16} />
                        <span style={{ marginLeft: 4 }}>Share</span>
                      </Button>
                    </div>
                  </div>
                </div>
              </section>

              <section
                role="tabpanel"
                id="receive-tabpanel-payment"
                aria-labelledby="receive-tab-payment"
                hidden={receiveTab !== 'payment'}
              >
                <div className="token-tab-container" style={{ paddingTop: 12 }}>
                  <div className="token-form-fields" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div className="send-section-header">
                      <span className="token-field-label">{showPaymentQr ? 'Payment Request' : 'Amount (optional)'}</span>
                      {showPaymentQr ? (
                        <Button
                          type="button"
                          variant="surface"
                          size="compact"
                          onClick={() => setShowPaymentQr(false)}
                        >
                          Change amount
                        </Button>
                      ) : null}
                    </div>
                    {!showPaymentQr ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div className="send-amount-input-container" style={{ flex: 1 }}>
                          <Input
                            type="text"
                            value={receiveAmount}
                            onChange={handleReceiveAmountChange}
                            className="send-amount-input receive-amount-input"
                            placeholder="0.00"
                            autoComplete="off"
                            inputMode="decimal"
                          />
                          <div className="send-token-selector">
                            {(() => {
                              const baseInfo = getBaseTokenInfo();
                              const baseIcon = getBaseTokenIcon();
                              const iconSrc = baseIcon ? getTokenIconDataUrl(baseIcon) : null;
                              const fallbackLabel =
                                typeof baseInfo.symbol === 'string' && baseInfo.symbol.length > 0
                                  ? baseInfo.symbol.slice(0, 2).toUpperCase()
                                  : 'K';

                              return (
                                <>
                                  <div className="send-token-icon">
                                    {iconSrc ? (
                                      <img src={iconSrc} alt={`${baseInfo.symbol} icon`} />
                                    ) : (
                                      <div className="send-token-fallback" aria-hidden="true">
                                        {fallbackLabel}
                                      </div>
                                    )}
                                  </div>
                                  <span className="send-token-symbol">{baseInfo.symbol}</span>
                                </>
                              );
                            })()}
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="surface"
                          size="compact"
                          onClick={() => setShowPaymentQr(true)}
                          disabled={!address}
                          style={{ flexShrink: 0, padding: '8px', height: '40px' }}
                          title="Show payment QR"
                        >
                          <QrCode size={20} />
                        </Button>
                      </div>
                    ) : null}
                    {showPaymentQr ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div className="send-amount-input-container" style={{ flex: 1 }}>
                          <div className="journey-wallet-summary" style={{ marginBottom: 0 }}>
                            <div className="journey-wallet-address">
                              {(() => {
                                const baseInfo = getBaseTokenInfo();
                                const trimmed = receiveAmount.trim();
                                if (trimmed) {
                                  return `Request ${trimmed} ${baseInfo.symbol}`;
                                }
                                return `Request ${baseInfo.symbol}`;
                              })()}
                            </div>
                          </div>
                        </div>
                      </div>
                    ) : null}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'center',
                        marginTop: '12px',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 12,
                        }}
                      >
                        <div className="receive-payment-qr-frame">
                          {showPaymentQr ? (
                            <QRCode
                              value={generatePaymentRequestValue() || address}
                              size={180}
                              id="receive-payment-qr"
                            />
                          ) : (
                            <div style={{ width: 180, height: 180 }} />
                          )}
                        </div>
                        <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                          <Button
                            type="button"
                            variant="surface"
                            size="compact"
                            onClick={handleDownloadReceiveQr}
                            style={{ padding: '8px 12px', height: '36px' }}
                            disabled={!address || !showPaymentQr}
                          >
                            <Download size={16} />
                            <span style={{ marginLeft: 4 }}>Download</span>
                          </Button>
                          <Button
                            type="button"
                            variant="surface"
                            size="compact"
                            onClick={handleShareReceive}
                            style={{ padding: '8px 12px', height: '36px' }}
                            disabled={!address || !showPaymentQr}
                          >
                            <Share2 size={16} />
                            <span style={{ marginLeft: 4 }}>Share</span>
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
              <section
                role="tabpanel"
                id="receive-tabpanel-anchor"
                aria-labelledby="receive-tab-anchor"
                hidden={receiveTab !== 'anchor'}
              >
                <div className="token-tab-container" style={{ paddingTop: 12 }}>
                  {network !== 'main' ? (
                    <div className="journey-wallet-summary" style={{ marginBottom: 0 }}>
                      <div className="journey-wallet-address">
                        Asset Movement Anchor is only available on Keeta Mainnet. Switch network to use this feature.
                      </div>
                    </div>
                  ) : (
                    <div className="token-form-fields" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div className="send-section-header">
                        <span className="token-field-label">Asset Movement Anchor</span>
                      </div>
                      <div className="journey-wallet-summary" style={{ marginBottom: 0 }}>
                        <div className="journey-wallet-address">
                          Get a Base (EVM) deposit address that will bridge supported tokens into this Keeta wallet.
                        </div>
                      </div>
                      <div className="journey-wallet-summary" style={{ marginBottom: 0 }}>
                        <div className="journey-wallet-address">
                          Route: Base → Keeta
                        </div>
                      </div>
                      <div>
                        <Button
                          type="button"
                          variant="surface"
                          size="compact"
                          onClick={handleCreateAnchorDepositAddress}
                          disabled={
                            anchorLoading ||
                            !assetMovementClient ||
                            !baseTokenAddress ||
                            !address
                          }
                          style={{ padding: '8px 12px', height: '40px' }}
                        >
                          {anchorLoading ? 'Generating…' : 'Generate Anchor Address'}
                        </Button>
                      </div>
                      {anchorError && (
                        <div className="journey-wallet-address text-error">
                          {anchorError}
                        </div>
                      )}
                      {anchorDepositAddress && (
                        <>
                          <div className="send-section-header">
                            <span className="token-field-label">Anchor deposit address (Base)</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div
                              className="journey-wallet-address"
                              style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                            >
                              {anchorDepositAddress}
                            </div>
                            <Button
                              type="button"
                              variant="surface"
                              size="compact"
                              onClick={handleCopyAnchorAddress}
                              style={{ flexShrink: 0, padding: '8px' }}
                              title={anchorCopied ? 'Copied!' : 'Copy anchor address'}
                            >
                              {anchorCopied ? <Check size={16} /> : <Copy size={16} />}
                            </Button>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', marginTop: '16px' }}>
                            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
                              <QRCode
                                value={anchorDepositAddress}
                                size={180}
                              />
                            </div>
                          </div>
                          <div className="send-section-header" style={{ marginTop: 16 }}>
                            <span className="token-field-label">Recent anchor transfers</span>
                            <Button
                              type="button"
                              variant="surface"
                              size="compact"
                              onClick={handleRefreshAnchorTransactions}
                              disabled={anchorTransactionsLoading}
                            >
                              {anchorTransactionsLoading ? 'Refreshing…' : 'Refresh'}
                            </Button>
                          </div>
                          {anchorTransactionsLoading && (
                            <div className="journey-wallet-address">
                              Loading recent transfers…
                            </div>
                          )}
                          {!anchorTransactionsLoading && anchorTransactionsError && (
                            <div className="journey-wallet-address text-error">
                              {anchorTransactionsError}
                            </div>
                          )}
                          {!anchorTransactionsLoading && !anchorTransactionsError && anchorTransactions && anchorTransactions.length === 0 && (
                            <div className="journey-wallet-address">
                              No recent transfers for this anchor address yet.
                            </div>
                          )}
                          {!anchorTransactionsLoading && !anchorTransactionsError && anchorTransactions && anchorTransactions.length > 0 && (
                            <div className="journey-wallet-summary" style={{ marginTop: 8 }}>
                              {anchorTransactions.map((tx) => (
                                <div key={tx.id} className="journey-wallet-address">
                                  {formatAnchorLocation(tx.from.location)} → {formatAnchorLocation(tx.to.location)} · {tx.from.value} → {tx.to.value} · {tx.status}
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              </section>
            </div>
          </div>
        </Modal>

        <div className="dashboard-view">
          <div className="dashboard-navbar">
            <Profile
              onSelectContacts={handleOpenContacts}
              onSelectCertificates={handleOpenCertificates}
              onSelectConnectedDapps={handleOpenConnectedDapps}
              onSelectCreateToken={handleShowCreateToken}
              onSelectManageTokens={handleShowManageTokens}
              onSelectSettings={() => goToView('settings')}
              onSelectPreferences={() => goToView('preferences')}
              onSelectLock={() => {
                lockSession();
              }}
              onSelectBuyCoffee={handleOpenBuyCoffee}
              onSelectLogout={() => {
                disconnect();
              }}
              onRecoverFromVotingConflict={handleRecoverFromVotingConflict}
              recoveryLoading={recoveryLoading}
              recoveryCompleted={recoveryCompleted}
            />
            <div className="dashboard-navbar-right">
              <div ref={networkSelectorRef} style={{ position: 'relative' }}>
                <div className="network-selector-compact" onClick={() => setShowNetworkSelector(!showNetworkSelector)}>
                  <div className={`network-status-dot ${isConnected ? 'connected' : 'disconnected'}`} />
                  <div className="network-content">{NETWORK_LABELS[network]}</div>
                  <ChevronDown size={12} />
                </div>
                {showNetworkSelector && (
                  <div className="network-dropdown">
                    {(['test', 'main'] as const).map((net) => (
                      <div
                        key={net}
                        className={`network-option ${network === net ? 'selected' : ''}`}
                        onClick={() => handleNetworkChange(net)}
                      >
                        <div className="network-option-content">
                          <div className="network-option-label">{NETWORK_LABELS[net]}</div>
                          {network === net && <Check size={16} />}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="side-panel-trigger" onClick={handleToggleViewMode} title={isSidePanel ? "Switch to Popup" : "Open Side Panel"}>
                {isSidePanel ? <Minimize2 size={20} /> : <PanelRight size={20} />}
              </div>
            </div>
          </div>
          <div className="dashboard-overview-scroll">
            <div className="balance-container flex-shrink-0 dashboard-section">
              <div className="balance-row">
                <div className="balance-display">{balance} KTA</div>
              </div>
              <div className="balance-subtitle">
                {(() => {
                  if (!baseTokenBalanceInfo || !ktaPriceData) {
                    return (
                      <>
                        <span className="text-gray-300">$0.00</span>
                        <span className="ml-2 text-gray-400">(+0.00% 24h)</span>
                      </>
                    );
                  }

                  const ktaData = formatKtaWithUsdValue(
                    baseTokenBalanceInfo.amount,
                    ktaPriceData,
                    baseTokenBalanceInfo.decimals,
                    baseTokenBalanceInfo.fieldType,
                  );

                  return (
                    <>
                      <span className="text-gray-300">{ktaData.usdValue}</span>
                      <span className={`ml-2 ${ktaData.changeColor}`}>{ktaData.change24h}</span>
                    </>
                  );
                })()}
              </div>
            </div>

            <div className="action-row flex-shrink-0 dashboard-section">
              <ActionButton
                label="Receive"
                icon={<QrCode size={16} />}
                fullWidth
                layout="stacked"
                variant="surface"
                onClick={handleReceiveClick}
              />
              <ActionButton
                label="Send"
                icon={<Send size={16} />}
                fullWidth
                layout="stacked"
                variant="surface"
                onClick={handleOpenSendFlow}
              />
              <ActionButton
                label="Swap"
                icon={<ArrowLeftRight size={16} />}
                fullWidth
                layout="stacked"
                variant="surface"
                onClick={handleOpenSwap}
              />
              <ActionButton
                label="Buy"
                icon={<CreditCard size={16} />}
                fullWidth
                layout="stacked"
                variant="surface"
                onClick={handleOpenFiatOnRamp}
              />
            </div>

            <div className="dashboard-section">
              <TabsList aria-label="Dashboard Tabs">
                <TabTrigger
                  isActive={activeTab === 'tokens'}
                  id="dashboard-tab-tokens"
                  aria-controls="dashboard-tabpanel-tokens"
                  onClick={() => handleTabChange('tokens')}
                >
                  Tokens
                </TabTrigger>
                <TabTrigger
                  isActive={activeTab === 'storage'}
                  id="dashboard-tab-storage"
                  aria-controls="dashboard-tabpanel-storage"
                  onClick={() => handleTabChange('storage')}
                >
                  Storage
                </TabTrigger>
                <TabTrigger
                  isActive={activeTab === 'history'}
                  id="dashboard-tab-history"
                  aria-controls="dashboard-tabpanel-history"
                  onClick={() => handleTabChange('history')}
                >
                  History
                </TabTrigger>
              </TabsList>
            </div>

            <div className="dashboard-tab-content">
              <section
                role="tabpanel"
                id="dashboard-tabpanel-tokens"
                aria-labelledby="dashboard-tab-tokens"
                hidden={activeTab !== 'tokens'}
              >
                <div className="virtualized-card-list token-tab-container">
                  <div className="token-card-list" aria-busy={loading} aria-live="polite">
                    {loading ? (
                      skeletonItems
                    ) : tokens.length === 0 && malformedTokens.length === 0 ? (
                      <div className="virtual-table-empty">
                        No tokens found in this wallet
                      </div>
                    ) : (
                      <>
                        {tokens.map(renderTokenCard)}
                        {malformedTokens.map(renderTokenCard)}
                      </>
                    )}
                  </div>
                </div>
              </section>

              <section
                role="tabpanel"
                id="dashboard-tabpanel-storage"
                aria-labelledby="dashboard-tab-storage"
                hidden={activeTab !== 'storage'}
              >
                <Storage />
              </section>

              <section
                role="tabpanel"
                id="dashboard-tabpanel-history"
                aria-labelledby="dashboard-tab-history"
                hidden={activeTab !== 'history'}
              >
                {historyMounted ? <History /> : null}
              </section>
            </div>
          </div>
        </div>
      </>
    );
  };

  const handleBottomNavNavigate = (navView: BottomNavView) => {
    switch (navView) {
      case 'overview':
        goToView('overview');
        break;
      case 'inbox':
        // Placeholder for Inbox - mapping to contacts for now or just staying on current view with a toast?
        // For now, let's map to contacts as a placeholder or maybe 'connected-dapps'
        goToView('contacts');
        break;
      case 'profile':
        // Mapping Profile to Developer tools for now as it contains account-level management
        goToView('developer');
        break;
      case 'settings':
        goToView('settings');
        break;
      case 'contacts':
        goToView('contacts');
        break;
    }
  };

  const stageClasses = ['dashboard-stage', 'sliding-stage'];
  if (isViewAnimating) stageClasses.push('dashboard-stage--animating', 'sliding-stage--animating');

  return (
    <>
      <div className="dashboard card card--full">
        <div className={stageClasses.join(' ')} data-direction={viewDirection}>
          <div className="dashboard-panel dashboard-panel--current sliding-panel sliding-panel--current">
            {renderView(activeView)}
          </div>
          {isViewAnimating && previousView ? (
            <div className="dashboard-panel dashboard-panel--previous sliding-panel sliding-panel--previous">
              {renderView(previousView, { isPrevious: true })}
            </div>
          ) : null}
        </div>
        {isSidePanel && (
          <React.Suspense fallback={null}>
            <BottomNavbar
              activeView={
                activeView === 'overview' ? 'overview' :
                  activeView === 'contacts' ? 'contacts' :
                    activeView === 'settings' ? 'settings' :
                      activeView === 'developer' ? 'profile' :
                        'overview' // Default fallback
              }
              onNavigate={handleBottomNavNavigate}
            />
          </React.Suspense>
        )}
      </div>
    </>
  );
}









