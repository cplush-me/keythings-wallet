import React from 'react';
import { AlertTriangle, Coins } from 'lucide-react';
import { Button } from '@keythings/extension-ui';
import ActionButton from './components/ActionButton';
import { PopupPageHeader } from './components/PopupPageHeader';
import { SkeletonCard } from './components/SkeletonCard';
import { useProgressiveList } from '~/lib/use-progressive-list';
import { useUserClient } from '../lib/use-user-client';
import { useCreatedTokensQuery } from '~/lib/use-created-tokens';
import {
	getTokenIconFromMetadata,
	getTokenIconDataUrl,
	createFallbackTokenIcon
} from '~/lib/keeta-amount-utils';
import { useTokenBalance } from '~/lib/use-token-balance';
import type { TokenInfo } from '~/types/token';
import { secureLogger } from '~/lib/secure-logger';

type ManageTokensProps = {
	onTokenSelect?: (token: TokenInfo) => void;
	onNavigateToTokenDetail?: (token: TokenInfo) => void;
	onSendToken?: (token: TokenInfo) => void;
	initialTokenAddress?: string | null;
	onInitialTokenHandled?: () => void;
};

export default function ManageTokens({ onTokenSelect, onNavigateToTokenDetail, onSendToken, initialTokenAddress, onInitialTokenHandled }: ManageTokensProps) {
	const { account } = useUserClient();
	const { formatBalance } = useTokenBalance();

	// Use the new query hook
	const {
		data: createdTokens = [],
		isPending,
		isFetching,
		isError,
		error,
		refetch
	} = useCreatedTokensQuery();

	const tokensLoading = isPending;
	const tokensRefreshing = isFetching && !isPending;
	const tokensError = isError ? (error instanceof Error ? error.message : 'Failed to load tokens') : null;

	const initialTokenAddressRef = React.useRef<string | null>(null);

	// Log specific errors
	React.useEffect(() => {
		if (isError && error) {
			const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
			const errorName = error instanceof Error ? error.name : 'UnknownError';
			secureLogger.error('Failed to load created tokens:', {
				name: errorName,
				message: errorMessage
			});
		}
	}, [isError, error]);

	// Helper functions for token display
	const getTokenIconSrc = React.useCallback((token: TokenInfo): string | null => {
		try {
			// Try to get KIS icon from metadata
			let tokenIcon = token.metadata ? getTokenIconFromMetadata(token.metadata) : null;

			// If no KIS icon found, create fallback icon (same as Dashboard)
			if (!tokenIcon) {
				const fallbackIcon = createFallbackTokenIcon(token.ticker || 'T');
				return getTokenIconDataUrl(fallbackIcon);
			}

			// Return KIS icon if found
			return getTokenIconDataUrl(tokenIcon);
		} catch (err) {
			secureLogger.warn('Failed to parse token metadata for icon:', err);
			// Fallback to letter icon on error
			const fallbackIcon = createFallbackTokenIcon(token.ticker || 'T');
			return getTokenIconDataUrl(fallbackIcon);
		}
	}, []);

	const formatTokenSupply = React.useCallback((token: TokenInfo): string => {
		try {
			// Use the same formatting as Dashboard
			return formatBalance(
				token.supply || BigInt(0),
				token.decimalPlaces ?? 0,
				token.fieldType ?? 'decimalPlaces',
				token.ticker
			);
		} catch (err) {
			secureLogger.warn('Failed to format token supply:', err);
			return '0';
		}
	}, [formatBalance]);

	// Progressive list for token management
	const {
		containerRef: manageTokensContainerRef,
		sentinelRef: manageTokensSentinelRef,
		reset: resetManageTokensList,
		visibleItems: visibleTokens,
		hasMore: hasMoreTokens,
		isLoadingMore: isLoadingMoreTokens,
		loadMore: loadMoreTokens
	} = useProgressiveList(createdTokens || [], {
		initialCount: 20,
		batchSize: 12,
		disabled: false
	});

	// Reset list when component unmounts
	React.useEffect(() => {
		return () => {
			if (resetManageTokensList) {
				resetManageTokensList();
			}
		};
	}, [resetManageTokensList]);

	React.useEffect(() => {
		initialTokenAddressRef.current = initialTokenAddress ?? null;
	}, [initialTokenAddress]);

	const handleTokenClick = React.useCallback((token: TokenInfo) => {
		if (onNavigateToTokenDetail) {
			onNavigateToTokenDetail(token);
			return;
		}
		if (onSendToken) {
			onSendToken(token);
			return;
		}
		if (onTokenSelect) {
			onTokenSelect(token);
		}
	}, [onNavigateToTokenDetail, onSendToken, onTokenSelect]);

	React.useEffect(() => {
		if (!initialTokenAddressRef.current) {
			return;
		}

		if (!createdTokens || createdTokens.length === 0) {
			return;
		}

		const targetToken = createdTokens.find((token) => token.address === initialTokenAddressRef.current);

		if (!targetToken) {
			return;
		}

		initialTokenAddressRef.current = null;

		if (onInitialTokenHandled) {
			onInitialTokenHandled();
		}

		handleTokenClick(targetToken);
	}, [createdTokens, handleTokenClick, onInitialTokenHandled]);

	// Skeleton cards for loading state
	const manageTokenSkeletons = React.useMemo(
		() =>
			Array.from({ length: 5 }, (_, index) => (
				<SkeletonCard key={`manage-token-skeleton-${index}`} className="token-card token-card--skeleton" />
			)),
		[]
	);

	// Footer
	return (
		<>
			<PopupPageHeader
				title="Manage Tokens"
				subtitle="View and manage your created tokens"
			/>

			<div className="developer-manage-tokens">
				{tokensError ? (
					<div className="developer-error" role="alert">
						<AlertTriangle size={24} />
						<p>{tokensError}</p>
						<ActionButton
							label="Retry"
							icon={<Coins size={16} />}
							variant="primary"
							onClick={() => {
								void refetch();
							}}
						/>
					</div>
				) : tokensLoading && (!createdTokens || createdTokens.length === 0) ? (
					<div className="virtualized-card-list developer-manage-tokens-list" aria-busy="true" aria-live="polite">
						<div className="token-card-list">
							{manageTokenSkeletons}
						</div>
					</div>
				) : (
					<div className="virtualized-card-list developer-manage-tokens-list" ref={manageTokensContainerRef}>
						<div
							className="token-card-list"
							aria-live="polite"
							data-refreshing={tokensRefreshing ? 'true' : undefined}
						>
							{!createdTokens || createdTokens.length === 0 ? (
								<div className="token-card-list-empty" role="status" aria-live="polite">
									No tokens found
								</div>
							) : (
								<>
									{visibleTokens.map((token) => {
										const iconSrc = getTokenIconSrc(token);
										const fallbackLabel = token.ticker?.substring(0, 2).toUpperCase() || 'T';

										return (
											<div
												key={token.address}
												className="token-card token-card--clickable"
												onClick={() => handleTokenClick(token)}
												role="button"
												tabIndex={0}
												onKeyDown={(e) => {
													if (e.key === 'Enter' || e.key === ' ') {
														e.preventDefault();
														handleTokenClick(token);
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
														{token.name === 'KeetaNet Base Token for the Network' ? 'Keeta' : token.name}
													</span>
													{token.ticker ? <span className="token-card-symbol">{token.ticker}</span> : null}
												</div>

												<div className="token-card-amount">
													<span className="token-card-amount-value">{formatTokenSupply(token)}</span>
													{token.ticker ? <span className="token-card-amount-ticker">{token.ticker}</span> : null}
												</div>
											</div>
										);
									})}
									{hasMoreTokens ? (
										<>
											{isLoadingMoreTokens ? (
												<SkeletonCard className="token-card token-card--skeleton" />
											) : null}
											<div ref={manageTokensSentinelRef} className="virtualized-list-sentinel" aria-hidden="true" />
											<Button
												type="button"
												className="virtualized-load-more"
												onClick={loadMoreTokens}
												disabled={isLoadingMoreTokens}
												variant="surface"
											>
												{isLoadingMoreTokens ? 'Loading more tokens…' : 'Load more tokens'}
											</Button>
										</>
									) : null}
								</>
							)}
						</div>
					</div>
				)}
			</div>
		</>
	);
}
