import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Database, ExternalLink } from 'lucide-react';
import { Button } from '~/components/ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import { Skeleton } from '~/components/ui';
import { SkeletonCard } from './components/SkeletonCard';
import StorageDetail from './StorageDetail';
import { decodeBase64 } from '../lib/base64';
import { safeParseJsonSimple } from '../lib/safe-json';
import { z } from 'zod';
import { useProgressiveList } from '~/lib/use-progressive-list';
import './pages/storage.css';

const truncateAddress = (address: string, startChars = 6, endChars = 4): string => {
	if (!address || address.length <= startChars + endChars + 3) {
		return address;
	}
	return`${address.slice(0, startChars)}...${address.slice(-endChars)}`;
};

type StorageRow = {
	address: string;
	name?: string;
	description?: string;
	metadata?: string;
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
};

const StorageInfoSchema = z.looseObject({
	name: z.string().optional(),
	description: z.string().optional(),
	metadata: z.string().optional()
});

const ManageStorage: React.FC<ManageStorageProps> = ({ onFooterChange, onBack }) => {
	const { client, account, network } = useUserClient();
	const [storageAccounts, setStorageAccounts] = useState<StorageRow[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [selectedStorageAddress, setSelectedStorageAddress] = useState<string | null>(null);

	const accountAddress = account?.publicKeyString?.toString?.() ?? '';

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
				return(/^[+-]?[0-9.eE\s]+$/.test(candidate));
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

	const loadStorageAccounts = useCallback(async () => {
		if (!client || !accountAddress) {
			setStorageAccounts([]);
			return;
		}

		try {
			setLoading(true);
			setError(null);
			const cacheKey = `${network}:${accountAddress}`;
			secureLogger.debug('ManageStorage: loading storage accounts', { cacheKey });

			const lowLevel = client as typeof client & ClientWithStorageInfo;
			let storageRows: StorageRow[];

			if (lowLevel.listACLsByPrincipalWithInfo) {
				try {
					const method = lowLevel.listACLsByPrincipalWithInfo;
					if (typeof method !== 'function') {
						secureLogger.warn('listACLsByPrincipalWithInfo is not a function in ManageStorage; returning empty list.');
						storageRows = [];
					} else {
						const rows = await method.call(lowLevel, accountAddress);
						storageRows = rows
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

								return({
									address: entityAddress,
									name: info?.name || `Storage ${entityAddress.slice(0, 8)}...`,
									supply: total,
									distributed,
									held,
									metadata: info?.metadata
								});
							});
					}
				} catch (error) {
					secureLogger.error('ManageStorage.listACLsByPrincipalWithInfo failed:', {
						name: error instanceof Error ? error.name : 'UnknownError',
						message: error instanceof Error ? error.message : String(error)
					});
					storageRows = [];
				}
			} else {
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

				storageRows = storageACLs.map((acl: StorageACLRow) => {
					const { entity } = acl;

					const entityAddress = (() => {
						if (entity && typeof entity === 'object') {
							const withAddress = entity as {
								publicKeyString?: { toString?: () => string };
								toString?: () => string;
							};
							return(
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

					return({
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
					} as StorageRow);
				});
			}

			setStorageAccounts(storageRows);
		} catch (e) {
			secureLogger.error('ManageStorage: failed to load storage accounts', e);
			setStorageAccounts([]);
			setError('Failed to load storage accounts');
		} finally {
			setLoading(false);
		}
	}, [StorageInfoSchema, accountAddress, client, deriveMetadata, network]);

	useEffect(() => {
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

	const StorageCardSkeleton: React.FC = () => (
		<div className="storage-card storage-card--skeleton">
			<div className="storage-card-icon">
				<Skeleton className="w-[18px] h-[18px] rounded-full" />
			</div>
			<div className="storage-card-content">
				<Skeleton className="h-4 w-32 mb-1" />
				<Skeleton className="h-3 w-24 mb-1" />
				<Skeleton className="h-3 w-48" />
			</div>
		</div>
	);

	const renderStorageCard = useCallback(
		(storage: StorageRow) => {
			const displayName = storage.name || 'Unnamed Storage';
			const truncatedAddr = truncateAddress(storage.address);
			const hasPermissions = storage.permissions?.allowDeposits || storage.permissions?.allowHolding;

			return(
				<div
					key={storage.address}
					className="storage-card"
					onClick={() => setSelectedStorageAddress(storage.address)}
					role="button"
					tabIndex={0}
					onKeyDown={(event) => {
						if (event.key === 'Enter' || event.key === ' ') {
							event.preventDefault();
							setSelectedStorageAddress(storage.address);
						}
					}}
				>
					<div className="storage-card-icon">
						<Database size={18} />
					</div>
					<div className="storage-card-content">
						<div className="storage-card-name">{displayName}</div>
						<div className="storage-card-address">{truncatedAddr}</div>
						{storage.metadata && (
							<div className="storage-card-metadata">{storage.metadata}</div>
						)}
						{hasPermissions && (
							<div className="storage-card-badges">
								{storage.permissions?.allowDeposits && (
									<span className="storage-badge storage-badge--deposit">Deposit</span>
								)}
								{storage.permissions?.allowHolding && (
									<span className="storage-badge storage-badge--hold">Hold</span>
								)}
							</div>
						)}
					</div>
					<a
						href={`${explorerBase}${storage.address}`}
						target="_blank"
						rel="noopener noreferrer"
						className="storage-card-action"
						title="View in explorer"
						onClick={(e) => e.stopPropagation()}
					>
						<ExternalLink size={16} />
					</a>
				</div>
			);
		},
		[explorerBase]
	);

	const shouldShowSkeleton = loading && storageAccounts.length === 0;

	const skeletonItems = useMemo(
		() => Array.from({ length: 3 }, (_, index) => <StorageCardSkeleton key={`storage-skeleton-${index}`} />),
		[]
	);

	// Clear footer - no Create Storage button
	useEffect(() => {
		if (onFooterChange) {
			onFooterChange(null);
		}
	}, [onFooterChange]);

	if (selectedStorageAddress) {
		return(
			<StorageDetail
				storageAddress={selectedStorageAddress}
				onBack={() => {
					setSelectedStorageAddress(null);
					void loadStorageAccounts();
				}}
			/>
		);
	}

	return(
		<PopupShellAction
			title="Manage Storage"
			titleIcon={<Database size={16} />}
			onBack={onBack}
		>
			<div className="manage-storage-content">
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
							size="compact"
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
														<StorageCardSkeleton />
													)}
													<div ref={storageSentinelRef} className="virtualized-list-sentinel" aria-hidden="true" />
													<Button
														type="button"
														className="virtualized-load-more"
														onClick={loadMoreStorage}
														disabled={isLoadingMoreStorage}
														variant="surface"
														size="compact"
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
			</div>
		</PopupShellAction>
	);
};

export default ManageStorage;
