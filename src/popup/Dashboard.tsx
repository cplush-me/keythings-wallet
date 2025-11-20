import React, { useCallback, useState, useEffect, useRef } from 'react';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import type { TokenMetadata } from '~/lib/keeta-provider';
import type { TokenInfo, TokenRow, TokenFieldType } from '~/types/token';
import { useTokenBalance } from '~/lib/use-token-balance';
import Storage from './Storage';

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
} from 'lucide-react';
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
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION, type SlideDirection } from './hooks/useSlidingPanels';
import ActionButton from './components/ActionButton';
import SkeletonCard from './components/SkeletonCard';
import Profile from './Profile';
import SettingsPanel from './Settings';
import SendFlow, { prepareTipReviewData, type ReviewData } from './SendFlow';
import ContactsPage from './Contacts';
import AddContact from './AddContact';
import ConnectedDapps from './ConnectedDapps';
import DeveloperTools from './Developer';
import History from './History';
import ManageTokens from './ManageTokens';
import CreateToken from './CreateToken';
import BuyCoffee, { KEYTHINGS_TIP_ADDRESS } from './BuyCoffee';
import type { BottomNavView } from './components/BottomNavbar';
const BottomNavbar = React.lazy(() => import('./components/BottomNavbar'));


const VIEW_TRANSITION_DURATION = SLIDING_PANEL_TRANSITION_DURATION;
const TOKEN_REFRESH_DEBOUNCE_MS = 5000;


type DashboardView =
  | 'overview'
  | 'manage-tokens'
  | 'create-token'
  | 'settings'
  | 'contacts'
  | 'connected-dapps'
  | 'developer'
  | 'send'
  | 'add-contact'
  | 'buy-coffee';

const TOKEN_SKELETON_COUNT = 6;
const VIEW_HIERARCHY: readonly DashboardView[] = [
  'overview',
  'manage-tokens',
  'create-token',
  'buy-coffee',
  'contacts',
  'connected-dapps',
  'developer',
  'add-contact',
  'send',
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

  const clearAddContactSourceTimeoutRef = useRef<number | null>(null);
  const copyResetTimeoutRef = useRef<number | null>(null);
  const recoveryResetTimeoutRef = useRef<number | null>(null);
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
  const [addressCopied, setAddressCopied] = useState(false);
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryCompleted, setRecoveryCompleted] = useState(false);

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
      if (copyResetTimeoutRef.current) {
        clearTimeout(copyResetTimeoutRef.current);
        copyResetTimeoutRef.current = null;
      }
      if (recoveryResetTimeoutRef.current) {
        clearTimeout(recoveryResetTimeoutRef.current);
        recoveryResetTimeoutRef.current = null;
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

  const handleReceiveClick = useCallback(async () => {
    if (!account?.publicKeyString) {
      secureLogger.error('No account address available when copying to clipboard');
      return;
    }

    try {
      await copyTextToClipboardSecure(account.publicKeyString.toString());
      setAddressCopied(true);
      if (copyResetTimeoutRef.current) {
        clearTimeout(copyResetTimeoutRef.current);
      }
      // Reset the copied state after 2 seconds
      copyResetTimeoutRef.current = window.setTimeout(() => {
        setAddressCopied(false);
        copyResetTimeoutRef.current = null;
      }, 2000);
      secureLogger.debug('Address copied to clipboard', {
        address: account.publicKeyString.toString(),
      });
    } catch (error) {
      secureLogger.error('Failed to copy address to clipboard', error);
    }
  }, [account?.publicKeyString]);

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

  const handleOpenConnectedDapps = useCallback(() => {
    goToView('connected-dapps');
  }, [goToView]);

  const handleConnectedDappsBack = useCallback(() => {
    goToView('overview');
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
        <div className="dashboard-view">
          <div className="dashboard-navbar">
            <Profile
              onSelectContacts={handleOpenContacts}
              onSelectConnectedDapps={handleOpenConnectedDapps}
              onSelectCreateToken={handleShowCreateToken}
              onSelectManageTokens={handleShowManageTokens}
              onSelectSettings={() => goToView('settings')}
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
              <div style={{ position: 'relative' }}>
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
                label={addressCopied ? "Copied!" : "Receive"}
                icon={addressCopied ? <Check size={16} /> : <QrCode size={16} />}
                fullWidth
                variant="surface"
                onClick={handleReceiveClick}
              />
              <ActionButton
                label="Send"
                icon={<Send size={16} />}
                fullWidth
                variant="surface"
                onClick={handleOpenSendFlow}
              />
            </div>

            <div className="dashboard-section">
              <nav className="modern-tabs" role="tablist" aria-label="Dashboard Tabs">
                {activeTab === 'tokens' ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected="true"
                    id="dashboard-tab-tokens"
                    aria-controls="dashboard-tabpanel-tokens"
                    tabIndex={0}
                    onClick={() => handleTabChange('tokens')}
                    className={`modern-tab modern-tab--active`.trim()}
                  >
                    Tokens
                  </button>
                ) : (
                  <button
                    type="button"
                    role="tab"
                    aria-selected="false"
                    id="dashboard-tab-tokens"
                    aria-controls="dashboard-tabpanel-tokens"
                    tabIndex={-1}
                    onClick={() => handleTabChange('tokens')}
                    className={`modern-tab`}
                  >
                    Tokens
                  </button>
                )}

                {activeTab === 'storage' ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected="true"
                    id="dashboard-tab-storage"
                    aria-controls="dashboard-tabpanel-storage"
                    tabIndex={0}
                    onClick={() => setActiveTab('storage')}
                    className="modern-tab modern-tab--active"
                  >
                    Storage
                  </button>
                ) : (
                  <button
                    type="button"
                    role="tab"
                    aria-selected="false"
                    id="dashboard-tab-storage"
                    aria-controls="dashboard-tabpanel-storage"
                    tabIndex={-1}
                    onClick={() => setActiveTab('storage')}
                    className="modern-tab"
                  >
                    Storage
                  </button>
                )}

                {activeTab === 'history' ? (
                  <button
                    type="button"
                    role="tab"
                    aria-selected="true"
                    id="dashboard-tab-history"
                    aria-controls="dashboard-tabpanel-history"
                    tabIndex={0}
                    onClick={() => handleTabChange('history')}
                    className={`modern-tab modern-tab--active`.trim()}
                  >
                    History
                  </button>
                ) : (
                  <button
                    type="button"
                    role="tab"
                    aria-selected="false"
                    id="dashboard-tab-history"
                    aria-controls="dashboard-tabpanel-history"
                    tabIndex={-1}
                    onClick={() => handleTabChange('history')}
                    className={`modern-tab`}
                  >
                    History
                  </button>
                )}


              </nav>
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









