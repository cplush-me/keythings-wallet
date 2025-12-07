import React, { useMemo, useEffect, useState } from 'react';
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
import { useLiveQuery } from 'dexie-react-hooks';
import { useUserClient } from '../lib/use-user-client';
import { db, type HistoryEntryDB } from '../lib/db';
import {
	HistoryEntryDbSchema,
	HistoryRecordSchema,
	type HistoryRecordData,
	type ValidatedHistoryEntry,
	timeAgo
} from '../lib/history-types';
import {
	resolveOperationType,
	resolveTokenAddressFromRecord,
	normaliseAmount,
	resolveCounterpartyAddress
} from '../lib/history-normalization';
import {
	useTokenService,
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
import './pages/storage.css';

type StorageRecentActivityProps = {
	storageAddress: string;
	onBack: () => void;
};

const getOperationIcon = (operationType: string, incoming: boolean) => {
	switch (operationType) {
		case 'CREATE_IDENTIFIER':
			return <Plus size={12} className="text-success" />;
		case 'TOKEN_ADMIN_MODIFY_BALANCE':
		case 'TOKEN_ADMIN_SUPPLY':
			return incoming ? <Plus size={12} className="text-success" /> : <Minus size={12} className="text-danger" />;
		case 'SET_INFO':
		case 'SET_REP':
			return <Edit size={12} className="text-accent" />;
		case 'UPDATE_PERMISSIONS':
		case 'MODIFY_PERMISSIONS':
			return <Shield size={12} className="text-accent" />;
		case 'SEND':
			return incoming ? <ArrowDownLeft size={12} className="text-success" /> : <ArrowUpRight size={12} className="text-danger" />;
		case 'RECEIVE':
			return <ArrowDownLeft size={12} className="text-success" />;
		default:
			return incoming ? <ArrowDownLeft size={12} className="text-success" /> : <ArrowUpRight size={12} className="text-danger" />;
	}
};

const shortenAddress = (value: string): string =>
	value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

const buildLabel = (canonicalType: string): string => {
	if (canonicalType === 'SEND') return 'Sent';
	if (canonicalType === 'RECEIVE') return 'Received';
	if (canonicalType === 'MODIFY_PERMISSIONS' || canonicalType === 'UPDATE_PERMISSIONS') {
		return 'Modified Permissions';
	}
	if (canonicalType === 'SET_INFO') return 'Updated Info';
	if (canonicalType === 'SET_REP') return 'Updated Rep';
	if (canonicalType === 'CREATE_IDENTIFIER') return 'Created Identifier';
	if (canonicalType === 'TOKEN_ADMIN_MODIFY_BALANCE') return 'Balance Modified';
	if (canonicalType === 'TOKEN_ADMIN_SUPPLY') return 'Supply Modified';
	return canonicalType || 'UNKNOWN';
};

export const StorageRecentActivity: React.FC<StorageRecentActivityProps> = ({ storageAddress, onBack }) => {
	const { account, network } = useUserClient();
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

	// Trigger background sync on mount
	useEffect(() => {
		if (accountKeyLower) {
			chrome.runtime.sendMessage({ type: 'SYNC_HISTORY' });
		}
	}, [accountKeyLower]);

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
		return () => {
			mounted = false;
		};
	}, [tokenCacheKey]);

	const storageHistory = useLiveQuery(
		async () => {
			if (!normalizedNetwork || !walletAddress || !storageAddress) {
				return [] as HistoryEntryDB[];
			}

			const history = await db.history
				.where('[network+accountAddress]')
				.equals([normalizedNetwork, walletAddress])
				.reverse()
				.sortBy('timestamp');

			const target = storageAddress.toLowerCase();

			secureLogger.debug('[StorageRecentActivity] History fetch debug', {
				totalEntries: history.length,
				target,
				network: normalizedNetwork,
				wallet: walletAddress
			});

			const filtered = history.filter((entry) => {
				try {
					const serialized = JSON.stringify(entry.data);
					const match = serialized.toLowerCase().includes(target);
					if (match) {
						// secureLogger.debug('[StorageRecentActivity] Found match', { id: entry.id, type: entry.data.type });
					}
					return match;
				} catch {
					return false;
				}
			});

			secureLogger.debug('[StorageRecentActivity] Filtered results', {
				originalCount: history.length,
				filteredCount: filtered.length
			});

			return filtered.slice(0, 20);
		},
		[normalizedNetwork, walletAddress, storageAddress]
	);

	const validatedEntries: ValidatedHistoryEntry[] = useMemo(() => {
		if (!storageHistory || !storageHistory.length) {
			return [];
		}

		const entries: ValidatedHistoryEntry[] = [];

		for (const entry of storageHistory) {
			const parsedEntry = HistoryEntryDbSchema.safeParse(entry);
			if (!parsedEntry.success) {
				secureLogger.warn('StorageRecentActivity.invalidHistoryEntry', { issues: parsedEntry.error.issues });
				continue;
			}

			const parsedRecord = HistoryRecordSchema.safeParse(parsedEntry.data.data);
			if (!parsedRecord.success) {
				secureLogger.warn('StorageRecentActivity.invalidHistoryRecord', { issues: parsedRecord.error.issues });
				continue;
			}

			entries.push({ ...parsedEntry.data, data: parsedRecord.data });
		}

		return entries;
	}, [storageHistory]);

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
			const tokenAddress = resolveTokenAddressFromRecord(
				entry.data,
				baseTokenAddress ?? undefined,
				walletAddress,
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
	}, [validatedEntries, baseTokenAddress, getTokenMetadata, tokenCacheKey, tokenInfoMap, walletAddress]);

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
			const type = resolveOperationType(entry.data, walletAddress);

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
				walletAddress,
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

			const counterparty = resolveCounterpartyAddress(entry.data, walletAddress);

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
	}, [validatedEntries, walletAddress, baseTokenAddress, tokenInfoMap, formatBalance]);

	return (
		<PopupShellAction
			title="Recent Activity"
			titleIcon={<Clock size={16} />}
			onBack={onBack}
			className="storage-detail-page"
		>
			<div className="manage-storage-content">
				<PopupPageHeader
					title="Recent Activity"
					subtitle="History of operations for this storage account."
				/>

				<div className="manage-storage-scroll-container">
					<div className="virtualized-card-list">
						<div className="activity-card-list" aria-live="polite">
							{!storageHistory ? (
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
				</div>
			</div>
		</PopupShellAction>
	);
};
