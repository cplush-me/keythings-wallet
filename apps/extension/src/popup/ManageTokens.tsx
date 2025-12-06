import React from 'react';
import { AlertTriangle, Coins, Plus } from 'lucide-react';
import { Button } from '~/components/ui';
import ActionButton from './components/ActionButton';
import { SkeletonCard } from './components/SkeletonCard';
import { useProgressiveList } from '~/lib/use-progressive-list';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import {
	listCreatedTokens,
	buildCreatedTokensCacheKey,
	hydrateCreatedTokensFromCache,
	persistCreatedTokensToCache
} from '~/lib/list-created-tokens';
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
        onCreateToken?: () => void;
        onFooterChange?: (footer: React.ReactNode) => void;
        initialTokenAddress?: string | null;
        onInitialTokenHandled?: () => void;
};

export default function ManageTokens({ onTokenSelect, onNavigateToTokenDetail, onSendToken, onCreateToken, onFooterChange, initialTokenAddress, onInitialTokenHandled }: ManageTokensProps) {
	const { account, client, network } = useKeeta(
		state => ({ account: state.account, client: state.client, network: state.network }),
		shallow
	);
	const { formatBalance } = useTokenBalance();

	// Manage tokens state
	const [createdTokens, setCreatedTokens] = React.useState<TokenInfo[]>([]);
	const [tokensLoading, setTokensLoading] = React.useState(false);
        const [tokensRefreshing, setTokensRefreshing] = React.useState(false);
        const [tokensError, setTokensError] = React.useState<string | null>(null);
        const tokensRequestIdRef = React.useRef(0);
        const tokensFetchInFlightRef = React.useRef(false);
        const hasLoadedTokensRef = React.useRef(false);
        const mountedRef = React.useRef(true);
        const initialTokenAddressRef = React.useRef<string | null>(null);

	const adminAddress = account?.publicKeyString?.toString?.() ?? '';

	const cacheKey = React.useMemo(() => {
		const normalizedNetwork = network === 'test' || network === 'main' ? network : null;
		if (!normalizedNetwork || !adminAddress) {
			return null;
		}
		return buildCreatedTokensCacheKey(normalizedNetwork, adminAddress);
	}, [network, adminAddress]);

	const loadCreatedTokens = React.useCallback(async (options?: { showSkeleton?: boolean; force?: boolean }) => {
		if (!adminAddress || !client) {
			if (!client) {
				secureLogger.warn('ManageTokens attempted to load tokens without an active client');
			}
			return;
		}

		if (tokensFetchInFlightRef.current && !options?.force) {
			return;
		}

		const requestId = tokensRequestIdRef.current + 1;
		tokensRequestIdRef.current = requestId;
		tokensFetchInFlightRef.current = true;

		const shouldShowSkeleton = options?.showSkeleton ?? !hasLoadedTokensRef.current;

		setTokensError(null);

		if (shouldShowSkeleton) {
			setTokensLoading(true);
		} else {
			setTokensRefreshing(true);
		}

		try {
			const tokens = await listCreatedTokens(client, adminAddress);

			if (!mountedRef.current || tokensRequestIdRef.current !== requestId) {
				return;
			}

			setCreatedTokens(tokens);
			if (cacheKey) {
				void persistCreatedTokensToCache(cacheKey, tokens);
			}
			if (!hasLoadedTokensRef.current) {
				hasLoadedTokensRef.current = true;
			}
		} catch (error) {
			const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
			const errorName = error instanceof Error ? error.name : 'UnknownError';

			secureLogger.error('Failed to load created tokens:', {
				name: errorName,
				message: errorMessage
			});

			if (mountedRef.current && tokensRequestIdRef.current === requestId) {
				// Provide more specific error messages to users
				let userFriendlyError = 'Failed to load created tokens';

				if (errorMessage.includes('network') || errorMessage.includes('connection')) {
					userFriendlyError = 'Network error - please check your connection';
				} else if (errorMessage.includes('unauthorized') || errorMessage.includes('authentication')) {
					userFriendlyError = 'Authentication error - please unlock your wallet';
				} else if (errorMessage.includes('timeout')) {
					userFriendlyError = 'Request timed out - please try again';
				}

				setTokensError(userFriendlyError);
			}
		} finally {
			if (tokensRequestIdRef.current === requestId) {
				tokensFetchInFlightRef.current = false;

				if (mountedRef.current) {
					if (shouldShowSkeleton) {
						setTokensLoading(false);
					} else {
						setTokensRefreshing(false);
					}
				}
			}
		}
	}, [adminAddress, client, cacheKey]);

	React.useEffect(() => {
		if (!cacheKey) {
			return;
		}

		let cancelled = false;

		const loadCache = async () => {
			try {
				const cached = await hydrateCreatedTokensFromCache(cacheKey);
				if (!cancelled && cached.length > 0) {
					setCreatedTokens(cached);
					hasLoadedTokensRef.current = true;
				}
			} catch (error) {
				secureLogger.warn('ManageTokens.failedToLoadCache', { cacheKey, error });
			}
		};
		void loadCache();

		return() => {
			cancelled = true;
		};
	}, [cacheKey]);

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
			return'0';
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

	// Load tokens when component mounts
	React.useEffect(() => {
		void loadCreatedTokens({ showSkeleton: true, force: true });
	}, [loadCreatedTokens]);

	// Reset list when component unmounts
        React.useEffect(() => {
                return() => {
                        if (resetManageTokensList) {
                                resetManageTokensList();
                        }
                };
        }, [resetManageTokensList]);

        React.useEffect(() => {
                initialTokenAddressRef.current = initialTokenAddress ?? null;
        }, [initialTokenAddress]);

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

	// Footer
	const footerContent = React.useMemo(() => (
		<div className="pinned-actions">
			<ActionButton
				label="Add new token"
				icon={<Plus size={16} />}
				onClick={onCreateToken}
				variant="primary"
				fullWidth
				disabled={!onCreateToken}
			/>
		</div>
	), [onCreateToken]);

	React.useEffect(() => {
		if (onFooterChange) {
			onFooterChange(footerContent);
		}
	}, [onFooterChange, footerContent]);

	// Footer rendered internally - no hoisting

	return(
		<div className="manage-tokens-content">
			<div className="unified-page-header">
				<h1>Manage Tokens</h1>
				<p>View and manage your created tokens</p>
			</div>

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
								void loadCreatedTokens({ showSkeleton: true, force: true });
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

										return(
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
												size="compact"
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

		</div>
	);
}
