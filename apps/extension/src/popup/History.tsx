import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import Dexie from 'dexie';
import {

	SquareArrowOutUpRight,
	ArrowDownLeft,
	ArrowUpRight,
	Plus,
	Minus,
	Edit,
	Shield,
	ArrowLeftRight,
	Wallet
} from 'lucide-react';
import { db, type HistoryEntryDB } from '~/lib/db';
import { useTokenService, useBaseTokenInfo, processTokenMetadata, hydrateTokenInfoFromCache, persistTokenInfoToCache, createDefaultTokenInfo, type TokenInfoMap } from '~/lib/token-service';

import { useTokenBalance } from '~/lib/use-token-balance';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';
import { secureLogger } from '~/lib/secure-logger';
import { Button } from '@keythings/extension-ui';
import {
	getTokenIconFromMetadata,
	getTokenIconDataUrl,
	createFallbackTokenIcon,
	getBaseTokenIcon
} from '~/lib/keeta-amount-utils';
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
} from '~/lib/history-types';
import {
	resolveIdentifierAddressFromRecord,
	normaliseAnchorStatus,
	resolveOperationType,
	resolveTokenAddressFromRecord,
	normalizeHistoryRows
} from '~/lib/history-normalization';
import {
	HISTORY_UNSEEN_STORAGE_KEY,
	HistoryUnseenStateSchema,
	buildHistoryUnseenScopeKey,
	defaultHistoryUnseenState
} from '~/lib/history-unseen';

const shorten = (value: string): string =>
	value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

const INITIAL_HISTORY_LIMIT = 25;
const HISTORY_LIMIT_STEP = 25;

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

const History: React.FC = () => {
	const { accountPublicKey, baseTokenAddress, network, getTokenMetadata, buildTokenCacheKey } = useTokenService();
	const baseTokenInfo = useBaseTokenInfo();
	const { formatBalance } = useTokenBalance();

	const accountAddress = normalizeAccountPublicKey(accountPublicKey) ?? '';

	const normalizedNetwork = network === 'test' || network === 'main' ? network : null;
	const tokenCacheKey =
		typeof buildTokenCacheKey === 'function'
			? buildTokenCacheKey(accountAddress || 'anonymous')
			: `keeta.tokenMetadata.${(accountAddress || 'anonymous').toLowerCase()}.${normalizedNetwork ?? 'unknown'}`;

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

	useEffect(() => {
		if (!normalizedNetwork || !accountAddress) return;

		const scopeKey = buildHistoryUnseenScopeKey({
			network: normalizedNetwork,
			accountAddress
		});

		chrome.storage.local.get([HISTORY_UNSEEN_STORAGE_KEY], (result) => {
			const raw = (result as Record<string, unknown>)[HISTORY_UNSEEN_STORAGE_KEY];
			const parsed = HistoryUnseenStateSchema.safeParse(raw);
			const state = parsed.success ? parsed.data : defaultHistoryUnseenState();
			const scope = state.stateByScope[scopeKey];

			if (scope) {
				setLastSeenTimestamp(scope.lastSeenTimestamp ?? null);
			} else {
				setLastSeenTimestamp(Date.now());
			}

			// Mark as seen immediately after fetching the previous state
			chrome.runtime.sendMessage({
				type: 'MARK_HISTORY_SEEN',
				network: normalizedNetwork,
				accountAddress
			});
		});
	}, [normalizedNetwork, accountAddress]);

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
					const outboundParsed = AnchorOutboundStatusSchema.safeParse(outboundCandidate);
					if (outboundParsed.success) {
						setAnchorStatus(outboundParsed.data);
					} else {
						setAnchorStatus(null);
					}

					const fxCandidate = (result as { lastAnchorFxSwapStatus?: unknown })?.lastAnchorFxSwapStatus;
					const fxParsed = AnchorFxSwapStatusSchema.safeParse(fxCandidate);
					if (fxParsed.success) {
						setAnchorFxStatus(fxParsed.data);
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
				const parsed = AnchorOutboundStatusSchema.safeParse(candidate);
				if (parsed.success) {
					setAnchorStatus(parsed.data);
				} else {
					setAnchorStatus(null);
				}
			}

			if (changes.lastAnchorFxSwapStatus) {
				const fxCandidate = changes.lastAnchorFxSwapStatus.newValue as unknown;
				const fxParsed = AnchorFxSwapStatusSchema.safeParse(fxCandidate);
				if (fxParsed.success) {
					setAnchorFxStatus(fxParsed.data);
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

	// Trigger background sync on mount and periodically
	useEffect(() => {
		if (accountAddress) {
			const sync = () => chrome.runtime.sendMessage({ type: 'SYNC_HISTORY' });
			sync();
			const interval = setInterval(sync, 15000);
			return () => clearInterval(interval);
		}
	}, [accountAddress]);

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

	const rawData = useLiveQuery(
		async () => {
			if (!normalizedNetwork || !accountAddress) {
				return { history: [] as HistoryEntryDB[], totalCount: 0, syncState: undefined };
			}

			const [history, totalCount, syncState] = await Promise.all([
				db.history
					.where('[network+accountAddress+timestamp]')
					.between(
						[normalizedNetwork, accountAddress, Dexie.minKey],
						[normalizedNetwork, accountAddress, Dexie.maxKey],
						true,
						true
					)
					.reverse()
					.limit(visibleLimit)
					.toArray(),
				db.history
					.where('[network+accountAddress]')
					.equals([normalizedNetwork, accountAddress])
					.count(),
				db.syncState
					.where('[network+accountAddress]')
					.equals([normalizedNetwork, accountAddress])
					.first()
			]);

			secureLogger.debug('[History] useLiveQuery fetched', {
				visibleCount: history.length,
				totalCount,
				firstTimestamp: history[0]?.timestamp,
				lastTimestamp: history[history.length - 1]?.timestamp
			});

			return { history, totalCount, syncState };
		},
		[normalizedNetwork, accountAddress, visibleLimit]
	);

	const rawHistory = rawData?.history;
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

	const validatedEntries: ValidatedHistoryEntry[] = useMemo(() => {
		if (!rawHistory || !rawHistory.length) {
			return [];
		}

		const entries: ValidatedHistoryEntry[] = [];

		for (const entry of rawHistory) {
			const parsedEntry = HistoryEntryDbSchema.safeParse(entry);
			if (!parsedEntry.success) {
				secureLogger.warn('HistoryTab.invalidHistoryEntry', { issues: parsedEntry.error.issues });
				continue;
			}

			const parsedRecord = HistoryRecordSchema.safeParse(parsedEntry.data.data);
			if (!parsedRecord.success) {
				secureLogger.warn('HistoryTab.invalidHistoryRecord', { issues: parsedRecord.error.issues });
				continue;
			}

			entries.push({ ...parsedEntry.data, data: parsedRecord.data });
		}

		return entries;
	}, [rawHistory]);

	useEffect(() => {
		if (!validatedEntries.length || !getTokenMetadata) {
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

		const baseTokenTicker = baseTokenAddress ? tokenInfoMap[baseTokenAddress]?.ticker ?? 'KTA' : undefined;

		for (const entry of validatedEntries) {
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
	}, [validatedEntries, baseTokenAddress, getTokenMetadata, tokenCacheKey, tokenInfoMap, accountAddress]);

	const rows: HistoryRow[] = useMemo(
		() =>
			normalizeHistoryRows({
				entries: validatedEntries,
				accountAddress,
				baseTokenAddress,
				baseTokenInfo,
				tokenInfoMap,
				formatBalance
			}),
		[validatedEntries, accountAddress, baseTokenAddress, baseTokenInfo, tokenInfoMap, formatBalance]
	);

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

	const loading = rawHistory === undefined;
	const hasSyncState = Boolean(rawData?.syncState);

	// Set isInitialLoad to false once we've received first data (either with data or empty)
	React.useEffect(() => {
		if (isInitialLoad && rawHistory !== undefined) {
			setIsInitialLoad(false);
		}
	}, [isInitialLoad, rawHistory, hasSyncState]);

	// Reset loading state when new rows arrive
	useEffect(() => {
		if (isLoadingMore) {
			// Store current count when loading starts
			if (previousRowCountRef.current === 0) {
				previousRowCountRef.current = rows.length;
				secureLogger.debug('[History] Stored initial row count for Load More', { count: rows.length });
			} else if (rows.length > previousRowCountRef.current) {
				// New rows detected!
				secureLogger.debug('[History] New rows loaded, resetting loading state', {
					previousCount: previousRowCountRef.current,
					newCount: rows.length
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
	}, [rows.length, isLoadingMore]);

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
							{isNew && (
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
					) : rows.length === 0 ? (
						<div className="virtual-table-empty">No history found</div>
					) : (
						<>
							{rows.map((row, index) => renderHistoryCard(row, index))}
							{isLoadingMore && (
								<>
									{Array.from({ length: 3 }, (_, index) => (
										<HistoryCardSkeleton key={`loading-skeleton-${index}`} />
									))}
								</>
							)}
							{!loading && rows.length > 0 && (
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
