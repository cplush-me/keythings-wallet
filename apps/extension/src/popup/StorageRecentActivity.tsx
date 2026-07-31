import React, { useMemo, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Effect, Either, Schema } from 'effect';
import {
	Info,
	Loader2,
	Clock,
	ArrowDownLeft,
	ArrowUpRight,
	Plus,
	Minus,
	Edit,
	Shield
} from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import { useUserClient } from '../lib/use-user-client';
import type { UserClient } from '../lib/platform/keetanet-client';
import {
	HistoryEntryDbSchema,
	HistoryRecordSchema,
	type ValidatedHistoryEntry,
	timeAgo
} from '~/features/history/model/history-types';
import { useHistoryTimelineQuery } from '../lib/use-history-timeline';
import {
	resolveOperationType,
	resolveTokenAddressFromRecord,
	normaliseAmount,
	resolveCounterpartyAddress
} from '~/features/history/model/history-normalization';
import { effectQueryFn } from '../lib/query-effect';
import { queryKeys } from '../lib/query-keys';
import { useTokenService } from '../lib/use-token-service';
import {
	processTokenMetadata,
	hydrateTokenInfoFromCache,
	persistTokenInfoToCache,
	type TokenInfoMap
} from '../lib/token-service';
import { useTokenBalance } from '../lib/use-token-balance';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { secureLogger } from '../lib/secure-logger';
import {
	getTokenIconFromMetadata,
	getTokenIconDataUrl,
	createFallbackTokenIcon,
	getBaseTokenIcon
} from '../lib/keeta-amount-utils';
import {
	Account,
	type HistoryRecord
} from '../lib/keeta-sdk-service';


type StorageRecentActivityProps = {
	storageAddress: string;
	onBack: () => void;
};

const getOperationIcon = (operationType: string, incoming: boolean) => {
	switch (operationType) {
		case 'CREATE_IDENTIFIER':
			return (<Plus size={12} className="text-success" />);
		case 'TOKEN_ADMIN_MODIFY_BALANCE':
		case 'TOKEN_ADMIN_SUPPLY':
			return (incoming ? <Plus size={12} className="text-success" /> : <Minus size={12} className="text-danger" />);
		case 'SET_INFO':
		case 'SET_REP':
			return (<Edit size={12} className="text-accent" />);
		case 'UPDATE_PERMISSIONS':
		case 'MODIFY_PERMISSIONS':
			return (<Shield size={12} className="text-accent" />);
		case 'SEND':
			return (incoming ? <ArrowDownLeft size={12} className="text-success" /> : <ArrowUpRight size={12} className="text-danger" />);
		case 'RECEIVE':
			return (<ArrowDownLeft size={12} className="text-success" />);
		default:
			return (incoming ? <ArrowDownLeft size={12} className="text-success" /> : <ArrowUpRight size={12} className="text-danger" />);
	}
};

const shortenAddress = (value: string): string =>
	value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

const canSendRuntimeMessage = (): boolean =>
	typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function';

const buildLabel = (canonicalType: string): string => {
	if (canonicalType === 'SEND') return ('Sent');
	if (canonicalType === 'RECEIVE') return ('Received');
	if (canonicalType === 'MODIFY_PERMISSIONS' || canonicalType === 'UPDATE_PERMISSIONS') {
		return ('Modified Permissions');
	}
	if (canonicalType === 'SET_INFO') return ('Updated Info');
	if (canonicalType === 'SET_REP') return ('Updated Rep');
	if (canonicalType === 'CREATE_IDENTIFIER') return ('Created Identifier');
	if (canonicalType === 'TOKEN_ADMIN_MODIFY_BALANCE') return ('Balance Modified');
	if (canonicalType === 'TOKEN_ADMIN_SUPPLY') return ('Supply Modified');
	return (canonicalType || 'UNKNOWN');
};

const STORAGE_HISTORY_LIMIT = 20;
const LOCAL_HISTORY_LIMIT = 200;
const STORAGE_HISTORY_STALE_MS = 30 * 1000;

const normalizeLimit = (limit: number): number => {
	if (!Number.isFinite(limit) || limit <= 0) {
		return(0);
	}
	return(Math.max(0, Math.trunc(limit)));
};

const stringifyHistoryData = (value: unknown): string | null => {
	if (value === null || typeof value === 'undefined') {
		return(null);
	}

	const seen = new WeakSet<object>();
	try {
		const serialized = JSON.stringify(value, (_key, item) => {
			if (typeof item === 'bigint') {
				return(item.toString());
			}
			if (typeof item === 'object' && item !== null) {
				if (seen.has(item)) {
					return(undefined);
				}
				seen.add(item);
			}
			return(item);
		});
		return(typeof serialized === 'string' ? serialized : null);
	} catch {
		return(null);
	}
};

const logStorageHistoryFailure = (error: unknown): void => {
	const name = error instanceof Error ? error.name : 'UnknownError';
	const message = error instanceof Error ? error.message : String(error);
	secureLogger.warn('StorageRecentActivity.fetchFailed', { name, message });
};

const fetchStorageHistoryEffect = (
	client: UserClient | null,
	storageAddress: string | null,
	limit: number
): Effect.Effect<HistoryRecord[], never> =>
	Effect.gen(function* () {
		if (!client || !storageAddress) {
			return([]);
		}

		const normalizedLimit = normalizeLimit(limit);
		if (normalizedLimit === 0) {
			return([]);
		}

		const storageAccount = yield* Effect.try({
			try: () => Account.fromPublicKeyString(storageAddress),
			catch: (error) => error
		});

		const records = yield* Effect.tryPromise({
			try: () => client.history({ depth: normalizedLimit }, { account: storageAccount }),
			catch: (error) => error
		});

		return(records);
	}).pipe(
		Effect.catchAll((error) =>
			Effect.sync(() => {
				logStorageHistoryFailure(error);
			}).pipe(Effect.zipRight(Effect.succeed([])))
		)
	);

export const StorageRecentActivity: React.FC<StorageRecentActivityProps> = ({ storageAddress, onBack }) => {
	const { network, client } = useUserClient();
	const { accountPublicKey, baseTokenAddress, getTokenMetadata, buildTokenCacheKey } = useTokenService();
	const { formatBalance } = useTokenBalance();

	const normalizedNetwork = network === 'test' || network === 'main' ? network : null;
	const walletAddress = normalizeAccountPublicKey(accountPublicKey) ?? '';
	const accountKeyLower = walletAddress.toLowerCase();

	const tokenCacheKey =
		typeof buildTokenCacheKey === 'function'
			? buildTokenCacheKey(accountKeyLower || 'anonymous')
			: `keeta.tokenMetadata.${(accountKeyLower || 'anonymous').toLowerCase()}.${normalizedNetwork ?? 'unknown'}`;

	const [tokenInfoMap, setTokenInfoMap] = useState<TokenInfoMap>({});

	// Trigger background sync on mount (keeps local DB up to date for main wallet)
	useEffect(() => {
		if (!accountKeyLower || !canSendRuntimeMessage()) {
			return;
		}

		try {
			chrome.runtime.sendMessage({ type: 'SYNC_HISTORY' }, () => {
				void chrome.runtime.lastError;
			});
		} catch {
			// ignore send failures
		}
	}, [accountKeyLower]);

	const storageHistoryQuery = useQuery<HistoryRecord[]>({
		queryKey: queryKeys.storageHistory({ network: normalizedNetwork, storageAddress, limit: STORAGE_HISTORY_LIMIT }),
		queryFn: effectQueryFn(
			() => fetchStorageHistoryEffect(client, storageAddress, STORAGE_HISTORY_LIMIT),
			{ operation: 'storageHistory' }
		),
		enabled: Boolean(client && normalizedNetwork && storageAddress),
		staleTime: STORAGE_HISTORY_STALE_MS
	});

	const fetchedHistory = storageHistoryQuery.data ?? [];

	// Load cached token metadata
	useEffect(() => {
		let mounted = true;
		const loadCache = async () => {
			const cached = await hydrateTokenInfoFromCache(tokenCacheKey);
			if (mounted) {
				setTokenInfoMap(cached);
			}
		};
		void loadCache();
		return (() => {
			mounted = false;
		});
	}, [tokenCacheKey]);

	const localHistoryQuery = useHistoryTimelineQuery({
		network: normalizedNetwork,
		accountAddress: walletAddress || null,
		limit: LOCAL_HISTORY_LIMIT
	});

	const localHistory = useMemo(() => {
		if (!storageAddress || !localHistoryQuery.data?.history?.length) {
			return([]);
		}

		const target = storageAddress.toLowerCase();

		const filtered = localHistoryQuery.data.history.filter((entry) => {
			const serialized = stringifyHistoryData(entry.data);
			return(typeof serialized === 'string' && serialized.toLowerCase().includes(target));
		});

		return(filtered.slice(0, STORAGE_HISTORY_LIMIT));
	}, [localHistoryQuery.data, storageAddress]);

	const validatedEntries: ValidatedHistoryEntry[] = useMemo(() => {
		const combined = new Map<string, ValidatedHistoryEntry>();

		// Process local history first
		if (localHistory && localHistory.length) {
			for (const entry of localHistory) {
				const parsedEntryResult = Schema.validateEither(HistoryEntryDbSchema)(entry);
				if (Either.isLeft(parsedEntryResult)) continue;

				const parsedRecordResult = Schema.validateEither(HistoryRecordSchema)(parsedEntryResult.right.data);
				if (Either.isLeft(parsedRecordResult)) continue;

				const fingerprint = entry.fingerprint || `${entry.timestamp}-${entry.id}`;
				combined.set(fingerprint, { ...parsedEntryResult.right, data: parsedRecordResult.right });
			}
		}

		// Process fetched history (overwrites local if duplicates exist, which is fine as it's fresher)
		if (fetchedHistory && fetchedHistory.length) {
			for (const record of fetchedHistory) {
				// Synthesize a database entry structure
				// Use ID if available, otherwise construct a stable fingerprint
				const fingerprint = typeof record.id === 'string' && record.id
					? record.id
					: `${record.timestamp}-${record.type}-${(record.amount || '').toString()}`; // Added toString for BigInt safety

				const parsedRecordResult = Schema.validateEither(HistoryRecordSchema)(record);
				if (Either.isLeft(parsedRecordResult)) continue;

				const entry: ValidatedHistoryEntry = {
					id: typeof record.id === 'number' ? record.id : undefined,
					network: normalizedNetwork || 'test', // fallback
					accountAddress: storageAddress, // The "owner" of this record is the storage account
					tokenAddress: typeof record.token === 'string' ? record.token : undefined,
					timestamp: typeof record.timestamp === 'number' ? record.timestamp : Date.now(),
					data: parsedRecordResult.right,
					fingerprint
				};

				combined.set(fingerprint, entry);
			}
		}

		// Sort by timestamp descending
		return Array.from(combined.values()).sort((a, b) => b.timestamp - a.timestamp).slice(0, 20);
	}, [localHistory, fetchedHistory, normalizedNetwork, storageAddress]);

	const showLoading = (storageHistoryQuery.isFetching || localHistoryQuery.isFetching) &&
		fetchedHistory.length === 0 &&
		localHistory.length === 0;

	// Fetch missing token metadata
	useEffect(() => {
		if (!validatedEntries.length || !getTokenMetadata) {
			return;
		}

		const missingTokens = new Set<string>();

		const isIncompleteTokenInfo = (info: TokenInfoMap[string] | undefined): boolean => {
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
			// Resolve tokens relative to STORAGE ADDRESS (whoever is viewing essentially)
			const tokenAddress = resolveTokenAddressFromRecord(
				entry.data,
				baseTokenAddress ?? undefined,
				storageAddress, // Use storage address as context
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
						secureLogger.warn('StorageRecentActivity.tokenMetadataError', { address, error });
					}
				})
			);

			if (changed) {
				setTokenInfoMap(newInfoMap);
				persistTokenInfoToCache(tokenCacheKey, newInfoMap);
			}
		};

		void fetchMissing();
	}, [validatedEntries, baseTokenAddress, getTokenMetadata, tokenCacheKey, tokenInfoMap, storageAddress, walletAddress]);

	type ActivityRow = {
		id: string;
		timestamp: number;
		type: string;
		label: string;
		direction: 'in' | 'out' | 'neutral';
		amountText?: string;
		tokenTicker?: string;
		tokenAddress?: string;
		counterparty?: string;
		iconSrc?: string | null;
	};

	const activityRows: ActivityRow[] = useMemo(() => {
		const rows: ActivityRow[] = [];

		for (const entry of validatedEntries) {
			// Context is STORAGE ADDRESS
			const type = resolveOperationType(entry.data, storageAddress);

			const allowedTypes = [
				'SEND',
				'RECEIVE',
				'MODIFY_PERMISSIONS',
				'UPDATE_PERMISSIONS',
				'SET_INFO',
				'SET_REP',
				'CREATE_IDENTIFIER',
				'TOKEN_ADMIN_MODIFY_BALANCE',
				'TOKEN_ADMIN_SUPPLY'
			];

			if (!allowedTypes.includes(type)) {
				continue;
			}

			const label = buildLabel(type);

			const tokenAddress = resolveTokenAddressFromRecord(
				entry.data,
				baseTokenAddress ?? undefined,
				storageAddress,
				baseTokenAddress ? tokenInfoMap[baseTokenAddress]?.ticker ?? 'KTA' : undefined
			);

			const tokenInfo = tokenAddress ? tokenInfoMap[tokenAddress] : undefined;
			const tokenTicker = tokenInfo?.ticker ?? 'KTA';

			const amount = normaliseAmount(entry.data, tokenInfo?.decimalPlaces ?? 0, 'decimalPlaces');
			const amountText = amount.value !== undefined ? formatBalance(amount.value, tokenInfo?.decimalPlaces ?? 0) : undefined;

			let direction: 'in' | 'out' | 'neutral' = 'neutral';
			if (type === 'RECEIVE' || type === 'TOKEN_ADMIN_MODIFY_BALANCE') {
				direction = 'in';
			} else if (type === 'SEND' || type === 'TOKEN_ADMIN_SUPPLY') {
				direction = 'out';
			}

			const counterparty = resolveCounterpartyAddress(entry.data, storageAddress);

			// Get token icon
			let iconSrc: string | null = null;
			if (tokenInfo?.metadata) {
				const tokenIcon = getTokenIconFromMetadata(tokenInfo.metadata);
				if (tokenIcon) {
					iconSrc = getTokenIconDataUrl(tokenIcon);
				}
			}
			if (!iconSrc && tokenTicker === 'KTA') {
				const baseIcon = getBaseTokenIcon();
				if (baseIcon) {
					iconSrc = getTokenIconDataUrl(baseIcon);
				}
			}
			if (!iconSrc) {
				const fallbackIcon = createFallbackTokenIcon(tokenTicker);
				if (fallbackIcon) {
					iconSrc = getTokenIconDataUrl(fallbackIcon);
				}
			}

			rows.push({
				id: String(entry.id ?? entry.timestamp),
				timestamp: entry.timestamp,
				type,
				label,
				direction,
				amountText,
				tokenTicker,
				tokenAddress: tokenAddress ?? undefined,
				counterparty: counterparty ?? undefined,
				iconSrc
			});
		}

		return rows;
	}, [validatedEntries, storageAddress, baseTokenAddress, tokenInfoMap, formatBalance]);

	return (
		<PopupShellAction
			onBack={onBack}
		>
			<PopupPageHeader
				title="Recent Activity"
				subtitle="History of operations for this storage account."
			/>

			<div className="virtualized-card-list">
				<div className="activity-card-list" aria-live="polite">
					{showLoading ? (
						<div className="contacts-empty">
							<Loader2 size={16} className="animate-spin" />
							<span>Loading activity...</span>
						</div>
					) : activityRows.length === 0 ? (
						<div className="contacts-empty">
							<Info size={16} />
							<span>No recent activity.</span>
						</div>
					) : (
						activityRows.map((row) => {
							const amountColorClass = !row.amountText
								? 'text-muted'
								: row.direction === 'in'
									? 'text-success'
									: row.direction === 'out'
										? 'text-danger'
										: 'text-text';

							return (
								<div key={row.id} className="activity-card storage-detail-activity-card">
									{row.iconSrc && (
										<div className="activity-card-icon" aria-hidden="true">
											<img src={row.iconSrc} alt={`${row.tokenTicker} icon`} />
										</div>
									)}
									<div className="activity-card-meta">
										<div className="activity-card-header">
											<div className="activity-card-type">
												<div className="activity-card-icon-wrapper">
													{getOperationIcon(row.type, row.direction === 'in')}
												</div>
												<span className="activity-card-operation">{row.label}</span>
												<span className="activity-card-age">{timeAgo(row.timestamp)}</span>
											</div>
										</div>
										<div className="activity-card-second-row">
											{row.counterparty && (
												<div className="activity-card-address">
													<span className="activity-card-label">
														{row.direction === 'in' ? 'From:' : row.direction === 'out' ? 'To:' : 'Party:'}
													</span>
													<span className="activity-card-text" title={row.counterparty}>
														{shortenAddress(row.counterparty)}
													</span>
												</div>
											)}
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
						})
					)}
				</div>
			</div>
		</PopupShellAction>
	);
};
