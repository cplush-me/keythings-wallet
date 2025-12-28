import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Database, ExternalLink } from 'lucide-react';
import { Button } from '@keythings/extension-ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import {
	getTokenIconDataUrl,
	createFallbackTokenIcon
} from '~/lib/keeta-amount-utils';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import ActionButton from './components/ActionButton';
import { SkeletonCard } from './components/SkeletonCard';

import StorageDetail from './StorageDetail';
import { decodeBase64 } from '../lib/base64';
import { safeParseJsonSimple } from '../lib/safe-json';
import { z } from 'zod';
import { useProgressiveList } from '~/lib/use-progressive-list';
import {
	buildStorageAccountsCacheKey,
	type CachedStorageRow
} from '../lib/storage-cache';
import {
	hydrateStorageAccountsFromCacheEffect,
	isStorageCacheStaleEffect,
	persistStorageAccountsToCacheEffect,
	runStorageCacheEffect
} from '../lib/storage-cache-effect';


const truncateAddress = (address: string, startChars = 6, endChars = 4): string => {
	if (!address || address.length <= startChars + endChars + 3) {
		return address;
	}
	return `${address.slice(0, startChars)}...${address.slice(-endChars)}`;
};

type StorageRow = {
	address: string;
	name?: string;
	description?: string;
	metadata?: string;
	supply?: bigint;
	distributed?: bigint;
	held?: bigint;
	permissions?: {
		allowDeposits?: boolean;
		allowHolding?: boolean;
	};
};

type StorageACLRow = {
	entity?: unknown;
	permissions?: {
		base?: {
			flags?: string[];
		};
	};
};

type StorageACLWithInfoRow = {
	entity: {
		isStorage: () => boolean;
		publicKeyString: { get: () => string };
	};
	info?: {
		name?: string;
		description?: string;
		metadata?: string;
		supply?: bigint;
	};
	balances?: Array<{
		token: {
			publicKeyString: { get: () => string };
		};
		balance?: bigint;
	}>;
	permissions?: {
		base?: {
			flags?: string[];
		};
	};
};

type ClientWithStorageInfo = {
	listACLsByPrincipalWithInfo?: (account: string) => Promise<StorageACLWithInfoRow[]>;
};

type ManageStorageProps = {
	onCreateStorage?: () => void;
	onFooterChange?: (footer: React.ReactNode) => void;
	onBack?: () => void;
	// When provided, use callback pattern for navigation (new Developer.tsx integration)
	onSelectStorage?: (address: string) => void;
	onNavigateToAddContact?: () => void;
};

const StorageInfoSchema = z.object({
	name: z.string().optional(),
	description: z.string().optional(),
	metadata: z.string().optional()
}).loose();

const ManageStorage: React.FC<ManageStorageProps> = ({ onCreateStorage, onFooterChange, onBack, onSelectStorage, onNavigateToAddContact }) => {
	const { client, account, network } = useUserClient();
	const [storageAccounts, setStorageAccounts] = useState<StorageRow[]>([]);
	const [loading, setLoading] = useState(false);
	const [isRefreshing, setIsRefreshing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [selectedStorageAddress, setSelectedStorageAddress] = useState<string | null>(null);
	const hasHydratedRef = useRef(false);

	const accountAddress = account?.publicKeyString?.toString?.() ?? '';
	const cacheKey = accountAddress && network ? buildStorageAccountsCacheKey(network, accountAddress) : null;

	// Helper function for storage icon generation
	const getStorageIconSrc = useCallback((storage: StorageRow): string | null => {
		try {
			const label = storage.name || 'S';
			const fallbackIcon = createFallbackTokenIcon(label);
			return getTokenIconDataUrl(fallbackIcon);
		} catch (err) {
			secureLogger.warn('Failed to create storage icon:', err);
			return null;
		}
	}, []);

	const isPrintable = useCallback((value: string): boolean => {
		for (const char of value) {
			const code = char.charCodeAt(0);
			if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
				return false;
			}
		}
		return true;
	}, []);

	const deriveMetadata = useCallback(
		(raw?: string): string | undefined => {
			if (!raw || typeof raw !== 'string') {
				return undefined;
			}
			const trimmed = raw.trim();
			if (!trimmed) {
				return undefined;
			}

			const looksLikeJson = (value: string): boolean => {
				const candidate = value.trim();
				if (!candidate) {
					return false;
				}
				const first = candidate[0];
				if (first === '{' || first === '[' || first === '"') {
					return true;
				}
				// Simple numeric JSON detection (e.g. "123", "-10.5")
				return (/^[+-]?[0-9.eE\s]+$/.test(candidate));
			};

			const tryParse = (value: string): string | undefined => {
				if (!looksLikeJson(value)) {
					return undefined;
				}
				const parsed = safeParseJsonSimple(value);
				if (typeof parsed === 'string') {
					return parsed;
				}
				if (parsed && typeof parsed === 'object') {
					return JSON.stringify(parsed);
				}
				return undefined;
			};

			const decoded = (() => {
				try {
					return decodeBase64(trimmed);
				} catch {
					return undefined;
				}
			})();

			const decodedJson = decoded ? tryParse(decoded) : undefined;
			if (decodedJson) {
				return decodedJson;
			}

			if (decoded && decoded !== trimmed && isPrintable(decoded)) {
				return decoded;
			}

			const parsed = tryParse(trimmed);
			return parsed ?? trimmed;
		},
		[isPrintable]
	);

	// Fetch fresh storage accounts from API
	const fetchStorageAccounts = useCallback(async (): Promise<StorageRow[]> => {
		if (!client || !accountAddress) {
			return [];
		}

		const lowLevel = client as typeof client & ClientWithStorageInfo;

		if (lowLevel.listACLsByPrincipalWithInfo) {
			try {
				const method = lowLevel.listACLsByPrincipalWithInfo;
				if (typeof method !== 'function') {
					secureLogger.warn('listACLsByPrincipalWithInfo is not a function in ManageStorage; returning empty list.');
					return [];
				}
				const rows = await method.call(lowLevel, accountAddress);
				return rows
					.filter((row) => {
						try {
							const isStorageMethod = row.entity?.isStorage;
							if (typeof isStorageMethod !== 'function') {
								return false;
							}
							return isStorageMethod.call(row.entity);
						} catch {
							return false;
						}
					})
					.map((acl) => {
						const entityAddress = acl.entity?.publicKeyString?.get?.() ?? '';
						const info = acl.info;
						const balances = acl.balances || [];
						const held = balances.find((b: { token: { publicKeyString: { get: () => string }}; balance?: bigint }) => b.token?.publicKeyString?.get?.() === entityAddress)?.balance ?? 0n;
						const total = info?.supply ?? 0n;
						const distributed = total - held;

						return {
							address: entityAddress,
							name: info?.name || `Storage ${entityAddress.slice(0, 8)}...`,
							supply: total,
							distributed,
							held,
							metadata: info?.metadata
						} as StorageRow;
					});
			} catch (fetchError) {
				secureLogger.error('ManageStorage.listACLsByPrincipalWithInfo failed:', {
					name: fetchError instanceof Error ? fetchError.name : 'UnknownError',
					message: fetchError instanceof Error ? fetchError.message : String(fetchError)
				});
				return [];
			}
		} else {
			// Fallback to older API
			const acls = await client.listACLsByPrincipal();
			const storageACLs = acls.filter((acl: StorageACLRow) => {
				try {
					const { entity } = acl;
					if (!entity || typeof entity !== 'object') {
						return false;
					}
					const candidate = entity as { isStorage?: () => boolean };
					return typeof candidate.isStorage === 'function' ? candidate.isStorage() : false;
				} catch {
					return false;
				}
			});

			return storageACLs.map((acl: StorageACLRow) => {
				const { entity } = acl;

				const entityAddress = (() => {
					if (entity && typeof entity === 'object') {
						const withAddress = entity as {
							publicKeyString?: { toString?: () => string };
							toString?: () => string;
						};

						return (
							withAddress.publicKeyString?.toString?.() ||
							withAddress.toString?.() ||
							String(entity)
						);
					}

					return String(entity ?? '');
				})();

				const rawInfo =
					entity && typeof entity === 'object' && 'info' in entity
						? (entity as { info?: unknown }).info
						: undefined;

				const parsedInfo = StorageInfoSchema.safeParse(rawInfo ?? {});
				const info = parsedInfo.success ? parsedInfo.data : {};

				const infoName =
					(info.name && typeof info.name === 'string' && info.name.trim()) ||
					(typeof (rawInfo as { name?: unknown })?.name === 'string'
						? ((rawInfo as { name?: string }).name?.trim() ?? '')
						: '');

				const infoDescription =
					(info.description && typeof info.description === 'string' && info.description.trim()) ||
					(typeof (rawInfo as { description?: unknown })?.description === 'string'
						? ((rawInfo as { description?: string }).description?.trim() ?? '')
						: '');

				const displayName = infoDescription || infoName;
				const description = infoDescription || infoName;
				const metadata = deriveMetadata(info.metadata);

				return {
					address: entityAddress,
					name: displayName,
					description,
					metadata,
					permissions: {
						allowDeposits: Array.isArray(acl.permissions?.base?.flags)
							? acl.permissions?.base?.flags.includes('STORAGE_DEPOSIT')
							: false,
						allowHolding: Array.isArray(acl.permissions?.base?.flags)
							? acl.permissions?.base?.flags.includes('STORAGE_CAN_HOLD')
							: false
					}
				} as StorageRow;
			});
		}
	}, [StorageInfoSchema, accountAddress, client, deriveMetadata]);

	// Main load function with caching
	const loadStorageAccounts = useCallback(async (options: { force?: boolean } = {}) => {
		if (!cacheKey || !client || !accountAddress) {
			setStorageAccounts([]);
			return;
		}

		const { force = false } = options;

		try {
			setError(null);

			// Try to load from cache first (instant UI)
			if (!force && !hasHydratedRef.current) {
				const cached = await runStorageCacheEffect(hydrateStorageAccountsFromCacheEffect(cacheKey));
				if (cached.length > 0) {
					secureLogger.debug('ManageStorage: loaded from cache', { count: cached.length });
					setStorageAccounts(cached as StorageRow[]);
					hasHydratedRef.current = true;

					// Check if cache is stale and refresh in background
					const stale = await runStorageCacheEffect(isStorageCacheStaleEffect(cacheKey, 5 * 60 * 1000)); // 5 minutes
					if (stale) {
						secureLogger.debug('ManageStorage: cache is stale, refreshing in background');
						setIsRefreshing(true);
						fetchStorageAccounts()
							.then((freshRows) => {
								if (freshRows.length > 0) {
									setStorageAccounts(freshRows);
									void runStorageCacheEffect(
										persistStorageAccountsToCacheEffect(cacheKey, freshRows as CachedStorageRow[])
									);
								}
							})
							.catch((err) => {
								secureLogger.warn('ManageStorage: background refresh failed', err);
							})
							.finally(() => {
								setIsRefreshing(false);
							});
					}

					return;
				}
			}

			// No cache or force refresh - show loading state
			setLoading(true);
			secureLogger.debug('ManageStorage: fetching from API', { cacheKey });

			const storageRows = await fetchStorageAccounts();
			setStorageAccounts(storageRows);
			hasHydratedRef.current = true;

			// Persist to cache
			if (storageRows.length > 0) {
				void runStorageCacheEffect(
					persistStorageAccountsToCacheEffect(cacheKey, storageRows as CachedStorageRow[])
				);
			}
		} catch (e) {
			secureLogger.error('ManageStorage: failed to load storage accounts', e);
			setStorageAccounts([]);
			setError('Failed to load storage accounts');
		} finally {
			setLoading(false);
		}
	}, [cacheKey, client, accountAddress, fetchStorageAccounts]);

	// Initial load effect
	useEffect(() => {
		hasHydratedRef.current = false; // Reset on account/network change
		void loadStorageAccounts();
	}, [loadStorageAccounts]);

	const explorerBase = useMemo(
		() => (network === 'main' ? 'https://explorer.keeta.com/account/' : 'https://explorer.test.keeta.com/account/'),
		[network]
	);

	const {
		visibleItems: visibleStorage,
		hasMore: hasMoreStorage,
		isLoadingMore: isLoadingMoreStorage,
		containerRef: storageContainerRef,
		sentinelRef: storageSentinelRef,
		loadMore: loadMoreStorage
	} = useProgressiveList(storageAccounts, {
		initialCount: 20
	});



	const renderStorageCard = useCallback(
		(storage: StorageRow) => {
			const displayName = storage.name || 'Unnamed Storage';
			const truncatedAddr = truncateAddress(storage.address);
			const hasPermissions = storage.permissions?.allowDeposits || storage.permissions?.allowHolding;
			const iconSrc = getStorageIconSrc(storage);
			const fallbackLabel = displayName.substring(0, 2).toUpperCase();

			return (
				<div
					key={storage.address}
					className="token-card token-card--clickable"
					onClick={() => {
						if (onSelectStorage) {
							onSelectStorage(storage.address);
						} else {
							setSelectedStorageAddress(storage.address);
						}
					}}
					role="button"
					tabIndex={0}
					onKeyDown={(event) => {
						if (event.key === 'Enter' || event.key === ' ') {
							event.preventDefault();
							if (onSelectStorage) {
								onSelectStorage(storage.address);
							} else {
								setSelectedStorageAddress(storage.address);
							}
						}
					}}
				>
					<div className="token-card-icon">
						{iconSrc ? (
							<img src={iconSrc} alt={`${displayName} icon`} />
						) : (
							<div className="token-card-fallback">
								<span>{fallbackLabel}</span>
							</div>
						)}
					</div>
					<div className="token-card-meta">
						<span className="token-card-name" title={displayName}>
							{displayName}
						</span>
						<div className="token-card-symbol storage-token-row">
							<span>{truncatedAddr}</span>
							{hasPermissions && (
								<div className="storage-card-badges">
									{storage.permissions?.allowDeposits && (
										<span className="storage-inline-badge storage-inline-badge--success">
											DEP
										</span>
									)}
									{storage.permissions?.allowHolding && (
										<span className="storage-inline-badge storage-inline-badge--info">
											HOLD
										</span>
									)}
								</div>
							)}
						</div>
					</div>
					<div className="token-card-amount">
						<a
							href={`${explorerBase}${storage.address}`}
							target="_blank"
							rel="noopener noreferrer"
							className="storage-inline-link"
							onClick={(e) => {
								e.stopPropagation();
							}}
							title="View in explorer"
						>
							<ExternalLink size={16} />
						</a>
					</div>
				</div>
			);
		},
		[explorerBase, getStorageIconSrc, onSelectStorage, setSelectedStorageAddress]
	);

	const shouldShowSkeleton = loading && storageAccounts.length === 0;

	const skeletonItems = useMemo(
		() => Array.from({ length: 3 }, (_, index) => <SkeletonCard key={`storage-skeleton-${index}`} className="token-card token-card--skeleton" />),
		[]
	);

	// Set footer with Create Storage button
	useEffect(() => {
		if (onFooterChange && onCreateStorage) {
			onFooterChange(
				<ActionButton
					label="Create Storage"
					icon={<Database size={16} />}
					variant="primary"
					fullWidth
					onClick={onCreateStorage}
				/>
			);
		}
	}, [onFooterChange, onCreateStorage]);

	// When using callback pattern, don't render StorageDetail here - parent handles it
	if (!onSelectStorage && selectedStorageAddress) {
		return (
			<StorageDetail
				storageAddress={selectedStorageAddress}
				onBack={() => {
					setSelectedStorageAddress(null);
					void loadStorageAccounts({ force: true });
				}}
				onNavigateToAddContact={onNavigateToAddContact}
			/>
		);
	}

	// Content to render (shared between wrapped and unwrapped modes)
	const content = (
		<>
			<PopupPageHeader
				title="Manage Storage"
				subtitle="View your storage accounts and their permissions."
			/>

			{/* Error State */}
			{!accountAddress || !client ? (
				<div className="developer-error" role="alert">
					<AlertTriangle size={24} />
					<p>Unlock your wallet to manage storage accounts.</p>
				</div>
			) : error ? (
				<div className="developer-error" role="alert">
					<AlertTriangle size={24} />
					<p>{error}</p>
					<Button
						type="button"
						variant="surface"
						size="default"
						onClick={() => {
							void loadStorageAccounts();
						}}
					>
						Retry
					</Button>
				</div>
			) : (
				/* Virtualized List Container */
				<div className="virtualized-card-list" aria-busy={loading} aria-live="polite" ref={storageContainerRef}>
					<div className="storage-list">
						{shouldShowSkeleton
							? skeletonItems
							: storageAccounts.length === 0
								? (
									<div className="storage-empty">No storage accounts found.</div>
								)
								: (
									<>
										{visibleStorage.map((row) => renderStorageCard(row))}
										{hasMoreStorage && (
											<>
												{isLoadingMoreStorage && (
													<SkeletonCard className="token-card token-card--skeleton" />
												)}
												<div ref={storageSentinelRef} className="virtualized-list-sentinel" aria-hidden="true" />
												<Button
													type="button"
													className="virtualized-load-more"
													onClick={loadMoreStorage}
													disabled={isLoadingMoreStorage}
													variant="surface"
												>
													{isLoadingMoreStorage ? 'Loading more...' : 'Load more'}
												</Button>
											</>
										)}
									</>
								)
						}
					</div>
				</div>
			)}
		</>
	);

	// When using callback pattern (onSelectStorage), return content-only (parent provides shell)
	if (onSelectStorage) {
		return content;
	}

	// Otherwise, wrap in PopupShellAction for backwards compatibility
	const footer = onCreateStorage ? (
		<ActionButton
			label="Create Storage"
			icon={<Database size={16} />}
			variant="primary"
			fullWidth
			onClick={onCreateStorage}
		/>
	) : null;

	return (
		<PopupShellAction
			onBack={onBack}
			footer={footer}
		>
			{content}
		</PopupShellAction>
	);
};

export default ManageStorage;
