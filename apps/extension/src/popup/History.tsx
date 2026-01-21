import React, { useEffect, useMemo, useState, useCallback } from 'react';
import {

	SquareArrowOutUpRight,
	ArrowDownLeft,
	ArrowUpRight,
	Plus,
	Minus,
	Edit,
	Shield,
	ArrowLeftRight,
	Wallet,
	Settings,
	Check,
	Mail
} from 'lucide-react';
import { Schema, Either } from 'effect';
import { useTokenService, useBaseTokenInfo, processTokenMetadata, hydrateTokenInfoFromCache, persistTokenInfoToCache, type TokenInfoMap } from '~/lib/token-service';

import { useTokenBalance } from '~/lib/use-token-balance';
import { useHistoryTimelineQuery } from '~/lib/use-history-timeline';
import { useHistoryUnseenQuery } from '~/lib/use-history-unseen';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';
import { secureLogger } from '~/lib/secure-logger';
import { Button, IconButton } from '@keythings/extension-ui';
import {
	getTokenIconFromMetadata,
	getTokenIconDataUrl,
	parseDecimalStringToBigInt,
	createFallbackTokenIcon,
	getBaseTokenIcon
} from '~/lib/keeta-amount-utils';
import { useI18n } from '~/lib/i18n';
import SkeletonCard from './components/SkeletonCard';
import { PopupPageHeader } from './components/PopupPageHeader';
import {
	AnchorFxSwapStatusSchema,
	AnchorOutboundStatusSchema,
	HistoryEntryDbSchema,
	HistoryRecordSchema,
	type AnchorFxSwapStatus,
	type AnchorOutboundStatus,
	type Direction,
	type HistoryRecordData,
	type HistoryRow,
	type ValidatedHistoryEntry,
	timeAgo
} from '~/features/history/model';
import {
	resolveIdentifierAddressFromRecord,
	normaliseAnchorStatus,
	resolveOperationType,
	toBigIntMaybe,
	resolveTokenAddressFromRecord,
	normalizeHistoryRows
} from '~/features/history/model';
import { buildHistoryUnseenScopeKey } from '~/lib/history-unseen';
import { getWalletSettings, saveWalletSettings } from '~/lib/settings';

const shorten = (value: string): string =>
	value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

const canSendRuntimeMessage = (): boolean =>
	typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function';

const INITIAL_HISTORY_LIMIT = 25;
const HISTORY_LIMIT_STEP = 25;
const MESSAGE_KTA_ATOMS = 1n;
const HISTORY_SYNC_THROTTLE_MS = 10_000;

const getOperationIcon = (operationType: string, incoming: boolean) => {
	switch (operationType) {
		case 'CREATE_IDENTIFIER':
			return <Plus size={12} className="text-success" />;
		case 'TOKEN_ADMIN_MODIFY_BALANCE':
			return incoming ? <Plus size={12} className="text-success" /> : <Minus size={12} className="text-danger" />;
		case 'TOKEN_ADMIN_SUPPLY':
			return incoming ? <Plus size={12} className="text-success" /> : <Minus size={12} className="text-danger" />;
		case 'SET_REP':
			return <Edit size={12} className="text-accent" />;
		case 'UPDATE_PERMISSIONS':
			return <Shield size={12} className="text-accent" />;
		case 'Network Fees':
			return <Minus size={12} className="text-warning" />;
		case 'Token Creation Fee':
			return <Minus size={12} className="text-accent" />;
		case 'SEND':
			return incoming ? <ArrowDownLeft size={12} className="text-success" /> : <ArrowUpRight size={12} className="text-danger" />;
		case 'RECEIVE':
			return <ArrowDownLeft size={12} className="text-success" />;
		default:
			return incoming ? <ArrowDownLeft size={12} className="text-success" /> : <ArrowUpRight size={12} className="text-danger" />;
	}
};


const HistoryCardSkeleton: React.FC = () => (
	<SkeletonCard
		className="activity-card activity-card--skeleton"
		iconSkeleton
		metaSkeletons={2}
		amountSkeleton
	/>
);

interface HistoryProps {
	onHeaderActionsChange?: (actions: React.ReactNode | null) => void;
	onNavigateToInbox?: () => void;
}

const History: React.FC<HistoryProps> = ({ onHeaderActionsChange, onNavigateToInbox }) => {
	const { accountPublicKey, baseTokenAddress, network, getTokenMetadata, buildTokenCacheKey } = useTokenService();
	const baseTokenInfo = useBaseTokenInfo();
	const { formatBalance } = useTokenBalance();
	const { t } = useI18n();
	const baseTokenDecimalPlaces = baseTokenInfo?.decimalPlaces ?? 9;

	const accountAddress = normalizeAccountPublicKey(accountPublicKey) ?? '';

	const normalizedNetwork = network === 'test' || network === 'main' ? network : null;
	const tokenCacheKey =
		typeof buildTokenCacheKey === 'function'
			? buildTokenCacheKey(accountAddress || 'anonymous')
			: `keeta.tokenMetadata.${(accountAddress || 'anonymous').toLowerCase()}.${normalizedNetwork ?? 'unknown'}`;
	const historyUnseenQuery = useHistoryUnseenQuery({
		network: normalizedNetwork,
		accountAddress
	});
	const historyUnseenScopeKey = useMemo(() => {
		if (!normalizedNetwork || !accountAddress) {
			return (null);
		}

		return (buildHistoryUnseenScopeKey({ network: normalizedNetwork, accountAddress }));
	}, [accountAddress, normalizedNetwork]);
	const historyUnseenScopeRef = React.useRef<string | null>(null);
	const lastHistorySyncRef = React.useRef(0);

	const requestHistorySync = useCallback(() => {
		if (!accountAddress || !canSendRuntimeMessage()) {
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
	}, [accountAddress]);

	const [tokenInfoMap, setTokenInfoMap] = useState<TokenInfoMap>({});
	const [isLoadingMore, setIsLoadingMore] = useState(false);
	const previousRowCountRef = React.useRef<number>(0);
	const loadMoreTimeoutRef = React.useRef<NodeJS.Timeout | null>(null);
	const [isInitialLoad, setIsInitialLoad] = useState(true);
	const [visibleLimit, setVisibleLimit] = useState(INITIAL_HISTORY_LIMIT);
	const [anchorStatus, setAnchorStatus] = useState<AnchorOutboundStatus | null>(null);
	const anchorStatusMeta = React.useMemo(
		() => (anchorStatus ? normaliseAnchorStatus(anchorStatus.status) : null),
		[anchorStatus]
	);
	const [anchorFxStatus, setAnchorFxStatus] = useState<AnchorFxSwapStatus | null>(null);
	const anchorFxStatusMeta = React.useMemo(
		() => (anchorFxStatus ? normaliseAnchorStatus(anchorFxStatus.status) : null),
		[anchorFxStatus]
	);

	const [lastSeenTimestamp, setLastSeenTimestamp] = useState<number | null>(null);
	const [hoveredIds, setHoveredIds] = useState<Set<string>>(new Set());
	const [hideMessageTransactions, setHideMessageTransactions] = useState(true);
	const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
	const filterMenuRef = React.useRef<HTMLDivElement | null>(null);

	const baseTokenTicker = useMemo(
		() => (baseTokenAddress ? tokenInfoMap[baseTokenAddress]?.ticker ?? 'KTA' : undefined),
		[baseTokenAddress, tokenInfoMap]
	);
	const baseTokenAddressLower = baseTokenAddress ? baseTokenAddress.toLowerCase() : null;
	const messageTokenIconSrc = useMemo(() => {
		const fallback = createFallbackTokenIcon('KTA');
		const icon = getBaseTokenIcon() ?? fallback;
		const src = getTokenIconDataUrl(icon);
		return src && src.length > 0 ? src : null;
	}, []);

	useEffect(() => {
		let active = true;
		getWalletSettings()
			.then((settings) => {
				if (active) {
					setHideMessageTransactions(settings.hideMessageTransactions);
				}
			})
			.catch((error) => {
				secureLogger.warn('[History] Failed to load history filter settings', error);
			});

		return () => {
			active = false;
		};
	}, []);

	const handleToggleHideMessages = useCallback((next: boolean) => {
		setHideMessageTransactions(next);
		void saveWalletSettings({ hideMessageTransactions: next }).catch((error) => {
			secureLogger.warn('[History] Failed to persist history filter settings', error);
		});
	}, []);

	useEffect(() => {
		if (!isFilterMenuOpen) {
			return;
		}

		const handleClickOutside = (event: MouseEvent) => {
			if (filterMenuRef.current && !filterMenuRef.current.contains(event.target as Node)) {
				setIsFilterMenuOpen(false);
			}
		};

		const handleEscape = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				setIsFilterMenuOpen(false);
			}
		};

		document.addEventListener('mousedown', handleClickOutside);
		document.addEventListener('keydown', handleEscape);

		return () => {
			document.removeEventListener('mousedown', handleClickOutside);
			document.removeEventListener('keydown', handleEscape);
		};
	}, [isFilterMenuOpen]);

	const historyHeaderActions = useMemo(
		() => (
			<div className="history-filter" ref={filterMenuRef}>
				<IconButton
					size="sm"
					variant="ghost"
					className="h-auto w-auto p-1 bg-transparent border-0 shadow-none text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:outline-none focus-visible:ring-0"
					aria-label={t('history.filter.title')}
					aria-haspopup="menu"
					aria-expanded={isFilterMenuOpen}
					onClick={() => setIsFilterMenuOpen((prev) => !prev)}
				>
					<Settings size={16} />
				</IconButton>
				{isFilterMenuOpen ? (
					<div className="history-filter-menu" role="menu">
						<button
							type="button"
							className="history-filter-option"
							onClick={() => {
								handleToggleHideMessages(!hideMessageTransactions);
								setIsFilterMenuOpen(false);
							}}
							role="menuitemcheckbox"
							aria-checked={hideMessageTransactions}
						>
							<span>{t('history.filter.hideMessageTransactions')}</span>
							{hideMessageTransactions ? <Check size={14} className="history-filter-check" /> : null}
						</button>
					</div>
				) : null}
			</div>
		),
		[handleToggleHideMessages, hideMessageTransactions, isFilterMenuOpen, t]
	);

	useEffect(() => {
		if (!onHeaderActionsChange) {
			return;
		}

		onHeaderActionsChange(historyHeaderActions);
		return () => {
			onHeaderActionsChange(null);
		};
	}, [historyHeaderActions, onHeaderActionsChange]);

	useEffect(() => {
		if (historyUnseenScopeKey) {
			return;
		}

		historyUnseenScopeRef.current = null;
		setLastSeenTimestamp(null);
	}, [historyUnseenScopeKey]);

	useEffect(() => {
		if (!historyUnseenScopeKey) {
			return;
		}

		const scopeState = historyUnseenQuery.data;
		if (!scopeState) {
			return;
		}

		if (historyUnseenScopeRef.current !== historyUnseenScopeKey) {
			historyUnseenScopeRef.current = historyUnseenScopeKey;
			setLastSeenTimestamp(scopeState.lastSeenTimestamp ?? Date.now());
			historyUnseenQuery.markHistorySeen();
		}
	}, [historyUnseenQuery.data, historyUnseenQuery.markHistorySeen, historyUnseenScopeKey]);

	useEffect(() => {
		let mounted = true;
		const loadCache = async () => {
			const cached = await hydrateTokenInfoFromCache(tokenCacheKey);
			if (mounted) {
				setTokenInfoMap(cached);
			}
		};
		void loadCache();
		return () => { mounted = false; };
	}, [tokenCacheKey]);

	useEffect(() => {
		if (typeof chrome === 'undefined' || !chrome.storage?.local) {
			return;
		}

		const readInitial = () => {
			try {
				chrome.storage.local.get(['lastAnchorOutboundStatus', 'lastAnchorFxSwapStatus'], (result) => {
					const outboundCandidate = (result as { lastAnchorOutboundStatus?: unknown })?.lastAnchorOutboundStatus;
					const outboundParsed = Schema.validateEither(AnchorOutboundStatusSchema)(outboundCandidate);
					if (Either.isRight(outboundParsed)) {
						setAnchorStatus(outboundParsed.right);
					} else {
						setAnchorStatus(null);
					}

					const fxCandidate = (result as { lastAnchorFxSwapStatus?: unknown })?.lastAnchorFxSwapStatus;
					const fxParsed = Schema.validateEither(AnchorFxSwapStatusSchema)(fxCandidate);
					if (Either.isRight(fxParsed)) {
						setAnchorFxStatus(fxParsed.right);
					} else {
						setAnchorFxStatus(null);
					}
				});
			} catch (error) {
				secureLogger.warn('[History] Failed to read lastAnchorOutboundStatus', error);
			}
		};

		void readInitial();

		const handleStorageChange = (
			changes: { [key: string]: chrome.storage.StorageChange },
			areaName: chrome.storage.AreaName
		) => {
			if (areaName !== 'local') {
				return;
			}

			if (changes.lastAnchorOutboundStatus) {
				const candidate = changes.lastAnchorOutboundStatus.newValue as unknown;
				const parsed = Schema.validateEither(AnchorOutboundStatusSchema)(candidate);
				if (Either.isRight(parsed)) {
					setAnchorStatus(parsed.right);
				} else {
					setAnchorStatus(null);
				}
			}

			if (changes.lastAnchorFxSwapStatus) {
				const fxCandidate = changes.lastAnchorFxSwapStatus.newValue as unknown;
				const fxParsed = Schema.validateEither(AnchorFxSwapStatusSchema)(fxCandidate);
				if (Either.isRight(fxParsed)) {
					setAnchorFxStatus(fxParsed.right);
				} else {
					setAnchorFxStatus(null);
				}
			}
		};

		chrome.storage.onChanged.addListener(handleStorageChange);

		return () => {
			chrome.storage.onChanged.removeListener(handleStorageChange);
		};
	}, []);

	useEffect(() => {
		if (!accountAddress) {
			return;
		}

		requestHistorySync();
	}, [accountAddress, requestHistorySync]);

	useEffect(() => {
		if (!accountAddress || !canSendRuntimeMessage()) {
			return;
		}

		const handleFocus = () => {
			if (document.visibilityState === 'visible') {
				requestHistorySync();
			}
		};

		const handleVisibility = () => {
			if (document.visibilityState === 'visible') {
				requestHistorySync();
			}
		};

		const handleOnline = () => {
			requestHistorySync();
		};

		window.addEventListener('focus', handleFocus);
		window.addEventListener('online', handleOnline);
		document.addEventListener('visibilitychange', handleVisibility);

		return () => {
			window.removeEventListener('focus', handleFocus);
			window.removeEventListener('online', handleOnline);
			document.removeEventListener('visibilitychange', handleVisibility);
		};
	}, [accountAddress, requestHistorySync]);

	useEffect(() => {
		setVisibleLimit(INITIAL_HISTORY_LIMIT);
		setIsLoadingMore(false);
		previousRowCountRef.current = 0;
		if (loadMoreTimeoutRef.current) {
			clearTimeout(loadMoreTimeoutRef.current);
			loadMoreTimeoutRef.current = null;
		}
	}, [accountAddress, normalizedNetwork]);

	// Cleanup timeout on unmount
	useEffect(() => {
		return () => {
			if (loadMoreTimeoutRef.current) {
				clearTimeout(loadMoreTimeoutRef.current);
			}
		};
	}, []);

	const historyTimelineQuery = useHistoryTimelineQuery({
		network: normalizedNetwork,
		accountAddress,
		limit: visibleLimit
	});
	const rawData = historyTimelineQuery.data;

	const rawHistory = rawData?.history ?? [];
	const rawHistoryCount = rawHistory.length;
	const hasMore = rawData?.syncState?.hasMore ?? false;
	const totalCount = rawData?.totalCount ?? 0;
	const hasMoreLocal = totalCount > visibleLimit;
	const canRequestNetworkMore = !hasMoreLocal && hasMore;

	const handleShowMoreLocal = useCallback(() => {
		setVisibleLimit((current) => Math.min(current + HISTORY_LIMIT_STEP, totalCount));
	}, [totalCount]);

	const handleLoadMore = useCallback(async () => {
		secureLogger.debug('[History] Load More clicked', { isLoadingMore, hasMore });

		// Prevent duplicate clicks or clicking when there's no more data
		if (isLoadingMore) {
			secureLogger.warn('[History] Already loading more, ignoring click');
			return;
		}

		if (!canRequestNetworkMore) {
			secureLogger.warn('[History] No more history to load (hasMore is false), ignoring click');
			return;
		}

		// Clear any existing timeout
		if (loadMoreTimeoutRef.current) {
			clearTimeout(loadMoreTimeoutRef.current);
			loadMoreTimeoutRef.current = null;
		}

		setIsLoadingMore(true);
		setVisibleLimit((current) => current + HISTORY_LIMIT_STEP);

		// Set a timeout to reset loading state if no new rows arrive within 10 seconds
		loadMoreTimeoutRef.current = setTimeout(() => {
			secureLogger.warn('[History] Load More timeout - resetting loading state');
			setIsLoadingMore(false);
			previousRowCountRef.current = 0;
			loadMoreTimeoutRef.current = null;
		}, 10000);

		try {
			secureLogger.debug('[History] Sending LOAD_MORE_HISTORY message');
			await chrome.runtime.sendMessage({ type: 'LOAD_MORE_HISTORY' });
			secureLogger.debug('[History] LOAD_MORE_HISTORY message sent successfully');
		} catch (error) {
			secureLogger.error('[History] Failed to load more history', error);
			// Reset loading state on error
			if (loadMoreTimeoutRef.current) {
				clearTimeout(loadMoreTimeoutRef.current);
				loadMoreTimeoutRef.current = null;
			}
			setIsLoadingMore(false);
			previousRowCountRef.current = 0;
		}
	}, [isLoadingMore, hasMore, canRequestNetworkMore]);

	const isMessageTransaction = useCallback(
		(record: HistoryRecordData): boolean => {
			const memo =
				typeof record.external === 'string'
					? record.external
					: typeof record.memo === 'string'
						? record.memo
						: null;
			if (!memo || !memo.trim()) {
				return false;
			}

			const opType = resolveOperationType(record);
			if (opType !== 'SEND' && opType !== 'RECEIVE') {
				return false;
			}

			if (baseTokenAddressLower) {
				const tokenAddress = resolveTokenAddressFromRecord(
					record,
					baseTokenAddress ?? undefined,
					accountAddress,
					baseTokenTicker
				);
				if (!tokenAddress) {
					return false;
				}
				if (tokenAddress.toLowerCase() !== baseTokenAddressLower) {
					return false;
				}
			} else {
				return false;
			}

			const rawAmount = record.amount;
			const parsedAmount = toBigIntMaybe(rawAmount);
			if (parsedAmount !== null) {
				return parsedAmount === MESSAGE_KTA_ATOMS;
			}

			if (typeof rawAmount === 'number' && Number.isFinite(rawAmount)) {
				return Math.abs(rawAmount - 0.000000001) < 1e-12;
			}

			if (typeof rawAmount === 'string') {
				const trimmedAmount = rawAmount.trim();
				if (!trimmedAmount) {
					return false;
				}
				if (trimmedAmount.includes('.')) {
					try {
						const decimalAmount = parseDecimalStringToBigInt(trimmedAmount, baseTokenDecimalPlaces);
						return decimalAmount === MESSAGE_KTA_ATOMS;
					} catch {
						return false;
					}
				}
			}

			return false;
		},
		[
			accountAddress,
			baseTokenAddress,
			baseTokenAddressLower,
			baseTokenDecimalPlaces,
			baseTokenTicker
		]
	);

	const validatedEntries: ValidatedHistoryEntry[] = useMemo(() => {
		if (!rawHistory || !rawHistory.length) {
			return [];
		}

		const entries: ValidatedHistoryEntry[] = [];

		for (const entry of rawHistory) {
			const parsedEntry = Schema.validateEither(HistoryEntryDbSchema)(entry);
			if (Either.isLeft(parsedEntry)) {
				secureLogger.warn('HistoryTab.invalidHistoryEntry', { issues: parsedEntry.left });
				continue;
			}

			const parsedRecord = Schema.validateEither(HistoryRecordSchema)(parsedEntry.right.data);
			if (Either.isLeft(parsedRecord)) {
				secureLogger.warn('HistoryTab.invalidHistoryRecord', { issues: parsedRecord.left });
				continue;
			}

			entries.push({ ...parsedEntry.right, data: parsedRecord.right });
		}

		return entries;

		return entries;
	}, [rawHistory]);

	const filteredEntries: ValidatedHistoryEntry[] = useMemo(() => {
		if (!hideMessageTransactions) {
			return validatedEntries;
		}
		return validatedEntries.filter((entry) => !isMessageTransaction(entry.data));
	}, [hideMessageTransactions, isMessageTransaction, validatedEntries]);

	const filteredMessageCount = useMemo(() => {
		if (!hideMessageTransactions) {
			return 0;
		}
		return Math.max(0, validatedEntries.length - filteredEntries.length);
	}, [filteredEntries.length, hideMessageTransactions, validatedEntries.length]);

	useEffect(() => {
		if (!filteredEntries.length || !getTokenMetadata) {
			return;
		}

		const missingTokens = new Set<string>();

		const isIncompleteTokenInfo = (info: (TokenInfoMap[string]) | undefined): boolean => {
			if (!info) return true;
			if (!info.ticker && info.decimalPlaces === 0) return true;
			if (Number.isNaN(info.decimalPlaces)) return true;
			return false;
		};

		if (baseTokenAddress) {
			const baseInfo = tokenInfoMap[baseTokenAddress];
			if (isIncompleteTokenInfo(baseInfo)) {
				missingTokens.add(baseTokenAddress);
			}
		}

		for (const entry of filteredEntries) {
			const tokenAddress = resolveTokenAddressFromRecord(
				entry.data,
				baseTokenAddress ?? undefined,
				accountAddress,
				baseTokenTicker
			);
			if (tokenAddress) {
				const existing = tokenInfoMap[tokenAddress];
				const isBase = Boolean(baseTokenAddress && tokenAddress === baseTokenAddress);
				const looksLikeBaseTicker = existing && existing.ticker === 'KTA';
				if ((isIncompleteTokenInfo(existing) || (!isBase && looksLikeBaseTicker)) && !missingTokens.has(tokenAddress)) {
					missingTokens.add(tokenAddress);
				}
			}

			// Also fetch metadata for identifier addresses in CREATE_IDENTIFIER operations
			const opType = resolveOperationType(entry.data, accountAddress);
			if (opType === 'CREATE_IDENTIFIER') {
				const identifierAddress = resolveIdentifierAddressFromRecord(entry.data, accountAddress, baseTokenAddress ?? null);
				if (identifierAddress && !missingTokens.has(identifierAddress)) {
					const existing = tokenInfoMap[identifierAddress];
					if (isIncompleteTokenInfo(existing)) {
						missingTokens.add(identifierAddress);
					}
				}
			}
		}

		if (!missingTokens.size) {
			return;
		}

		const fetchMissing = async () => {
			if (!getTokenMetadata) return;

			const newInfoMap: TokenInfoMap = { ...tokenInfoMap };
			let changed = false;

			await Promise.all(
				Array.from(missingTokens).map(async (address) => {
					try {
						const processed = await processTokenMetadata(
							address,
							undefined,
							undefined,
							baseTokenAddress,
							getTokenMetadata
						);

						newInfoMap[address] = {
							ticker: processed.ticker,
							currencyCode: processed.currencyCode,
							decimalPlaces: processed.decimalPlaces,
							fieldType: processed.fieldType,
							name: processed.name,
							metadata: processed.metadata
						};
						changed = true;
					} catch (error) {
						secureLogger.warn('HistoryTab.tokenMetadataError', { address, error });
					}
				})
			);

			if (changed) {
				setTokenInfoMap(newInfoMap);
				persistTokenInfoToCache(tokenCacheKey, newInfoMap);
			}
		};

		void fetchMissing();
	}, [filteredEntries, baseTokenAddress, getTokenMetadata, tokenCacheKey, tokenInfoMap, accountAddress]);

	const rows: HistoryRow[] = useMemo(() => {
		const rawRows = normalizeHistoryRows({
			entries: filteredEntries,
			accountAddress,
			baseTokenAddress,
			baseTokenInfo,
			tokenInfoMap,
			formatBalance
		});

		// 0. Generic Deduplication: Remove records with identical IDs (handling case inconsistency)
		// We prioritize records with block information over those without.
		const uniqueMap = new Map<string, HistoryRow>();
		for (const row of rawRows) {
			const key = row.id.toLowerCase();
			const existing = uniqueMap.get(key);
			if (!existing) {
				uniqueMap.set(key, row);
			} else if (row.block && !existing.block) {
				// Replace pending/unconfirmed with confirmed if ID matches
				uniqueMap.set(key, row);
			}
		}
		const uniqueRows = Array.from(uniqueMap.values()).sort((a, b) => b.timestamp - a.timestamp);

		// Deduplicate: If we have a finalized transaction (with block) that matches a pending one,
		// hide the pending one. This robustly handles cases where the service worker hasn't deleted
		// the pending record yet or if there's a sync race condition.
		const confirmedRows = uniqueRows.filter((r) =>
			!r.id.startsWith('pending-') &&
			!r.id.startsWith('anchor-outbound:') &&
			r.type !== 'ANCHOR_PAYOUT'
		);
		const pendingRows = uniqueRows.filter((r) =>
			r.id.startsWith('pending-') ||
			r.id.startsWith('anchor-outbound:') ||
			r.type === 'ANCHOR_PAYOUT'
		);

		if (pendingRows.length === 0) {
			return uniqueRows;
		}

		const hiddenPendingIds = new Set<string>();
		const usedConfirmedIds = new Set<string>();

		for (const pending of pendingRows) {
			// Find a matching confirmed transaction
			const match = confirmedRows.find((confirmed) => {
				if (usedConfirmedIds.has(confirmed.id)) {
					return false;
				}

				// 1. Must be reasonably close in time (e.g. within 30 minutes for anchor swaps)
				const timeDiff = Math.abs(confirmed.timestamp - pending.timestamp);
				// Standard pending txs are usually fast, but anchor swaps can take longer.
				// 30 mins covers most slow BTC blocks or bridge delays.
				if (timeDiff > 30 * 60 * 1000) {
					return false;
				}

				// 2. Match core attributes
				// For anchor swaps, the optimistic type is ANCHOR_PAYOUT but the final is RECEIVE (or SEND)
				const isAnchorMatch =
					pending.type === 'ANCHOR_PAYOUT' &&
					(confirmed.type === 'RECEIVE' || confirmed.type === 'SEND');

				if (!isAnchorMatch && confirmed.type !== pending.type) return false;

				// For anchor matches, direction must still match
				if (confirmed.direction !== pending.direction) return false;

				if (confirmed.amountValue && pending.amountValue) {
					if (confirmed.amountValue !== pending.amountValue) return false;
				} else if (confirmed.amountText !== pending.amountText) {
					// Anchor swaps might have slight differences if fees are involved,
					// but usually the amount we track is the net amount.
					// For strict safety we require exact match for now.
					return false;
				}

				// Ticker check
				if (confirmed.tokenTicker !== pending.tokenTicker) return false;

				// 3. Match counterparty
				// Anchor swaps generally have a specific counterparty (the bridge), but
				// the final receive comes from a vault.
				// We relax counterparty check for ANCHOR_PAYOUT if everything else matches tightly.
				if (!isAnchorMatch) {
					if (confirmed.to.toLowerCase() !== pending.to.toLowerCase()) return false;
					if (confirmed.from.toLowerCase() !== pending.from.toLowerCase()) return false;
				}

				return true;
			});

			if (match) {
				hiddenPendingIds.add(pending.id);
				usedConfirmedIds.add(match.id);
			}
		}

		return rawRows.filter((r) => !hiddenPendingIds.has(r.id));
	}, [filteredEntries, accountAddress, baseTokenAddress, baseTokenInfo, tokenInfoMap, formatBalance]);

	const accountBase = useMemo(() => {
		if (normalizedNetwork === 'main') {
			return 'https://explorer.keeta.com/account/';
		}
		return 'https://explorer.test.keeta.com/account/';
	}, [normalizedNetwork]);

	const blockBase = useMemo(() => {
		if (normalizedNetwork === 'main') {
			return 'https://explorer.keeta.com/block/';
		}
		return 'https://explorer.test.keeta.com/block/';
	}, [normalizedNetwork]);

	const skeletonItems = useMemo(
		() => Array.from({ length: 6 }, (_, index) => <HistoryCardSkeleton key={`history-skeleton-${index}`} />),
		[]
	);

	const loading = historyTimelineQuery.isLoading;
	// Set isInitialLoad to false once we've received first data (either with data or empty)
	React.useEffect(() => {
		if (isInitialLoad && !historyTimelineQuery.isLoading) {
			setIsInitialLoad(false);
		}
	}, [historyTimelineQuery.isLoading, isInitialLoad]);

	// Reset loading state when new rows arrive
	useEffect(() => {
		if (isLoadingMore) {
			// Store current count when loading starts
			if (previousRowCountRef.current === 0) {
				previousRowCountRef.current = rawHistoryCount;
				secureLogger.debug('[History] Stored initial row count for Load More', { count: rawHistoryCount });
			} else if (rawHistoryCount > previousRowCountRef.current) {
				// New rows detected!
				secureLogger.debug('[History] New rows loaded, resetting loading state', {
					previousCount: previousRowCountRef.current,
					newCount: rawHistoryCount
				});

				// Clear the timeout since we got new data
				if (loadMoreTimeoutRef.current) {
					clearTimeout(loadMoreTimeoutRef.current);
					loadMoreTimeoutRef.current = null;
				}

				previousRowCountRef.current = 0; // Reset for next load
				setIsLoadingMore(false);
			}
		}
	}, [rawHistoryCount, isLoadingMore]);

	const renderHistoryCard = (row: HistoryRow, index: number) => {
		const counterparty = row.direction === 'in' ? row.from : row.to;
		const hasCounterparty = Boolean(counterparty);

		// Fallback self-send detection: treat cards rendered as "Sent" with no counterparty as self transfers
		const isSelfSend = row.isSelfSend ?? (row.label === 'Sent' && !hasCounterparty);

		const hasIdentifier = Boolean(row.identifierAddress);

		const shorten = (value: string): string => {
			if (value.startsWith('keeta_')) {
				return `keeta...${value.slice(-5)}`;
			}
			if (value.length <= 8) {
				return value;
			}
			return `${value.slice(0, 4)}...${value.slice(-4)}`;
		};

		const amountColorClass = !row.amountText
			? 'text-muted'
			: row.direction === 'in'
				? 'text-success'
				: row.direction === 'out'
					? 'text-danger'
					: 'text-text';

		const explorerHref = row.block ? `${blockBase}${row.block}` : undefined;
		const counterpartyHref = hasCounterparty && counterparty.startsWith('keeta_') ? `${accountBase}${counterparty}` : undefined;
		const identifierHref = hasIdentifier && row.identifierAddress && row.identifierAddress.startsWith('keeta_')
			? `${accountBase}${row.identifierAddress}`
			: undefined;
		const identifierDisplay = row.identifierLabel ?? (row.identifierAddress ? shorten(row.identifierAddress) : '');

		const iconMetadataKey = row.tokenAddress ?? row.identifierAddress ?? null;
		const tokenInfoForRow = iconMetadataKey ? tokenInfoMap[iconMetadataKey] : undefined;
		const tokenDisplayNameForRow = tokenInfoForRow?.name && tokenInfoForRow.name.trim().length > 0
			? tokenInfoForRow.name
			: tokenInfoForRow?.ticker && tokenInfoForRow.ticker.trim().length > 0
				? tokenInfoForRow.ticker
				: undefined;
		const tickerForIcon =
			(tokenInfoForRow && tokenInfoForRow.ticker) ||
			(row.type === 'CREATE_IDENTIFIER' && row.identifierLabel ? row.identifierLabel.charAt(0).toUpperCase() : '') ||
			row.tokenTicker ||
			'T';

		let iconSrc: string | null = null;

		const metadataForRow = tokenInfoForRow?.metadata;
		let tokenIcon = metadataForRow ? getTokenIconFromMetadata(metadataForRow) : null;
		if (!tokenIcon && tickerForIcon === 'KTA') {
			tokenIcon = getBaseTokenIcon();
		}
		if (!tokenIcon) {
			tokenIcon = createFallbackTokenIcon(tickerForIcon);
		}
		if (tokenIcon) {
			const src = getTokenIconDataUrl(tokenIcon);
			if (src && src.length > 0) {
				iconSrc = src;
			}
		}

		const isNew = lastSeenTimestamp !== null && row.timestamp > lastSeenTimestamp && !hoveredIds.has(row.id);

		// Detect pending transactions (no block hash yet, id may start with 'pending-')
		const isPending = !row.block && (row.id.startsWith('pending-') || row.type === 'SEND');

		return (
			<div
				className="activity-card activity-card--clickable"
				key={row.id || `history-${index}`}
				data-activity-id={row.id}
				onMouseEnter={() => {
					if (isNew) {
						setHoveredIds((prev) => new Set(prev).add(row.id));
					}
				}}
			>
				<div className="activity-card-icon" aria-hidden="true">
					{iconSrc ? <img src={iconSrc} alt={`${tickerForIcon} icon`} /> : null}
				</div>
				<div className="activity-card-meta">
					<div className="activity-card-header">
						<div className="activity-card-type">
							<div className="activity-card-icon-wrapper">
								{getOperationIcon(row.type, row.direction === 'in')}
							</div>
							<span className="activity-card-operation">{row.label}</span>
							<span className="activity-card-age">{row.age}</span>
							{isNew && !isPending && (
								<span className="history-new-pill">
									New
								</span>
							)}
						</div>
						{explorerHref && (
							<a
								href={explorerHref}
								target="_blank"
								rel="noopener noreferrer"
								className="activity-card-block"
								title={row.block}
							>
								<SquareArrowOutUpRight className="w-4 h-4" />
							</a>
						)}
					</div>
					<div className="activity-card-second-row">
						<div className="activity-card-addresses">
							{row.type === 'TOKEN_ADMIN_MODIFY_BALANCE' && tokenDisplayNameForRow && (
								<div className="activity-card-address">
									<span className="activity-card-label">Token:</span>
									<span className="activity-card-text" title={tokenDisplayNameForRow}>
										{tokenDisplayNameForRow}
									</span>
								</div>
							)}
							{isSelfSend ? (
								<div className="activity-card-address" aria-label="Self transfer">
									<span className="activity-card-label">Self transfer</span>
									<ArrowLeftRight className="w-4 h-4 text-gray-300" aria-hidden="true" />
								</div>
							) : hasCounterparty && (
								<div className="activity-card-address">
									<span className="activity-card-label">{row.direction === 'in' ? 'From:' : row.direction === 'out' ? 'To:' : 'Party:'}</span>
									{counterpartyHref ? (
										<a
											href={counterpartyHref}
											target="_blank"
											rel="noopener noreferrer"
											className="activity-card-link"
											title={counterparty}
											style={{ display: 'flex', alignItems: 'center', gap: 4 }}
										>
											{counterparty.startsWith('keeta_') && <Wallet size={12} className="text-muted" />}
											{shorten(counterparty)}
										</a>
									) : (
										<span className="activity-card-text" title={counterparty} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
											{counterparty.startsWith('keeta_') && <Wallet size={12} className="text-muted" />}
											{shorten(counterparty)}
										</span>
									)}
								</div>
							)}
							{hasIdentifier && identifierDisplay && (
								<div className="activity-card-address">
									<span className="activity-card-label">Identifier:</span>
									{identifierHref ? (
										<a
											href={identifierHref}
											target="_blank"
											rel="noopener noreferrer"
											className="activity-card-link"
											title={row.identifierAddress ?? undefined}
											style={{ display: 'flex', alignItems: 'center', gap: 4 }}
										>
											{!row.identifierLabel && row.identifierAddress?.startsWith('keeta_') && <Wallet size={12} className="text-muted" />}
											{identifierDisplay}
										</a>
									) : (
										<span className="activity-card-text" title={row.identifierAddress ?? undefined} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
											{!row.identifierLabel && row.identifierAddress?.startsWith('keeta_') && <Wallet size={12} className="text-muted" />}
											{identifierDisplay}
										</span>
									)}
								</div>
							)}
							{row.type === 'SET_REP' && row.tokenAddress && row.tokenTicker && (
								<div className="activity-card-address">
									<span className="activity-card-label">Token:</span>
									{row.tokenAddress.startsWith('keeta_') ? (
										<a
											href={`${accountBase}${row.tokenAddress}`}
											target="_blank"
											rel="noopener noreferrer"
											className="activity-card-link"
											title={row.tokenAddress}
										>
											{row.tokenTicker}
										</a>
									) : (
										<span className="activity-card-text" title={row.tokenAddress}>
											{row.tokenTicker}
										</span>
									)}
								</div>
							)}
							{row.type === 'MODIFY_PERMISSIONS' && row.permissionsTarget && (
								<div className="activity-card-address">
									<span className="activity-card-label">Target:</span>
									{row.permissionsTarget.startsWith('keeta_') ? (
										<a
											href={`${accountBase}${row.permissionsTarget}`}
											target="_blank"
											rel="noopener noreferrer"
											className="activity-card-link"
											title={row.permissionsTarget}
										>
											{shorten(row.permissionsTarget)}
										</a>
									) : (
										<span className="activity-card-text" title={row.permissionsTarget}>
											{row.permissionsTarget}
										</span>
									)}
								</div>
							)}
						</div>
						{row.amountText && (
							<div className="activity-card-amount">
								<div className={`activity-card-amount-value ${amountColorClass}`}>
									<span className="activity-card-amount-number">{row.amountText}</span>
									{row.tokenTicker && (
										<span className="activity-card-token text-muted">{row.tokenTicker}</span>
									)}
								</div>
							</div>
						)}
					</div>
				</div>
			</div>
		);
	};

	const showFilteredNotice = hideMessageTransactions && filteredMessageCount > 0;
	const handleFilteredNoticeClick = useCallback(() => {
		onNavigateToInbox?.();
	}, [onNavigateToInbox]);

	return (
		<>
			<PopupPageHeader
				title="History"
				subtitle="Recent transactions"
			/>
			<div className="virtualized-card-list activity-tab-container">
				<div className="activity-card-list" aria-live="polite">
					{anchorStatus && anchorStatusMeta && !loading && !isInitialLoad && (
						<div className="activity-card" data-activity-id={anchorStatus.transferId}>
							<div className="activity-card-meta">
								<div className="activity-card-header">
									<div className="activity-card-type">
										<div className="activity-card-icon-wrapper">
											{getOperationIcon('SEND', false)}
										</div>
										<span className="activity-card-operation">Anchor payout</span>
										<span className="activity-card-age">{timeAgo(anchorStatus.updatedAt)}</span>
									</div>
									<div className="activity-card-amount">
										<div className="activity-card-amount-value text-text">
											<span
												className={`activity-card-amount-number${anchorStatusMeta.tone === 'success'
													? ' text-success'
													: anchorStatusMeta.tone === 'error'
														? ' text-error'
														: anchorStatusMeta.tone === 'pending' || anchorStatusMeta.tone === 'in_progress'
															? ' text-muted'
															: ''
												}`}
											>
												{anchorStatusMeta.label}
											</span>
										</div>
									</div>
								</div>

								{anchorStatus.displayAmount && (
									<div className="activity-card-address">
										<span className="activity-card-label">Amount</span>
										<span className="activity-card-text">
											{anchorStatus.displayAmount}
											{anchorStatus.ticker ? ` ${anchorStatus.ticker}` : ''}
										</span>
									</div>
								)}

								{anchorStatus.recipient && (
									<div className="activity-card-address">
										<span className="activity-card-label">To (Base)</span>
										<span className="activity-card-text" title={anchorStatus.recipient}>
											{shorten(anchorStatus.recipient)}
										</span>
									</div>
								)}

								{anchorStatus.evmTxHash && (
									<div className="activity-card-address">
										<span className="activity-card-label">Base tx</span>
										<a
											href={`https://basescan.org/tx/${anchorStatus.evmTxHash}`}
											target="_blank"
											rel="noopener noreferrer"
											className="activity-card-block"
											title={anchorStatus.evmTxHash}
										>
											<SquareArrowOutUpRight className="w-4 h-4" />
										</a>
									</div>
								)}
							</div>
						</div>
					)}
					{anchorFxStatus && anchorFxStatusMeta && !loading && !isInitialLoad && (
						<div className="activity-card" data-activity-id={anchorFxStatus.exchangeId}>
							<div className="activity-card-meta">
								<div className="activity-card-header">
									<div className="activity-card-type">
										<div className="activity-card-icon-wrapper">
											{getOperationIcon('SEND', false)}
										</div>
										<span className="activity-card-operation">FX swap</span>
										<span className="activity-card-age">{timeAgo(anchorFxStatus.updatedAt)}</span>
									</div>
									<div className="activity-card-amount">
										<div className="activity-card-amount-value text-text">
											<span
												className={`activity-card-amount-number${anchorFxStatusMeta.tone === 'success'
													? ' text-success'
													: anchorFxStatusMeta.tone === 'error'
														? ' text-error'
														: anchorFxStatusMeta.tone === 'pending' || anchorFxStatusMeta.tone === 'in_progress'
															? ' text-muted'
															: ''
												}`}
											>
												{anchorFxStatusMeta.label}
											</span>
										</div>
									</div>
								</div>

								<div className="activity-card-address">
									<span className="activity-card-label">Pair</span>
									<span className="activity-card-text">
										{anchorFxStatus.sendTicker ?? 'Token'} → {anchorFxStatus.receiveTicker ?? 'Token'}
									</span>
								</div>

								<div className="activity-card-address">
									<span className="activity-card-label">Amount</span>
									<span className="activity-card-text">
										{anchorFxStatus.sendAmount}
										{anchorFxStatus.sendTicker ? ` ${anchorFxStatus.sendTicker}` : ''} →{' '}
										{anchorFxStatus.receiveAmount}
										{anchorFxStatus.receiveTicker ? ` ${anchorFxStatus.receiveTicker}` : ''}
									</span>
								</div>
							</div>
						</div>
					)}
					{loading || isInitialLoad ? (
						skeletonItems
					) : rows.length === 0 && !showFilteredNotice ? (
						<div className="virtual-table-empty">No history found</div>
					) : (
						<>
							{showFilteredNotice ? (
								<div
									className="activity-card activity-card--clickable"
									role="button"
									tabIndex={0}
									onClick={handleFilteredNoticeClick}
									onKeyDown={(event) => {
										if (event.key === 'Enter' || event.key === ' ') {
											event.preventDefault();
											handleFilteredNoticeClick();
										}
									}}
									aria-label={t('history.filter.hidden.action')}
								>
									<div className="activity-card-icon" aria-hidden="true">
										{messageTokenIconSrc ? <img src={messageTokenIconSrc} alt="KTA icon" /> : null}
									</div>
									<div className="activity-card-meta">
										<div className="activity-card-header">
											<div className="activity-card-type">
												<div className="activity-card-icon-wrapper">
													<Mail size={12} className="text-warning" />
												</div>
												<span className="activity-card-operation">{t('history.filter.hidden.title')}</span>
												<span className="activity-card-age">{t('history.filter.hidden.badge')}</span>
											</div>
										</div>
										<div className="activity-card-second-row">
											<div className="activity-card-addresses">
												<div className="activity-card-address">
													<span className="activity-card-text">{t('history.filter.hidden.subtitle')}</span>
												</div>
											</div>
											<div className="activity-card-amount">
												<div className="activity-card-amount-value text-muted">
													<span className="activity-card-amount-number">{filteredMessageCount}</span>
													<span className="activity-card-token text-muted">{t('history.filter.hidden.countLabel')}</span>
												</div>
											</div>
										</div>
									</div>
								</div>
							) : null}
							{rows.map((row, index) => renderHistoryCard(row, index))}
							{isLoadingMore && (
								<>
									{Array.from({ length: 3 }, (_, index) => (
										<HistoryCardSkeleton key={`loading-skeleton-${index}`} />
									))}
								</>
							)}
							{!loading && (rows.length > 0 || showFilteredNotice) && (
								<>
									{hasMoreLocal ? (
										<div className="virtualized-list-end">
											<Button
												type="button"
												className="virtualized-load-more"
												onClick={handleShowMoreLocal}
												variant="surface"
											>
												Show More
											</Button>
										</div>
									) : canRequestNetworkMore ? (
										<div className="virtualized-list-end">
											<Button
												type="button"
												className="virtualized-load-more"
												onClick={handleLoadMore}
												disabled={isLoadingMore}
												variant="surface"

											>
												{isLoadingMore ? 'Loading...' : 'Load More'}
											</Button>
										</div>
									) : (
										<div className="virtualized-list-end">
											<div className="flex flex-col items-center gap-1">
												<span className="text-[13px] font-semibold text-text">You've reached the beginning</span>
												<span className="text-[11px] text-muted">
													{totalCount} {totalCount === 1 ? 'transaction' : 'transactions'} in total
												</span>
											</div>
										</div>
									)}
								</>
							)}
						</>
					)}
				</div>
			</div>
		</>
	);
};

export default History;
