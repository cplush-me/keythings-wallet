import React, { useCallback, useState, useEffect, useRef, useMemo } from 'react';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import type { TokenMetadata } from '~/lib/keeta-provider';
import type { TokenInfo, TokenRow, TokenFieldType } from '~/types/token';

import { useTokenBalance, useTokenBalancesQuery } from '~/lib/use-token-balance';
import { tokenSnapshotKey } from '~/features/tokens/model/token-snapshot-key';
import { useInboxUnreadCount } from '~/lib/use-inbox-unread';
import Storage from './Storage';
import { Button, Switch, Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@keythings/extension-ui';
import { useI18n } from '~/lib/i18n';


const NETWORK_LABELS: Record<'test' | 'main', string> = {
	test: 'Keeta Testnet',
	main: 'Keeta Mainnet'
};
const NETWORK_ICON_COLORS: Record<'test' | 'main', string> = {
	test: '#FACC15',
	main: '#14B8A6'
};
const NETWORK_OPTIONS: Array<{ id: 'test' | 'main'; label: string }> = [
	{ id: 'test', label: NETWORK_LABELS.test },
	{ id: 'main', label: NETWORK_LABELS.main }
];
import { Messages } from './Messages';
import { Conversation } from './Conversation';
import { ComposeMessage } from './ComposeMessage';
import {
	Inbox,
	Send,
	QrCode,
	ChevronDown,
	Check,
	PanelRight,
	Minimize2,
	ArrowLeftRight,
	ArrowUpDown,
	CreditCard,
	Copy,
	Download,
	Network,
	Server,
	Share2,
	Wallet,
	UserRoundPlus,
	Plus,
	HardDrive,
	Coins,
	Database,
	History as HistoryIcon,
	Sparkles,
	RefreshCw,
	Loader2,
	BadgeCheck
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
import { getCryptoIconUrl } from './lib/assets';
import { getDefaultResolverTokens } from '~/lib/resolvers';
import { useTokenService } from '~/lib/use-token-service';
import { processTokenMetadata } from '~/lib/token-service';
import type { NormalizedBalance } from '~/lib/keeta-provider';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { secureLogger } from '~/lib/secure-logger';
import type { WalletDefaultLayout } from '~/lib/settings';
import { getWalletSettings, saveWalletSettings } from '~/lib/settings';
import { sanitizeAndReportInput } from '~/lib/ui-security';
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION, type SlideDirection } from './hooks/useSlidingPanels';
import ActionButton from './components/ActionButton';
import { PopupShellAction } from './components/PopupShellAction';
import SkeletonCard from './components/SkeletonCard';
import { PopupPageHeader } from './components/PopupPageHeader';
import Profile from './Profile';
import Certificates from './Certificates';
import SettingsPanel from './Settings';
import SendFlow, { type ReviewData, type SendStep } from './SendFlow';
import ContactsPage from './Contacts';
import AddContact from './AddContact';
import AddResolver from './AddResolver';
import ConnectedDapps from './ConnectedDapps';
import ManageStorage from './ManageStorage';
import DeveloperTools from './Developer';
import History from './History';
import ManageTokens from './ManageTokens';
import CreateToken from './CreateToken';
import BuyOnRamp from './BuyOnRamp';
import Swap from './Swap';
import CreateStorage from './CreateStorage';
import StorageDetail from './StorageDetail';
import ReceiveFlow from './ReceiveFlow';
import SupportedTokens from './SupportedTokens';
import ProfilePage from './ProfilePage';
import EditProfile from './EditProfile';
import BottomNavbar, { type BottomNavView } from './components/BottomNavbar';
import { safeParseJsonSimple } from '~/lib/safe-json';
import { useHistoryUnseenQuery } from '~/lib/use-history-unseen';
import { useConnectedOrigins } from './hooks/useConnectedOrigins';
import { Schema, Either, ParseResult, Effect, FiberId } from 'effect';

import { normalizeAccountPublicKey } from '~/lib/public-key-utils';

const canSendRuntimeMessage = (): boolean =>
	typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function';

const HISTORY_SYNC_THROTTLE_MS = 10_000;

type InboxDebugDetails = { [key: string]: unknown };
type InboxDebugEntry = { ts: number; label: string; details?: InboxDebugDetails };
const inboxDebugSink = globalThis as typeof globalThis & { __inboxDebug?: InboxDebugEntry[] };
const logInboxDebug = (label: string, details?: InboxDebugDetails): void => {
	try {
		if (!Array.isArray(inboxDebugSink.__inboxDebug)) {
			inboxDebugSink.__inboxDebug = [];
		}
		inboxDebugSink.__inboxDebug.push({ ts: Date.now(), label, details });
	} catch {
		// Ignore debug sink errors.
	}
	try {
		globalThis.console?.log('[InboxDebug]', label, details ?? {});
	} catch {
		// Ignore console failures.
	}
};

const VIEW_TRANSITION_DURATION = SLIDING_PANEL_TRANSITION_DURATION;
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
	| 'manage-storage'
	| 'storage-detail'
	| 'create-storage'
	| 'settings'
	| 'contacts'
	| 'connected-dapps'
	| 'certificates'
	| 'developer'
	| 'send'
	| 'swap'
	| 'add-contact'
	| 'add-resolver'
	| 'add-resolver'
	| 'receive'
	| 'inbox'
	| 'history'
	| 'buy-fiat'
	| 'profile'
	| 'edit-profile'
	| 'supported-tokens'
	| 'conversation'
	| 'compose-message';

const TOKEN_SKELETON_COUNT = 6;
const DASHBOARD_VIEW_STORAGE_KEY = 'keythings:popup:last-view';
const VIEW_PERSISTENCE_TTL_MS = 30_000; // 30 seconds - view persistence expires after this
const PENDING_VERIFICATION_STORAGE_KEY = 'keythings:certificates:pending-verification';
const LAST_CONVERSATION_STORAGE_KEY = 'keythings:popup:last-conversation';
const StoredConversationSchema = Schema.Struct({
	address: Schema.String.pipe(Schema.minLength(1)),
	timestamp: Schema.optional(Schema.Number)
});

const StoredDashboardViewSchema = Schema.Struct({
	view: Schema.Union(
		Schema.Literal('overview'),
		Schema.Literal('manage-tokens'),
		Schema.Literal('create-token'),
		Schema.Literal('manage-storage'),
		Schema.Literal('storage-detail'),
		Schema.Literal('create-storage'),
		Schema.Literal('certificates'),
		Schema.Literal('contacts'),
		Schema.Literal('connected-dapps'),
		Schema.Literal('developer'),
		Schema.Literal('add-contact'),
		Schema.Literal('send'),
		Schema.Literal('swap'),
		Schema.Literal('add-resolver'),
		Schema.Literal('settings'),
		Schema.Literal('receive'),
		Schema.Literal('inbox'),
		Schema.Literal('history'),
		Schema.Literal('buy-fiat'),
		Schema.Literal('profile'),
		Schema.Literal('edit-profile'),
		Schema.Literal('supported-tokens'),
		Schema.Literal('conversation'),
		Schema.Literal('compose-message')
	),
	timestamp: Schema.optional(Schema.Number)
});

const PendingCertificateSchema = Schema.Struct({
	providerId: Schema.String,
	regionCode: Schema.String,
	requestId: Schema.String,
	timestamp: Schema.optional(Schema.Number),
	attemptCount: Schema.optional(Schema.Number)
});
const VIEW_HIERARCHY: readonly DashboardView[] = [
	'overview',
	'inbox',
	'manage-tokens',
	'create-token',
	'manage-storage',
	'storage-detail',
	'create-storage',
	'certificates',
	'contacts',
	'connected-dapps',
	'developer',
	'add-contact',
	'send',
	'swap',
	'add-resolver',
	'receive',
	'settings',
	'history',
	'profile',
	'edit-profile',
	'supported-tokens',
	'conversation',
	'compose-message'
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
		lockSession,
		isConnected,
		recoverFromVotingConflict
	} = useKeeta(
		state => ({
			client: state.client,
			account: state.account,
			network: state.network,
			setNetwork: state.setNetwork,
			getBalance: state.getBalance,
			disconnect: state.disconnect,
			lockSession: state.lockSession,
			isConnected: state.isConnected,
			recoverFromVotingConflict: state.recoverFromVotingConflict
		}),
		shallow
	);

	const { baseTokenAddress, getTokenMetadata } = useTokenService();
	const { formatBalance } = useTokenBalance();
	const [balance, setBalance] = React.useState<string>('\u2014');
	const initialConversation = React.useMemo<string | null>(() => {
		if (typeof window === 'undefined') {
			return null;
		}

		const raw = window.localStorage.getItem(LAST_CONVERSATION_STORAGE_KEY);
		if (!raw) {
			return null;
		}

		const parsed = safeParseJsonSimple(raw);
		const result = Schema.validateEither(StoredConversationSchema)(parsed);
		if (Either.isLeft(result)) {
			window.localStorage.removeItem(LAST_CONVERSATION_STORAGE_KEY);
			return null;
		}

		const ts = result.right.timestamp;
		if (ts && Date.now() - ts > VIEW_PERSISTENCE_TTL_MS) {
			window.localStorage.removeItem(LAST_CONVERSATION_STORAGE_KEY);
			return null;
		}

		return result.right.address;
	}, []);
	const initialDashboardView = React.useMemo<DashboardView>(() => {
		if (typeof window === 'undefined') {
			return 'overview';
		}

		const pendingRaw = window.localStorage.getItem(PENDING_VERIFICATION_STORAGE_KEY);
		if (pendingRaw) {
			const pendingParsed = Schema.validateEither(PendingCertificateSchema)(safeParseJsonSimple(pendingRaw));
			if (Either.isRight(pendingParsed)) {
				return 'certificates';
			}
		}

		// If we have a recently persisted conversation, prefer resuming it.
		if (initialConversation) {
			return 'conversation';
		}

		const raw = window.localStorage.getItem(DASHBOARD_VIEW_STORAGE_KEY);
		if (!raw) {
			return 'overview';
		}

		const parsed = safeParseJsonSimple(raw);
		const result = Schema.validateEither(StoredDashboardViewSchema)(parsed);

		if (Either.isLeft(result)) {
			return 'overview';
		}

		// Check if persistence has expired (30-second TTL)
		const storedTimestamp = result.right.timestamp;
		if (!storedTimestamp || Date.now() - storedTimestamp > VIEW_PERSISTENCE_TTL_MS) {
			// Clear expired persistence
			window.localStorage.removeItem(DASHBOARD_VIEW_STORAGE_KEY);

			return 'overview';
		}

		// Avoid landing on conversation without a selected thread
		if (result.right.view === 'conversation') {
			return initialConversation ? 'conversation' : 'inbox';
		}

		return result.right.view;
	}, [initialConversation]);

	const {
		active: activeView,
		previous: previousView,
		direction: viewDirection,
		animating: isViewAnimating,
		goTo: goToViewInternal
	} = useSlidingPanels<DashboardView>({
		initial: initialDashboardView,
		order: VIEW_HIERARCHY,
		duration: VIEW_TRANSITION_DURATION
	});
	const {
		data: tokenBalances,
		dataUpdatedAt: tokenBalancesUpdatedAt,
		refetch: refetchTokenBalances
	} = useTokenBalancesQuery({ enabled: activeView === 'overview' });
	const { t } = useI18n();
	const [showNetworkSelector, setShowNetworkSelector] = useState(false);
	const [addContactSource, setAddContactSource] = useState<DashboardView | null>(null);

	const networkSelectorRef = useRef<HTMLDivElement | null>(null);
	const clearAddContactSourceTimeoutRef = useRef<number | null>(null);
	const recoveryResetTimeoutRef = useRef<number | null>(null);
	const receiveCopyTimeoutRef = useRef<number | null>(null);
	const anchorCopyTimeoutRef = useRef<number | null>(null);
	const receiveBackHandlerRef = useRef<() => void>(() => { });
	const baseTokenMetadataCacheRef = useRef<Map<string, { decimalPlaces: number; fieldType: TokenFieldType; ticker: string }>>(
		new Map()
	);
	useEffect(() => {
		if (!showNetworkSelector) {
			return;
		}

		const handleClickOutside = (event: MouseEvent) => {
			if (networkSelectorRef.current && !networkSelectorRef.current.contains(event.target as Node)) {
				setShowNetworkSelector(false);
			}
		};

		const handleEscape = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setShowNetworkSelector(false);
			}
		};

		document.addEventListener('mousedown', handleClickOutside);
		document.addEventListener('keydown', handleEscape);

		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
			document.removeEventListener('keydown', handleEscape);
		};
	}, [showNetworkSelector]);
	const latestTokenRequestRef = useRef<string | null>(null);
	const lastTokenSnapshotRef = useRef<{
		key: string;
		balance: string;
		baseInfo: { amount: bigint; decimalPlaces: number; fieldType: TokenFieldType; ticker: string } | null;
		tokens: TokenRow[];
		malformed: TokenRow[];
	} | null>(null);
	const lastWalletEventTimestampRef = useRef<number>(0);

	// Token data state
	const [tokens, setTokens] = useState<TokenRow[]>([]);
	const [malformedTokens, setMalformedTokens] = useState<TokenRow[]>([]);
	const [loading, setLoading] = useState(false);
	const tokenLoadRunIdRef = useRef(0);
	const [ktaPriceData, setKtaPriceData] = useState<KtaPriceData | null>(null);
	const [baseTokenBalanceInfo, setBaseTokenBalanceInfo] = useState<{
		amount: bigint;
		decimalPlaces: number;
		fieldType: TokenFieldType;
		ticker: string;
	} | null>(null);
	const [contactPrefillAddress, setContactPrefillAddress] = useState<string | null>(null);
	const [sendPrefill, setSendPrefill] = useState<{
		to?: string;
		name?: string;
		amount?: string;
		reviewData?: unknown; // ReviewData type from SendFlow
		initialStep?: SendStep | 'form';
	} | null>(null);

	const [selectedTokenForSend, setSelectedTokenForSend] = useState<string | null>(null);
	const [selectedToken, setSelectedToken] = useState<TokenInfo | null>(null);
	const [selectedStorage, setSelectedStorage] = useState<string | null>(null);
	const [recoveryLoading, setRecoveryLoading] = useState(false);
	const [recoveryCompleted, setRecoveryCompleted] = useState(false);

	const [developerInitialView, setDeveloperInitialView] = useState<'main' | 'manage-storage' | null>(null);
	const [createTokenFooter, setCreateTokenFooter] = useState<React.ReactNode>(null);
	const [createTokenProgress, setCreateTokenProgress] = useState<number | null>(null);
	const [createStorageFooter, setCreateStorageFooter] = useState<React.ReactNode>(null);
	const [manageStorageFooter, setManageStorageFooter] = useState<React.ReactNode>(null);
	const [sendFooter, setSendFooter] = useState<React.ReactNode>(null);
	const [swapFooter, setSwapFooter] = useState<React.ReactNode>(null);
	const [swapProgress, setSwapProgress] = useState<number | null>(null);
	const [receiveFooter, setReceiveFooter] = useState<React.ReactNode>(null);
	const [profileFooter, setProfileFooter] = useState<React.ReactNode>(null);
	const [initialCreatedTokenAddress, setInitialCreatedTokenAddress] = useState<string | null>(null);
	const [selectedConversation, setSelectedConversation] = useState<string | null>(initialConversation);
	const [viewModeFeedback, setViewModeFeedback] = useState<{ type: 'info' | 'error'; message: string } | null>(null);
	const viewModeFeedbackTimeoutRef = useRef<number | null>(null);
	const [conversationHeaderActions, setConversationHeaderActions] = useState<React.ReactNode>(null);
	const [historyHeaderActions, setHistoryHeaderActions] = useState<React.ReactNode>(null);
	// Messaging is always on; the toggle only decides whether sends need
	// confirmation. Session id 1 so the first Inbox mount syncs immediately —
	// previously the sync waited for the power button to bump it.
	const messagingEnabled = true;
	const messagingSessionId = 1;
	const [messagingAutoSend, setMessagingAutoSend] = useState(true);

	useEffect(() => {
		let active = true;
		getWalletSettings()
			.then((settings) => {
				if (active) {
					setMessagingAutoSend(settings.messagingAutoSend);
				}
			})
			.catch((error) => {
				secureLogger.warn('[Dashboard] Failed to load messaging auto-send setting', error);
			});
		return () => {
			active = false;
		};
	}, []);

	const handleToggleAutoSend = useCallback((next: boolean) => {
		setMessagingAutoSend(next);
		void saveWalletSettings({ messagingAutoSend: next }).catch((error) => {
			secureLogger.warn('[Dashboard] Failed to persist messaging auto-send setting', error);
		});
	}, []);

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
				const tokens = await getDefaultResolverTokens(client, network);
				if (!cancelled) {
					setResolverSupportedTokens(tokens);
				}
			} catch (error) {
				secureLogger.warn('Failed to load resolver supported tokens', error);
			}
		};

		void loadResolverTokens();

		return () => {
			cancelled = true;
		};
	}, [client, network]);
	const [inboxSyncing, setInboxSyncing] = useState(false);

	const sortedTokens = useMemo(() => {
		const filtered = tokens.filter(t => (t.amount ?? 0n) > 0n || t.token === baseTokenAddress);
		return filtered.sort((a, b) => {
			// 1. Pin Base Token (KTA)
			const isABase = a.token === baseTokenAddress || a.ticker === 'KTA';
			const isBBase = b.token === baseTokenAddress || b.ticker === 'KTA';

			if (isABase && !isBBase) return -1;
			if (!isABase && isBBase) return 1;

			// 2. Pin Default Resolver Tokens (Blue checkmark)
			const isAResolver = resolverSupportedTokens.has(a.token);
			const isBResolver = resolverSupportedTokens.has(b.token);

			if (isAResolver && !isBResolver) return -1;
			if (!isAResolver && isBResolver) return 1;

			return 0;
		});
	}, [tokens, baseTokenAddress, resolverSupportedTokens]);

	const activeAccountKey = React.useMemo(() => {
		const accountKey = normalizeAccountPublicKey(account) ?? 'anonymous';
		return `${accountKey}:${network ?? 'unknown'}`;
	}, [account, network]);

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
		} finally {
			setRecoveryLoading(false);
		}
	}, [recoverFromVotingConflict]);

	const {
		dapps: connectedDapps,
		loading: connectedDappsLoading,
		error: connectedDappsError,
		disconnectingOrigin: disconnectingDappOrigin,
		refresh: refreshConnectedDapps,
		disconnect: disconnectDapp
	} = useConnectedOrigins();

	useEffect(() => {
		if (activeView === 'connected-dapps') {
			void refreshConnectedDapps();
		}
	}, [activeView, refreshConnectedDapps]);

	const skeletonItems = React.useMemo(
		() =>
			Array.from({ length: TOKEN_SKELETON_COUNT }, (_, index) => (
				<TokenCardSkeleton key={`token-skeleton-${index}`} />
			)),
		[]
	);

	// Get address early to avoid hoisting issues
	const address = normalizeAccountPublicKey(account) ?? '';
	const normalizedNetwork = network === 'test' || network === 'main' ? network : null;
	const historyUnseenQuery = useHistoryUnseenQuery({
		network: normalizedNetwork,
		accountAddress: address
	});
	const historyUnseenCount = historyUnseenQuery.data?.count ?? 0;
	const inboxUnreadCount = useInboxUnreadCount();

	const lastHistorySyncRef = useRef(0);

	const requestHistorySync = useCallback(() => {
		if (!address || !canSendRuntimeMessage()) {
			return;
		}

		const now = Date.now();
		if (now - lastHistorySyncRef.current < HISTORY_SYNC_THROTTLE_MS) {
			return;
		}

		lastHistorySyncRef.current = now;

		try {
			chrome.runtime.sendMessage({ type: 'SYNC_HISTORY' }, () => {
				void chrome.runtime.lastError;
			});
		} catch {
			// ignore send failures
		}
	}, [address]);

	useEffect(() => {
		if (!address) return;

		requestHistorySync();

		const intervalId = setInterval(requestHistorySync, 15000); // 15 seconds polling

		return () => clearInterval(intervalId);
	}, [address, requestHistorySync]);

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
			balances?: NormalizedBalance[] | null
		): Promise<{ formatted: string; info: { amount: bigint; decimalPlaces: number; fieldType: TokenFieldType; ticker: string } | null }> => {
			if (!account) {
				return ({ formatted: '\u2014', info: null });
			}

			const metadataKey = `${network ?? 'unknown'}:${baseTokenAddress ?? 'base-token'}`;
			const workingBalances = Array.isArray(balances) ? balances : [];

			try {
				if (workingBalances.length > 0) {
					const baseEntry = baseTokenAddress
						? workingBalances.find((entry) => entry.token === baseTokenAddress) ?? workingBalances[0]
						: workingBalances[0];

					if (baseEntry) {
						const balanceValue = baseEntry.balance ?? 0n;
						const cachedMetadata = baseTokenMetadataCacheRef.current.get(metadataKey);

						if (cachedMetadata) {
							return ({
								formatted: formatBalance(balanceValue, cachedMetadata.decimalPlaces, cachedMetadata.fieldType, cachedMetadata.ticker),
								info: {
									amount: balanceValue,
									decimalPlaces: cachedMetadata.decimalPlaces,
									fieldType: cachedMetadata.fieldType,
									ticker: cachedMetadata.ticker
								}
							});
						}

						const processedBase = await processTokenMetadata(
							baseEntry.token,
							baseEntry.metadata,
							undefined,
							baseTokenAddress,
							fetchTokenMetadata
						);

						const decimalPlaces =
							typeof processedBase.decimalPlaces === 'number' && processedBase.decimalPlaces >= 0
								? processedBase.decimalPlaces
								: 0;
						const fieldType: TokenFieldType = processedBase.fieldType || 'decimalPlaces';
						const ticker = processedBase.ticker || '';

						baseTokenMetadataCacheRef.current.set(metadataKey, { decimalPlaces, fieldType, ticker });

						return ({
							formatted: formatBalance(balanceValue, decimalPlaces, fieldType, ticker),
							info: {
								amount: balanceValue,
								decimalPlaces,
								fieldType,
								ticker
							}
						});
					}
				}

				if (getBalance && baseTokenAddress) {
					const baseBalance = await getBalance();
					if (baseBalance !== null && baseBalance !== undefined) {
						const cachedMetadata = baseTokenMetadataCacheRef.current.get(metadataKey);
						if (cachedMetadata) {
							return ({
								formatted: formatBalance(baseBalance, cachedMetadata.decimalPlaces, cachedMetadata.fieldType, cachedMetadata.ticker),
								info: {
									amount: baseBalance,
									decimalPlaces: cachedMetadata.decimalPlaces,
									fieldType: cachedMetadata.fieldType,
									ticker: cachedMetadata.ticker
								}
							});
						}

						const processedBase = await processTokenMetadata(
							baseTokenAddress,
							undefined,
							undefined,
							baseTokenAddress,
							fetchTokenMetadata
						);

						const decimalPlaces =
							typeof processedBase.decimalPlaces === 'number' && processedBase.decimalPlaces >= 0
								? processedBase.decimalPlaces
								: 0;
						const fieldType: TokenFieldType = processedBase.fieldType || 'decimalPlaces';
						const ticker = processedBase.ticker || 'KTA';

						baseTokenMetadataCacheRef.current.set(metadataKey, { decimalPlaces, fieldType, ticker });

						return ({
							formatted: formatBalance(baseBalance, decimalPlaces, fieldType, ticker),
							info: {
								amount: baseBalance,
								decimalPlaces,
								fieldType,
								ticker
							}
						});
					}
				}
			} catch (error) {
				secureLogger.warn('Balance fetch error', error);
			}

			return ({ formatted: '\u2014', info: null });
		},
		[account, baseTokenAddress, fetchTokenMetadata, formatBalance, getBalance, network]
	);

	// Effect-based token loading
	useEffect(() => {
		if (activeView !== 'overview' || !account || !client) {
			return;
		}

		// Identifies this run so the finalizer below only clears the loading flag
		// if a newer run has not already taken over.
		const runId = tokenLoadRunIdRef.current + 1;
		tokenLoadRunIdRef.current = runId;

		// Cancellation is handled by the fiber
		const program = Effect.gen(function* () {
			// Keyed on the balance CONTENT, not the account alone. With an
			// account-only key, a run that saw fresh balances early-returned the
			// old snapshot below — so the refetch after a send, the refresh
			// button, the poll and the post-transaction invalidation all fetched
			// data that was then discarded at render time.
			const requestKey = tokenSnapshotKey(activeAccountKey, tokenBalances);
			const hasNewActivity = lastWalletEventTimestampRef.current > tokenBalancesUpdatedAt;

			if (!hasNewActivity && lastTokenSnapshotRef.current && lastTokenSnapshotRef.current.key === requestKey) {
				setBalance(lastTokenSnapshotRef.current.balance);
				setBaseTokenBalanceInfo(lastTokenSnapshotRef.current.baseInfo);
				setTokens(lastTokenSnapshotRef.current.tokens);
				setMalformedTokens(lastTokenSnapshotRef.current.malformed);
				// If we have cached data and no new activity, we can optionally skip fetching or do it in background
				// For now, we proceed to fetch if we don't return here.
				// But to match previous logic: if !force (mapped to hasNewActivity here) -> return
				return;
			}

			yield* Effect.sync(() => setLoading(true));

			// Fetch balances
			const balanceResult = yield* Effect.tryPromise({
				try: async () => {
					// We use the query hook's refetch or data. 
					// Since this effect runs on modification, we can trust the hook's state or trigger a refetch.
					// However, the previous logic explicitly called refetch if force=true.
					if (hasNewActivity) {
						return (await refetchTokenBalances()).data;
					}
					return tokenBalances;
				},
				catch: (error) => error
			});

			const balances = balanceResult ?? null;

			// Resolve base token and token list
			// We can wrap resolveBaseTokenBalance in Effect or just call it as promise
			const baseBalanceResult = yield* Effect.tryPromise({
				try: () => resolveBaseTokenBalance(balances),
				catch: (err) => err
			});

			const balanceList = Array.isArray(balances) ? balances : [];
			let workingBalances = balanceList;
			const hasBaseToken = baseTokenAddress
				? workingBalances.some((entry) => entry.token === baseTokenAddress)
				: false;

			if (!hasBaseToken && baseTokenAddress) {
				workingBalances = [
					...workingBalances,
					{
						token: baseTokenAddress,
						balance: 0n,
						raw: {}
					}
				];
			}

			if (workingBalances.length === 0) {
				const snapshot = {
					key: requestKey,
					balance: baseBalanceResult.formatted,
					baseInfo: baseBalanceResult.info,
					tokens: [] as TokenRow[],
					malformed: [] as TokenRow[]
				};

				lastTokenSnapshotRef.current = snapshot;
				yield* Effect.sync(() => {
					setTokens([]);
					setMalformedTokens([]);
					setBalance(snapshot.balance);
					setBaseTokenBalanceInfo(snapshot.baseInfo);
				});
				return;
			}

			// Process metadata in parallel
			const tokenMetadata = yield* Effect.all(
				workingBalances.map((balanceEntry) =>
					Effect.promise(async () => {
						try {
							const processedData = await processTokenMetadata(
								balanceEntry.token,
								balanceEntry.metadata,
								undefined,
								baseTokenAddress,
								fetchTokenMetadata
							);

							const tokenRow: TokenRow = {
								token: balanceEntry.token,
								amount: balanceEntry.balance,
								name: processedData.name,
								ticker: processedData.ticker,
								decimalPlaces: typeof processedData.decimalPlaces === 'number' ? processedData.decimalPlaces : 0,
								fieldType: processedData.fieldType || 'decimalPlaces',
								metadata: processedData.metadata
							};

							return { tokenRow, malformed: false } as const;
						} catch (error) {
							secureLogger.warn('Failed to process token metadata', { token: balanceEntry.token, error });
							const fallback: TokenRow = {
								token: balanceEntry.token,
								amount: balanceEntry.balance,
								name: balanceEntry.token,
								ticker: balanceEntry.token.slice(0, 4).toUpperCase(),
								decimalPlaces: 0,
								fieldType: 'decimalPlaces'
							};
							return { tokenRow: fallback, malformed: true } as const;
						}
					})
				),
				{ concurrency: 10 }
			);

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
				malformed: [...malformed]
			};

			lastTokenSnapshotRef.current = snapshot;

			yield* Effect.sync(() => {
				setBalance(snapshot.balance);
				setBaseTokenBalanceInfo(snapshot.baseInfo);
				setTokens(validTokens);
				setMalformedTokens(malformed);
			});

		}).pipe(
			Effect.catchAll((error) =>
				Effect.sync(() => {
					secureLogger.error('Failed to load token data via Effect', error);
				})
			),
			// Clearing the flag must survive interruption, which catchAll does not
			// see. refetchTokenBalances() mutates tokenBalances, which is in this
			// effect's own dependency array, so the effect interrupts its own fiber
			// mid-flight; the re-run then takes the cached-snapshot early return and
			// never reached the old setLoading(false). That left the dashboard on its
			// skeletons indefinitely after a send.
			//
			// Guarded by the run id because the cleanup below interrupts without
			// awaiting, so this finalizer can land after a newer fiber has already
			// started loading.
			Effect.ensuring(Effect.sync(() => {
				if (tokenLoadRunIdRef.current === runId) {
					setLoading(false);
				}
			}))
		);

		const fiber = Effect.runFork(program);

		return () => {
			Effect.runSync(fiber.interruptAsFork(FiberId.none));
		};
	}, [
		activeView,
		activeAccountKey,
		account,
		client,
		tokenBalancesUpdatedAt, // dependency for "hasNewActivity" check
		// dependencies for the effect logic:
		baseTokenAddress,
		fetchTokenMetadata,
		refetchTokenBalances,
		resolveBaseTokenBalance,
		tokenBalances
	]);

	useEffect(() => {
		if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
			return;
		}

		const handleStorageChange = (
			changes: { [key: string]: chrome.storage.StorageChange },
			areaName: chrome.storage.AreaName
		) => {
			if (areaName !== 'local') {
				return;
			}

			const relevantKey = (['lastActivityEvent', 'lastTransaction', 'lastTokenCreation'] as const).find(
				(key) => changes[key]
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
							void chrome.runtime.lastError;
						}
					);
				} catch (error) {
					void error;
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
			if (viewModeFeedbackTimeoutRef.current) {
				clearTimeout(viewModeFeedbackTimeoutRef.current);
				viewModeFeedbackTimeoutRef.current = null;
			}
		},
		[]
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
				}
			}),
		[addContactSource, goToViewInternal]
	);

	React.useEffect(() => {
		if (typeof window === 'undefined') {
			return;
		}

		try {
			window.localStorage.setItem(
				DASHBOARD_VIEW_STORAGE_KEY,
				JSON.stringify({ view: activeView, timestamp: Date.now() })
			);
		} catch (error) {
			secureLogger.debug('[Dashboard] Failed to persist view', error);
		}
	}, [activeView]);

	// Auto-return to Certificates if a pending KYC verification was left mid-flow (e.g., popup closed)
	React.useEffect(() => {
		if (typeof window === 'undefined') {
			return;
		}

		const pendingRaw = window.localStorage.getItem(PENDING_VERIFICATION_STORAGE_KEY);
		if (!pendingRaw) {
			return;
		}

		const pendingParsed = Schema.validateEither(PendingCertificateSchema)(safeParseJsonSimple(pendingRaw));
		if (Either.isLeft(pendingParsed)) {
			return;
		}

		if (activeView !== 'certificates') {
			goToView('certificates', { direction: 'forward' });
		}
	}, [activeView, goToView]);

	const handleOpenSendFlow = useCallback(() => {
		setContactPrefillAddress(null);
		setSendPrefill(null);
		setSelectedTokenForSend(baseTokenAddress || null);
		goToView('send');
	}, [baseTokenAddress, goToView]);

	const handleOpenReceive = useCallback(() => {
		receiveBackHandlerRef.current = () => {
			goToView('overview', { direction: 'backward' });
		};
		goToView('receive', { direction: 'forward' });
	}, [goToView]);

	const setConversationAndPersist = useCallback((address: string) => {
		setSelectedConversation(address);
		try {
			window.localStorage.setItem(
				LAST_CONVERSATION_STORAGE_KEY,
				JSON.stringify({ address, timestamp: Date.now() })
			);
		} catch {
			// ignore storage failures
		}
	}, []);

	const clearConversationPersistence = useCallback(() => {
		setSelectedConversation(null);
		try {
			window.localStorage.removeItem(LAST_CONVERSATION_STORAGE_KEY);
		} catch {
			// ignore
		}
	}, []);

	const handleMinimizeConversation = useCallback(() => {
		clearConversationPersistence();
		goToView('inbox', { direction: 'backward' });
	}, [clearConversationPersistence, goToView]);

	const handleOpenSwap = useCallback(() => {
		goToView('swap');
	}, [goToView]);



	const handleCloseSendFlow = useCallback(() => {
		setSelectedTokenForSend(null);
		setSendPrefill(null);
		setSendFooter(null);
		goToView('overview');
	}, [goToView, selectedToken]);

	const handleSwapBack = useCallback(() => {
		setSwapFooter(null);
		setSwapProgress(null);
		goToView('overview', { direction: 'backward' });
	}, [goToView]);

	const handleReceiveClose = useCallback(() => {
		goToView('overview', { direction: 'backward' });
	}, [goToView]);

	const handleNavigateToAddContact = useCallback(
		(prefillAddress?: string, currentState?: { to?: string; amount?: string; tokenAddress?: string | null }) => {
			setContactPrefillAddress(prefillAddress && typeof prefillAddress === 'string' ? prefillAddress.trim() : null);
			setAddContactSource(activeView);

			if (activeView === 'send') {
				setSendPrefill((prev) => ({
					...prev,
					initialStep: 'form',
					...(currentState
						? {
							to: currentState.to,
							amount: currentState.amount
						}
						: {})
				}));
				if (currentState?.tokenAddress) {
					setSelectedTokenForSend(currentState.tokenAddress);
				}
			}

			goToView('add-contact');
		},
		[goToView, activeView]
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

	const handleAddContactComplete = useCallback((address?: string, name?: string) => {
		const source = addContactSource || 'contacts';
		if (clearAddContactSourceTimeoutRef.current) {
			clearTimeout(clearAddContactSourceTimeoutRef.current);
			clearAddContactSourceTimeoutRef.current = null;
		}
		setAddContactSource(null);

		if (source === 'send' && address) {
			setSendPrefill((prev) => ({
				...prev,
				to: address,
				name,
				initialStep: 'form'
			}));
		}

		goToView(source, { direction: 'backward' });
	}, [addContactSource, goToView]);

	const handleOpenContacts = useCallback(() => {
		setContactPrefillAddress(null);
		goToView('contacts');
	}, [goToView]);

	const handleOpenCertificates = useCallback(() => {
		goToView('certificates');
	}, [goToView]);

	const handleConnectedDappsBack = useCallback(() => {
		goToView('overview');
	}, [goToView]);

	const handleOpenFiatOnRamp = useCallback(() => {
		setSendPrefill(null);
		goToView('buy-fiat');
	}, [goToView]);



	const handleBuyFiatBack = useCallback(() => {
		goToView('overview', { direction: 'backward' });
	}, [goToView]);





	const handleShowCreateToken = useCallback(() => {
		goToView('create-token');
	}, [goToView]);

	const handleCreateTokenBack = useCallback(() => {
		setCreateTokenFooter(null);
		setCreateTokenProgress(null);
		goToView('manage-tokens');
	}, [goToView]);

	const handleCreateTokenSuccess = useCallback((tokenAddress: string) => {
		setSelectedToken(null);
		setInitialCreatedTokenAddress(tokenAddress);
		goToView('manage-tokens');
	}, [goToView]);

	const handleInitialTokenHandled = useCallback(() => {
		setInitialCreatedTokenAddress(null);
	}, []);

	const handleShowCreateStorage = useCallback(() => {
		goToView('create-storage');
	}, [goToView]);

	const handleCreateStorageBack = useCallback(() => {
		goToView('manage-storage');
	}, [goToView]);

	const handleShowManageTokens = useCallback(() => {
		setSelectedToken(null);
		goToView('manage-tokens');
	}, [goToView]);

	const handleManageTokensBack = useCallback(() => {
		goToView('overview');
	}, [goToView]);

	const handleShowManageStorage = useCallback(() => {
		goToView('manage-storage');
	}, [goToView]);

	const handleManageStorageBack = useCallback(() => {
		goToView('overview');
	}, [goToView]);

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

	const handleToggleViewMode = useCallback(() => {
		if (typeof chrome === 'undefined') return;

		if (viewModeFeedbackTimeoutRef.current) {
			clearTimeout(viewModeFeedbackTimeoutRef.current);
			viewModeFeedbackTimeoutRef.current = null;
		}
		setViewModeFeedback(null);

		if (isSidePanel) {
			// Switch to popup mode
			// Note: keep popup opening within the click handler's user-gesture stack.
			if (typeof chrome.action?.openPopup !== 'function') {
				setViewModeFeedback({
					type: 'info',
					message: 'Edge does not support opening the fixed popup automatically. Click the extension icon to open it.'
				});
				viewModeFeedbackTimeoutRef.current = window.setTimeout(() => {
					setViewModeFeedback(null);
					viewModeFeedbackTimeoutRef.current = null;
				}, 5000);
				return;
			}

			void chrome.action
				.openPopup()
				.then(async () => {
					try {
						await saveWalletSettings({ defaultLayout: 'popup' });
					} catch (error) {
						secureLogger.warn('Failed to update layout preference from navbar toggle:', error);
					}
					window.close();
				})
				.catch((error) => {
					secureLogger.warn('Failed to open popup via chrome.action.openPopup', error);
					setViewModeFeedback({
						type: 'info',
						message: 'Click the extension icon to open the popup.'
					});
					viewModeFeedbackTimeoutRef.current = window.setTimeout(() => {
						setViewModeFeedback(null);
						viewModeFeedbackTimeoutRef.current = null;
					}, 5000);
				});
		} else {
			// Switch to side panel mode
			void (async () => {
				if (chrome.sidePanel && chrome.windows) {
					try {
						const browserWindow = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
						if (browserWindow.id) {
							await chrome.sidePanel.open({ windowId: browserWindow.id });
							try {
								await saveWalletSettings({ defaultLayout: 'sidepanel' });
							} catch (error) {
								secureLogger.warn('Failed to update layout preference from navbar toggle:', error);
							}
							window.close();
						}
					} catch (error) {
						secureLogger.error('Failed to open side panel', error);
					}
				}
			})();
		}
	}, [isSidePanel]);

	const handleNetworkChange = useCallback(async (newNetwork: 'test' | 'main') => {
		if (newNetwork !== network) {
			try {
				await setNetwork(newNetwork);
			} catch (error) {
				secureLogger.error('Failed to switch network:', error);
			}
		}
	}, [network, setNetwork]);





	useEffect(() => {
		if (activeView === 'storage-detail' && !selectedStorage) {
			goToView('manage-storage');
		}
	}, [activeView, selectedStorage, goToView]);

	const handleDeveloperBack = useCallback(() => {
		setDeveloperInitialView(null);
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
		goToView('overview', { direction: 'backward' });
	}, [goToView]);

	const handleProfileEdit = useCallback(() => {
		goToView('edit-profile');
	}, [goToView]);

	const handleProfileAddContact = useCallback(
		(addressToAdd: string) => {
			setContactPrefillAddress(addressToAdd);
			setAddContactSource(activeView);
			goToView('add-contact');
		},
		[goToView, activeView]
	);



	// Calculate total wallet value

	const renderTokenCard = React.useCallback(
		(token: TokenRow) => {
			let tokenIcon = token.metadata ? getTokenIconFromMetadata(token.metadata) : null;
			if (!tokenIcon && token.ticker === 'KTA') {
				tokenIcon = getBaseTokenIcon();
			}

			// Crypto icon URL fallback (e.g., BTC, ETH, USDT from cryptocurrency-icons)
			const cryptoIconUrl = token.ticker ? getCryptoIconUrl(token.ticker) : undefined;

			const fallbackIcon = !tokenIcon && !cryptoIconUrl ? createFallbackTokenIcon(token.ticker || 'T') : null;
			const iconSrc = tokenIcon
				? getTokenIconDataUrl(tokenIcon)
				: cryptoIconUrl
					? cryptoIconUrl
					: fallbackIcon
						? getTokenIconDataUrl(fallbackIcon)
						: null;
			const fallbackLabel = token.ticker?.substring(0, 2).toUpperCase() || 'T';
			const displayName =
				(token.name === 'Keeta Token' || token.name === 'Keeta' || token.name === 'KeetaNet Base Token for the Network') && token.ticker === 'KTA' ? 'Keeta' : token.name || 'Unknown';
			const formattedAmount = formatBalance(
				token.amount || BigInt(0),
				token.decimalPlaces || 0,
				token.fieldType || 'decimalPlaces',
				token.ticker
			);

			// Check if token is supported by Default Resolver
			const isResolverSupported = resolverSupportedTokens.has(token.token);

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
						<span className={`token-card-name ${token.ticker === 'KTA' ? 'text-yellow-400' : ''}`}>
							{displayName}
							{isResolverSupported && (
								<BadgeCheck size={14} className={token.ticker === 'KTA' ? 'profile-verified-badge--kta' : 'profile-verified-badge'} aria-label="Supported by Default Resolver" />
							)}
						</span>
						{token.ticker ? <span className="token-card-symbol">{token.ticker}</span> : null}
					</div>
					<div className="token-card-amount">
						<span className="token-card-amount-value">{formattedAmount}</span>
						{token.ticker ? <span className="token-card-amount-ticker">{token.ticker}</span> : null}
					</div>
				</div>
			);
		},
		[goToView, setSelectedTokenForSend, setSendPrefill, formatBalance, resolverSupportedTokens]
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

					currentNetwork={network}
					onNetworkChange={handleNetworkChange}
				/>
			);
		}

		if (view === 'contacts') {
			return (
				<PopupShellAction
					onBack={handleContactsBack}
				>
					<ContactsPage onAddContact={() => goToView('add-contact')} />
				</PopupShellAction>
			);
		}

		if (view === 'certificates') {
			return <Certificates onBack={handleContactsBack} />;
		}

		if (view === 'edit-profile') {
			return (
				<EditProfile
					onBack={() => goToView('profile', { direction: 'backward' })}
					onSuccess={() => goToView('profile', { direction: 'backward' })}
				/>
			);
		}

		if (view === 'profile') {
			return (
				<PopupShellAction
					onBack={() => goToView('overview')}
					footer={profileFooter}
				>
					<ProfilePage
						onEdit={handleProfileEdit}
						onFooterChange={setProfileFooter}
						onAddContact={handleProfileAddContact}
					/>
				</PopupShellAction>
			);
		}

		if (view === 'connected-dapps') {
			return (
				<PopupShellAction
					onBack={handleConnectedDappsBack}
				>
					<ConnectedDapps
						dapps={connectedDapps}
						loading={connectedDappsLoading}
						error={connectedDappsError}
						onDisconnect={disconnectDapp}
						disconnectingOrigin={disconnectingDappOrigin}
					/>
				</PopupShellAction>
			);
		}


		if (view === 'add-contact') {
			return (
				<AddContact
					onComplete={handleAddContactComplete}
					initialAddress={contactPrefillAddress}
					onBack={handleAddContactBack}
				/>
			);
		}

		if (view === 'buy-fiat') {
			return (
				<PopupShellAction
					title="Buy crypto"
					titleIcon={<CreditCard size={16} />}
					onBack={handleBuyFiatBack}
				>
					<BuyOnRamp onNavigateToCertificates={() => goToView('certificates')} />
				</PopupShellAction>
			);
		}



		if (view === 'send') {
			return (
				<SendFlow
					accountAddress={address}
					tokens={sortedTokens}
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
						void refetchTokenBalances();
					}}
					onNavigateToAddContact={handleNavigateToAddContact}
					onNavigateToSettings={() => goToView('settings')}
				/>
			);
		}

		if (view === 'swap') {
			return (
				<PopupShellAction
					title="Swap"
					titleIcon={<ArrowUpDown size={16} />}
					onBack={handleSwapBack}
					progress={swapProgress ?? undefined}
					footer={swapFooter}
				>
					<Swap
						onBack={handleSwapBack}
						tokens={sortedTokens}
						baseTokenAddress={baseTokenAddress}
						onNavigateToAddResolver={() => goToView('add-resolver')}
						onNavigateToSettings={() => goToView('settings')}
						onFooterChange={setSwapFooter}
						onProgressChange={setSwapProgress}
					/>
				</PopupShellAction>
			);
		}

		if (view === 'receive') {
			return (
				<PopupShellAction
					title="Receive"
					titleIcon={<QrCode size={16} />}
					onBack={() => receiveBackHandlerRef.current()}
					footer={receiveFooter}
				>
					<ReceiveFlow
						onBack={handleReceiveClose}
						onFooterChange={setReceiveFooter}
						onViewSupportedTokens={() => goToView('supported-tokens', { direction: 'forward' })}
						onBackHandlerChange={(handler) => {
							receiveBackHandlerRef.current = handler ?? handleReceiveClose;
						}}
					/>
				</PopupShellAction>
			);
		}

		if (view === 'supported-tokens') {
			return (
				<PopupShellAction
					title="Supported Tokens"
					titleIcon={<Coins size={16} />}
					onBack={() => goToView('receive', { direction: 'backward' })}
				>
					<SupportedTokens onBack={() => goToView('receive', { direction: 'backward' })} />
				</PopupShellAction>
			);
		}

		if (view === 'add-resolver') {
			return (
				<PopupShellAction
					title="Add Resolver"
					titleIcon={<Server size={16} />}
					onBack={() => goToView('swap', { direction: 'backward' })}
				>
					<AddResolver
						onComplete={() => goToView('swap', { direction: 'backward' })}
						initialAddress={null}
					/>
				</PopupShellAction>
			);
		}

		if (view === 'manage-tokens') {
			return (
				<PopupShellAction
					onBack={handleManageTokensBack}
					footer={
						<ActionButton
							label="Create Token"
							icon={<Sparkles size={16} />}
							variant="primary"
							fullWidth
							onClick={handleShowCreateToken}
						/>
					}
				>
					<ManageTokens
						onNavigateToTokenDetail={handleNavigateToTokenDetail}
						onSendToken={handleSendToken}
						initialTokenAddress={initialCreatedTokenAddress}
						onInitialTokenHandled={handleInitialTokenHandled}
					/>
				</PopupShellAction>
			);
		}

		if (view === 'create-token') {
			return (
				<PopupShellAction
					onBack={handleCreateTokenBack}
					progress={createTokenProgress ?? undefined}
					footer={createTokenFooter}
				>
					<CreateToken
						onBack={handleCreateTokenBack}
						onFooterChange={setCreateTokenFooter}
						onProgressChange={setCreateTokenProgress}
						onSuccess={handleCreateTokenSuccess}
					/>
				</PopupShellAction>
			);
		}

		if (view === 'create-storage') {
			return (
				<PopupShellAction
					onBack={handleCreateStorageBack}
					footer={createStorageFooter}
				>
					<CreateStorage
						onBack={handleCreateStorageBack}
						onFooterChange={setCreateStorageFooter}
					/>
				</PopupShellAction>
			);
		}

		if (view === 'manage-storage') {
			return (
				<PopupShellAction
					onBack={handleManageStorageBack}
					footer={manageStorageFooter}
				>
					<ManageStorage
						onCreateStorage={() => goToView('create-storage')}
						onFooterChange={setManageStorageFooter}
						onBack={handleManageStorageBack}
						onSelectStorage={(address) => {
							setSelectedStorage(address);
							goToView('storage-detail');
						}}
						onNavigateToAddContact={handleNavigateToAddContact}
					/>
				</PopupShellAction>
			);
		}

		if (view === 'storage-detail') {
			if (!selectedStorage) {
				// Fallback if no storage selected (handled by useEffect)
				return null;
			}
			return (
				<StorageDetail
					storageAddress={selectedStorage}
					onBack={() => {
						setSelectedStorage(null);
						goToView('manage-storage', { direction: 'backward' });
					}}
					onNavigateToAddContact={handleNavigateToAddContact}
				/>
			);
		}

		if (view === 'developer') {
			const isPrevious = options?.isPrevious ?? false;
			return (
				<DeveloperTools
					key={`developer-${isPrevious ? 'previous' : 'current'}`}
					onBack={handleDeveloperBack}
					initialView={'token-detail'}
					selectedToken={!isPrevious ? selectedToken : null}
					onNavigateToAddContact={handleNavigateToAddContact}
				/>
			);
		}

		if (view === 'inbox') {
			return (
				<PopupShellAction
					title={undefined}
					onBack={() => goToView('overview')}
					rightActions={(
						<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
							<TooltipProvider delayDuration={200}>
								<Tooltip>
									<TooltipTrigger asChild>
										<div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
											<span className="text-xs text-muted">{t('messaging.autosend.label')}</span>
											<Switch
												checked={messagingAutoSend}
												onCheckedChange={handleToggleAutoSend}
												aria-label={t('messaging.autosend.label')}
											/>
										</div>
									</TooltipTrigger>
									<TooltipContent side="bottom" align="end" sideOffset={8}>
										{t('messaging.autosend.tooltip')}
									</TooltipContent>
								</Tooltip>
							</TooltipProvider>
							{inboxSyncing ? (
								<Loader2 size={16} className="animate-spin text-muted-foreground" />
							) : null}
						</div>
					)}
					noPadding={true}
				>
					<Messages
						messagingEnabled={messagingEnabled}
						messagingSessionId={messagingSessionId}
						onSyncingChange={setInboxSyncing}
						onSelectConversation={(address) => {
							setSelectedConversation(address);
							goToView('conversation');
						}}
						onNavigateToContacts={() => goToView('contacts')}
						onNavigateToAddContact={() => goToView('add-contact')}
						onNavigateToProfile={() => goToView('edit-profile')}
					/>
				</PopupShellAction>
			);
		}

		if (view === 'conversation') {
			if (!selectedConversation) return null;
			return (
				<PopupShellAction
					onBack={() => {
						setSelectedConversation(null);
						goToView('inbox', { direction: 'backward' });
					}}
					rightActions={conversationHeaderActions}
					noPadding={true}
				>
					<Conversation
						address={selectedConversation}
						onHeaderActionsChange={setConversationHeaderActions}
						onToggleViewMode={handleToggleViewMode}
						onMinimize={handleMinimizeConversation}
						isSidePanel={isSidePanel}
						messagingEnabled={messagingEnabled}
						messagingSessionId={messagingSessionId}
						autoSendMessages={messagingAutoSend}
					/>
				</PopupShellAction>
			);
		}

		if (view === 'compose-message') {
			return (
				<PopupShellAction
					onBack={() => goToView('inbox', { direction: 'backward' })}
					noPadding={true}
				>
					<ComposeMessage
						onBack={() => goToView('inbox', { direction: 'backward' })}
						onStartConversation={(address) => {
							setSelectedConversation(address);
							goToView('conversation');
						}}
					/>
				</PopupShellAction>
			);
		}

		if (view === 'history') {
			return (
				<PopupShellAction
					onBack={() => goToView('overview')}
					rightActions={historyHeaderActions}
				>
					<History
						onHeaderActionsChange={setHistoryHeaderActions}
						onNavigateToInbox={() => goToView('inbox', { direction: 'backward' })}
					/>
				</PopupShellAction>
			);
		}

		return (
			<>
				<div className="dashboard-view">
					<div className="dashboard-navbar">
						<Profile
							// onSelectContacts={handleOpenContacts} moved to Settings
							onSelectContacts={handleOpenContacts}
							onSelectCertificates={handleOpenCertificates}
							onSelectManageTokens={handleShowManageTokens}
							onSelectManageStorage={handleShowManageStorage}
							onSelectEditProfile={() => goToView('edit-profile')}
							onSelectSettings={() => goToView('settings')}
							onSelectLock={() => {
								lockSession();
							}}

							onSelectLogout={() => {
								disconnect();
							}}
							onRecoverFromVotingConflict={handleRecoverFromVotingConflict}
							recoveryLoading={recoveryLoading}
							recoveryCompleted={recoveryCompleted}
						/>
						<div className="dashboard-navbar-right">
							<div className="network-selector-anchor" ref={networkSelectorRef}>
								<button
									type="button"
									className={`network-selector-icon ${showNetworkSelector ? 'active' : ''}`}
									onClick={() => setShowNetworkSelector((prev) => !prev)}
									aria-haspopup="menu"
									aria-expanded={showNetworkSelector}
									aria-label="Select network"
									style={{ color: NETWORK_ICON_COLORS[network] }}
								>
									<Network size={16} />
								</button>
								{showNetworkSelector ? (
									<div className="network-dropdown network-dropdown--icon-only">
										{NETWORK_OPTIONS.map((option) => (
											<button
												type="button"
												className={`network-option ${option.id === network ? 'selected' : ''}`}
												key={option.id}
												onClick={() => {
													setShowNetworkSelector(false);
													void handleNetworkChange(option.id);
												}}
											>
												<div className="network-option-content">
													<div
														className="network-option-dot"
														style={{ backgroundColor: NETWORK_ICON_COLORS[option.id] }}
													/>
													<div className="network-option-label">{option.label}</div>
													{option.id === network ? (
														<Check size={14} className="network-option-check" />
													) : (
														<span className="network-option-check" aria-hidden="true" />
													)}
												</div>
											</button>
										))}
									</div>
								) : null}
							</div>
							<div
								className={`side-panel-trigger ${loading ? 'opacity-50 cursor-not-allowed' : ''}`}
								onClick={(e) => {
									if (loading) return;
									e.stopPropagation();
									void refetchTokenBalances();
								}}
								title="Refresh Balances"
							>
								<RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
							</div>
							<div className="side-panel-trigger" onClick={handleToggleViewMode} title={isSidePanel ? "Switch to Popup" : "Open Side Panel"}>
								{isSidePanel ? <Minimize2 size={20} /> : <PanelRight size={20} />}
							</div>
						</div>
					</div>
					{viewModeFeedback ? (
						<div
							className={`feedback-banner feedback-banner--${viewModeFeedback.type}`}
							role="status"
							aria-live="polite"
						>
							<span>{viewModeFeedback.message}</span>
						</div>
					) : null}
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
										baseTokenBalanceInfo.decimalPlaces,
										baseTokenBalanceInfo.fieldType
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
								onClick={handleOpenReceive}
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




						<div className="dashboard-tab-content">
							<div className="virtualized-card-list token-tab-container">
								<div className="token-card-list" aria-busy={loading} aria-live="polite">
									{loading ? (
										skeletonItems
									) : sortedTokens.length === 0 && malformedTokens.length === 0 ? (
										<div className="virtual-table-empty">
											No tokens found in this wallet
										</div>
									) : (
										<>
											{sortedTokens.map(renderTokenCard)}
											{malformedTokens
												.filter(t => (t.amount ?? 0n) > 0n)
												.map(renderTokenCard)}
										</>
									)}
								</div>
							</div>
						</div>
					</div>
				</div>
			</>
		);
	};

	const handleBottomNavNavigate = (navView: BottomNavView) => {
		const resolveActiveNavView = (view: DashboardView): BottomNavView | null => {
			if (view === 'overview') return 'home';
			if (view === 'connected-dapps') return 'connections';
			if (view === 'inbox') return 'inbox';
			if (view === 'history') return 'history';
			if (view === 'profile' || view === 'edit-profile') return 'profile';
			return null;
		};

		const navOrder: readonly BottomNavView[] = ['home', 'connections', 'inbox', 'history', 'profile'];
		const currentNav = resolveActiveNavView(activeView);
		const currentIndex = currentNav ? navOrder.indexOf(currentNav) : -1;
		const nextIndex = navOrder.indexOf(navView);
		const direction: SlideDirection | undefined =
			currentIndex === -1 || nextIndex === -1
				? undefined
				: nextIndex >= currentIndex
					? 'forward'
					: 'backward';

		switch (navView) {
			case 'home':
				goToView('overview', direction ? { direction } : undefined);
				break;
			case 'connections':
				goToView('connected-dapps', direction ? { direction } : undefined);
				break;
			case 'inbox':
				goToView('inbox', direction ? { direction } : undefined);
				break;
			case 'history':
				goToView('history', direction ? { direction } : undefined);
				break;
			case 'profile':
				goToView('profile', direction ? { direction } : undefined);
				break;
		}
	};

	const showBottomNavbar =
		isSidePanel ||
		activeView === 'overview' ||
		activeView === 'connected-dapps' ||
		activeView === 'inbox' ||
		activeView === 'history' ||
		activeView === 'profile';
	const stageClasses = ['dashboard-stage', 'sliding-stage'];
	if (isViewAnimating) stageClasses.push('dashboard-stage--animating', 'sliding-stage--animating');
	if (showBottomNavbar) stageClasses.push('dashboard-stage--with-bottom-nav');

	return (
		<>
			<div className="dashboard card card--full">
				<div className={stageClasses.join(' ')} data-direction={viewDirection}>
					<div className="dashboard-panel dashboard-panel--current sliding-panel sliding-panel--current">
						{activeView === 'profile' ? (
							<PopupShellAction
								onBack={() => goToView('overview')}
								footer={profileFooter}
								noPadding={true}
							>
								<ProfilePage
									onEdit={() => goToView('edit-profile')}
									onAddContact={handleNavigateToAddContact}
									onFooterChange={setProfileFooter}
									onContactAdded={() => {
										goToView('contacts');
									}}
								/>
							</PopupShellAction>
						) : (
							renderView(activeView)
						)}
					</div>
					{isViewAnimating && previousView ? (
						<div className="dashboard-panel dashboard-panel--previous sliding-panel sliding-panel--previous">
							{previousView === 'profile' ? (
								<PopupShellAction
									onBack={() => goToView('overview')}
									footer={profileFooter}
									noPadding={true}
								>
									<ProfilePage
										onEdit={() => goToView('edit-profile')}
										onAddContact={handleNavigateToAddContact}
										onFooterChange={setProfileFooter}
										onContactAdded={() => {
											goToView('contacts');
										}}
									/>
								</PopupShellAction>
							) : (
								renderView(previousView, { isPrevious: true })
							)}
						</div>
					) : null}
				</div>
				{/* Bottom navbar: Show always in sidepanel mode, only in overview for popup mode */}
				{showBottomNavbar && (
					<BottomNavbar
						activeView={
							activeView === 'overview' ? 'home' :
								activeView === 'connected-dapps' ? 'connections' :
									activeView === 'inbox' ? 'inbox' :
										activeView === 'history' ? 'history' :
											(activeView === 'profile' || activeView === 'edit-profile') ? 'profile' :
												'' // No active state
						}
						onNavigate={handleBottomNavNavigate}
						historyUnseenCount={historyUnseenCount}
						inboxUnreadCount={inboxUnreadCount}
						connectionsCount={connectedDapps.length}
					/>
				)}
			</div>
		</>
	);

}
