import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Database, ExternalLink } from 'lucide-react';
import { Button } from '@keythings/extension-ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { useStorageAccountsQuery, type StorageAccountRow } from '../lib/use-storage-accounts';
import {
	getTokenIconDataUrl,
	createFallbackTokenIcon
} from '~/lib/keeta-amount-utils';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import ActionButton from './components/ActionButton';
import { SkeletonCard } from './components/SkeletonCard';

import StorageDetail from './StorageDetail';
import { useProgressiveList } from '~/lib/use-progressive-list';


const truncateAddress = (address: string, startChars = 6, endChars = 4): string => {
	if (!address || address.length <= startChars + endChars + 3) {
		return address;
	}
	return `${address.slice(0, startChars)}...${address.slice(-endChars)}`;
};

type ManageStorageProps = {
	onCreateStorage?: () => void;
	onFooterChange?: (footer: React.ReactNode) => void;
	onBack?: () => void;
	// When provided, use callback pattern for navigation (new Developer.tsx integration)
	onSelectStorage?: (address: string) => void;
	onNavigateToAddContact?: () => void;
};

const ManageStorage: React.FC<ManageStorageProps> = ({ onCreateStorage, onFooterChange, onBack, onSelectStorage, onNavigateToAddContact }) => {
	const { client, account, network } = useUserClient();
	const [selectedStorageAddress, setSelectedStorageAddress] = useState<string | null>(null);

	const accountAddress = account?.publicKeyString?.toString?.() ?? '';
	const storageAccountsQuery = useStorageAccountsQuery({ enabled: Boolean(client && accountAddress) });
	const storageAccounts = storageAccountsQuery.data ?? [];
	const isLoading = storageAccountsQuery.isPending;
	const isFetching = storageAccountsQuery.isFetching;
	const hasError = storageAccountsQuery.isError;
	const errorMessage = hasError ? 'Failed to load storage accounts' : null;

	// Helper function for storage icon generation
	const getStorageIconSrc = useCallback((storage: StorageAccountRow): string | null => {
		try {
			const label = storage.name || 'S';
			const fallbackIcon = createFallbackTokenIcon(label);
			return getTokenIconDataUrl(fallbackIcon);
		} catch (err) {
			secureLogger.warn('Failed to create storage icon:', err);
			return null;
		}
	}, []);
	const refreshStorageAccounts = useCallback(() => {
		void storageAccountsQuery.refetch();
	}, [storageAccountsQuery]);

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
		(storage: StorageAccountRow) => {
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

	const shouldShowSkeleton = isLoading && storageAccounts.length === 0;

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
					refreshStorageAccounts();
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
			) : errorMessage ? (
				<div className="developer-error" role="alert">
					<AlertTriangle size={24} />
					<p>{errorMessage}</p>
					<Button
						type="button"
						variant="surface"
						size="default"
						onClick={() => {
							refreshStorageAccounts();
						}}
					>
						Retry
					</Button>
				</div>
			) : (
				/* Virtualized List Container */
				<div className="virtualized-card-list" aria-busy={isFetching} aria-live="polite" ref={storageContainerRef}>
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
