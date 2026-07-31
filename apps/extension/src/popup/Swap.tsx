import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpDown, CheckCircle2, ChevronDown, Clock, LockKeyhole, Search, Settings, UserRoundPlus, Plus, Wallet, Globe, BadgeCheck, CreditCard } from 'lucide-react';
import keetaLogo from '../../../../icons/keeta-logo.jpg';
import alpacaLogo from '../../../../icons/alpaca-logo.png';
import murphyLogo from '../../../../icons/murphy-logo.png';
import { FX, lib as AnchorLib, getDefaultResolverConfig } from '~/lib/platform/keeta-anchor';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { Schema, Either, Effect, FiberId } from 'effect';
import { Button, Input, SwapCard, BackButton } from '@keythings/extension-ui';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateTokenBalancesQueries } from '~/lib/use-token-balance';
import { PopupPageHeader } from './components/PopupPageHeader';
import ActionButton from './components/ActionButton';
import { ReviewAddressDisplay } from './components/ReviewAddressDisplay';
import { secureLogger } from '~/lib/secure-logger';
import { getResolvers, getDefaultResolverTokens, type ResolverRecord } from '~/lib/resolvers';
import {
	formatTokenAmount,
	formatTokenAmountWithCommas,
	createFallbackTokenIcon,
	getBaseTokenIcon,
	getTokenIconDataUrl,
	getTokenIconFromMetadata,
	parseDecimalStringToBigInt
} from '~/lib/keeta-amount-utils';
import type { TokenRow } from '~/types/token';
import { useFocusTrap } from '~/lib/use-focus-trap';
import { useUserClient } from '~/lib/use-user-client';
import { sendRuntimeMessage } from '~/lib/runtime-messaging';
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION } from './hooks/useSlidingPanels';
import { getWalletSettings } from '~/lib/settings';
import { useKeeta } from '~/lib/keeta-provider';
import {
	createSwapFormStore,
	useSwapFormStore,
	setSwapField,
	resetSwapForm,
	type SwapReviewData as StoreSwapReviewData
} from '~/features/swap/model';
import { useSwapTradeableTokens } from '~/lib/use-swap-tradeable-tokens';
import { useResolverTokens } from '~/lib/use-resolver-tokens';
import { createFxClient, asFxToken } from '~/features/swap/model/swap-utils';
import {
	useResolversQuery,
	useWalletSettingsQuery,
	usePossibleConversionsQuery,
	useSwapEstimateQuery
} from '~/lib/swap-hooks';
import { showToast } from '~/lib/ui-store';
import './styles/pages/send-grouped-review.css';
import './styles/pages/send-grouped-form.css';


const RECOMMENDED_RESOLVERS = [
	{
		id: 'alpaca-dex',
		name: 'Alpaca DEX',
		address: 'keeta_aabyuc4ce7n7n7gyjbcszpxlawujaacpu2wj72fljjjhhhyf25xmj66gand2ori',
		logo: alpacaLogo
	},
	{
		id: 'murphy-dex',
		name: 'Murphy DEX',
		address: 'keeta_athqkb6yw6h2e436xxaakuy4bctrqkqfctvy5xsp3ugvb3avv56zruxjcxauq',
		logo: murphyLogo
	}
];

import { PROCESSING_ANIMATION_URL as PROCESSING_AVATAR_URL, getCryptoIconUrl } from './lib/assets';

const sanitizeAmount = (value: string): string => {
	const trimmed = value.trim();
	if (!trimmed) {
		return '';
	}

	const normalized = trimmed.replace(/,/g, '.').replace(/[^0-9.]/g, '');
	if (!normalized) {
		return '';
	}

	const [whole, ...rest] = normalized.split('.');
	const combinedFractional = rest.join('');
	const safeWhole = (whole || '0').replace(/^0+(?=\d)/, '') || '0';
	if (combinedFractional.length === 0) {
		if (rest.length > 0) {
			return `${safeWhole}.`;
		}
		return safeWhole;
	}

	const safeFractional = combinedFractional.slice(0, 9);
	return `${safeWhole}.${safeFractional}`.replace(/\.$/, '');
};

const formatDecimalWithCommas = (value: string): string => {
	const trimmed = value.trim();
	if (!trimmed) {
		return '';
	}

	const [intPart, fracPart] = trimmed.split('.');
	const sign = intPart.startsWith('-') ? '-' : '';
	const digits = sign ? intPart.slice(1) : intPart;
	const withCommas = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
	return fracPart !== undefined ? `${sign}${withCommas}.${fracPart}` : `${sign}${withCommas}`;
};

const shortAddress = (value: string): string =>
	value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

const formatResolverAddress = (value: string): string => {
	const trimmed = value.trim();
	const prefix = 'keeta_';
	if (trimmed.startsWith(prefix) && trimmed.length > prefix.length + 5) {
		return `${prefix}${trimmed.slice(-5)}`;
	}
	return trimmed;
};

const _formatTokenLabel = (token: TokenRow): string => {
	if (token.ticker && token.name) {
		return `${token.ticker} · ${token.name}`;
	}
	if (token.ticker) {
		return token.ticker;
	}
	if (token.name) {
		return token.name;
	}
	return token.token.length > 16 ? `${token.token.slice(0, 10)}…${token.token.slice(-4)}` : token.token;
};

const createAmountSchema = (decimalPlaces: number) =>
	Schema.String.pipe(
		Schema.minLength(1),
		Schema.pattern(/^\d+(?:\.\d+)?$/, { message: () => 'Enter a valid amount.' }),
		Schema.filter((value: string) => {
			const trimmed = value.trim();
			if (!trimmed) return 'Amount is required.';
			const parts = trimmed.split('.', 2);
			const fractionalPart = parts[1] ?? '';
			if (decimalPlaces >= 0) {
				const overflow = fractionalPart.slice(decimalPlaces);
				const hasPrecisionOverflow = overflow.replace(/0+$/u, '').length > 0;
				if (hasPrecisionOverflow) return 'Input exceeds token precision.';
			}
			return undefined;
		})
	);

const SwapExecutionSchema = Schema.Struct({
	fromTokenAddress: Schema.String.pipe(Schema.minLength(1)),
	toTokenAddress: Schema.String.pipe(Schema.minLength(1)),
	amount: Schema.String.pipe(Schema.minLength(1))
});

const ResolverTokensSchema = Schema.Array(
	Schema.Struct({
		token: Schema.String.pipe(Schema.minLength(1)),
		currency: Schema.String.pipe(Schema.minLength(1))
	})
);

type SwapExecutionInput = Schema.Schema.Type<typeof SwapExecutionSchema>;

type SwapStep = 'form' | 'review' | 'password' | 'processing' | 'result';

const SWAP_STEP_FLOW: readonly SwapStep[] = ['form', 'review', 'password', 'processing', 'result'];

type SwapReviewData = {
	fromToken: TokenRow;
	toToken: TokenRow;
	sendAmount: bigint;
	sendDisplay: string;
	receiveDisplay: string | null;
};

type SwapProps = {
	onBack: () => void;
	tokens: TokenRow[];
	baseTokenAddress?: string;
	onNavigateToAddResolver?: () => void;
	onNavigateToSettings?: () => void;
	onFooterChange?: (footer: React.ReactNode) => void;
	onProgressChange?: (progress: number | null) => void;
};

export default function Swap({
	onBack,
	tokens,
	baseTokenAddress,
	onNavigateToAddResolver,
	onNavigateToSettings,
	onFooterChange,
	onProgressChange
}: SwapProps) {
	const { client, accountAddress, network } = useUserClient();
	const queryClient = useQueryClient();
	const { unlockSession, getTokenMetadata } = useKeeta((state) => ({
		unlockSession: state.unlockSession,
		getTokenMetadata: state.getTokenMetadata
	}));

	// ─── Zustand Store ─────────────────────────────────────────────────────────
	// Create store instance for this component (avoids state bleeding)
	const storeRef = useRef(createSwapFormStore());
	const store = storeRef.current;

	// Store selectors - fine-grained subscriptions
	const fromToken = useSwapFormStore(store, (s) => s.fromToken);
	const toToken = useSwapFormStore(store, (s) => s.toToken);
	const amount = useSwapFormStore(store, (s) => s.amount);
	const resolverAddress = useSwapFormStore(store, (s) => s.resolverAddress);
	const isResolverMenuOpen = useSwapFormStore(store, (s) => s.isResolverMenuOpen);
	const resolvers = useSwapFormStore(store, (s) => s.resolvers);
	const isTokenMenuOpen = useSwapFormStore(store, (s) => s.isTokenMenuOpen);
	const activeTokenSelector = useSwapFormStore(store, (s) => s.activeTokenSelector);
	const swapError = useSwapFormStore(store, (s) => s.error);
	const swapResultMessage = useSwapFormStore(store, (s) => s.resultMessage);
	const estimatedReceive = useSwapFormStore(store, (s) => s.estimatedReceive);
	const tradeableToTokens = useSwapFormStore(store, (s) => s.tradeableToTokens);
	const allTradeableToTokens = useSwapFormStore(store, (s) => s.allTradeableToTokens);
	const validSourceAddresses = useSwapFormStore(store, (s) => s.validSourceAddresses);
	const externalFxTokens = useSwapFormStore(store, (s) => s.externalFxTokens);
	const receiveAmountPreview = useSwapFormStore(store, (s) => s.receiveAmountPreview);
	const isReceivePreviewLoading = useSwapFormStore(store, (s) => s.isReceivePreviewLoading);
	const isTokensLoading = useSwapFormStore(store, (s) => s.isTokensLoading);
	const isMetadataLoading = useSwapFormStore(store, (s) => s.isMetadataLoading);
	const previewRateText = useSwapFormStore(store, (s) => s.previewRateText);
	const previewCostText = useSwapFormStore(store, (s) => s.previewCostText);
	const reviewData = useSwapFormStore(store, (s) => s.reviewData);
	const sending = useSwapFormStore(store, (s) => s.isSending);
	const requirePasswordPerTransaction = useSwapFormStore(store, (s) => s.requirePasswordPerTransaction);
	const processingVideoError = useSwapFormStore(store, (s) => s.processingVideoError);

	// ─── Local State (Security-sensitive) ──────────────────────────────────────
	// Password MUST remain as local useState - never stored in Zustand
	const [password, setPassword] = useState('');

	// ─── Refs ──────────────────────────────────────────────────────────────────
	const resolverMenuRef = useRef<HTMLDivElement | null>(null);
	const tokenMenuRef = useRef<HTMLDivElement | null>(null);
	const containerRef = useRef<HTMLDivElement | null>(null);
	const handleCloseRef = useRef<() => void>(() => { });
	// Cache the estimate from preview to skip re-fetching during submit

	const cachedEstimateRef = useRef<any>(null);
	// Cache the quote to skip getQuote during submit (pre-fetched during review)

	const cachedQuoteRef = useRef<any>(null);

	// ─── Store Setter Helpers ──────────────────────────────────────────────────
	const setFromToken = useCallback((value: string) => setSwapField(store, 'fromToken', value), [store]);
	const setToToken = useCallback((value: string) => setSwapField(store, 'toToken', value), [store]);
	const setAmount = useCallback((value: string) => setSwapField(store, 'amount', value), [store]);
	const setResolverAddress = useCallback((value: string) => setSwapField(store, 'resolverAddress', value), [store]);
	const setResolverMenuOpen = useCallback((value: boolean) => setSwapField(store, 'isResolverMenuOpen', value), [store]);
	const setResolvers = useCallback((value: ResolverRecord[]) => setSwapField(store, 'resolvers', value), [store]);
	const setTokenMenuOpen = useCallback((value: boolean) => setSwapField(store, 'isTokenMenuOpen', value), [store]);
	const setActiveTokenSelector = useCallback((value: 'from' | 'to' | null) => setSwapField(store, 'activeTokenSelector', value), [store]);
	const setSwapError = useCallback((value: string | null) => setSwapField(store, 'error', value), [store]);
	const setSwapResultMessage = useCallback((value: string | null) => setSwapField(store, 'resultMessage', value), [store]);
	const setEstimatedReceive = useCallback((value: string | null) => setSwapField(store, 'estimatedReceive', value), [store]);
	const setTradeableToTokens = useCallback((value: string[]) => setSwapField(store, 'tradeableToTokens', value), [store]);
	const setAllTradeableToTokens = useCallback((value: string[]) => setSwapField(store, 'allTradeableToTokens', value), [store]);
	const setValidSourceAddresses = useCallback((value: Set<string>) => setSwapField(store, 'validSourceAddresses', value), [store]);
	const setExternalFxTokens = useCallback((value: TokenRow[]) => setSwapField(store, 'externalFxTokens', value), [store]);
	const setReceiveAmountPreview = useCallback((value: string) => setSwapField(store, 'receiveAmountPreview', value), [store]);
	const setIsReceivePreviewLoading = useCallback((value: boolean) => setSwapField(store, 'isReceivePreviewLoading', value), [store]);
	const setIsTokensLoading = useCallback((value: boolean) => setSwapField(store, 'isTokensLoading', value), [store]);
	const setIsMetadataLoading = useCallback((value: boolean) => setSwapField(store, 'isMetadataLoading', value), [store]);
	const setPreviewRateText = useCallback((value: string | null) => setSwapField(store, 'previewRateText', value), [store]);
	const setPreviewCostText = useCallback((value: string | null) => setSwapField(store, 'previewCostText', value), [store]);
	const setReviewData = useCallback((value: SwapReviewData | null) => setSwapField(store, 'reviewData', value), [store]);
	const setSending = useCallback((value: boolean) => setSwapField(store, 'isSending', value), [store]);
	const setRequirePasswordPerTransaction = useCallback((value: boolean) => setSwapField(store, 'requirePasswordPerTransaction', value), [store]);
	const setProcessingVideoError = useCallback((value: boolean) => setSwapField(store, 'processingVideoError', value), [store]);

	// ─── Cleanup on unmount ────────────────────────────────────────────────────
	useEffect(() => {
		return () => {
			resetSwapForm(store);
		};
	}, [store]);

	// ─── TanStack Query: Resolver Tokens ──────────────────────────────────────
	// Auto-cached with stale-while-revalidate
	const { resolverSupportedTokens } = useResolverTokens(
		client,
		network === 'test' || network === 'main' ? network : null
	);

	const {
		active: step,
		previous: previousStep,
		direction: stepDirection,
		animating: isStepAnimating,
		goTo: goToStepInternal
	} = useSlidingPanels<SwapStep>({
		initial: 'form',
		order: SWAP_STEP_FLOW,
		duration: SLIDING_PANEL_TRANSITION_DURATION
	});
	const isSidePanel = useMemo(() => {
		if (typeof window === 'undefined') return false;
		return new URLSearchParams(window.location.search).get('view') === 'sidepanel';
	}, []);

	const goToStep = useCallback((next: SwapStep) => goToStepInternal(next), [goToStepInternal]);

	const handleClose = useCallback(() => {
		onBack();
	}, [onBack]);

	useEffect(() => {
		handleCloseRef.current = handleClose;
	}, [handleClose]);

	useEffect(() => {
		if (step !== 'result') {
			return;
		}

		const dismiss = () => handleCloseRef.current();
		const timeoutId = window.setTimeout(dismiss, 3000);
		const container = containerRef.current;

		container?.addEventListener('click', dismiss);

		return () => {
			window.clearTimeout(timeoutId);
			container?.removeEventListener('click', dismiss);
		};
	}, [step]);

	useFocusTrap(tokenMenuRef, isTokenMenuOpen, 'swap.token-menu');
	useFocusTrap(resolverMenuRef, isResolverMenuOpen, 'swap.resolver-menu');

	// ─── TanStack Query: Resolvers & Settings ──────────────────────────────────
	const { data: resolversData } = useResolversQuery(network === 'test' || network === 'main' ? network : null);

	useEffect(() => {
		if (resolversData) {
			setResolvers(resolversData);
		}
	}, [resolversData, setResolvers]);

	const { data: settingsData } = useWalletSettingsQuery();

	useEffect(() => {
		if (settingsData) {
			setRequirePasswordPerTransaction(settingsData.requirePasswordPerTransaction);
		}
	}, [settingsData, setRequirePasswordPerTransaction]);

	const sortedTokens = useMemo(() => {
		return [...tokens].sort((a, b) => {
			const tickerA = a.ticker ?? '';
			const tickerB = b.ticker ?? '';
			if (tickerA && tickerB) {
				const byTicker = tickerA.localeCompare(tickerB);
				if (byTicker !== 0) {
					return byTicker;
				}
			}
			const nameA = a.name ?? '';
			const nameB = b.name ?? '';
			return nameA.localeCompare(nameB);
		});
	}, [tokens]);

	useEffect(() => {
		if (sortedTokens.length === 0) {
			return;
		}

		// Set fromToken only if empty
		const currentFromToken = store.getState().fromToken;
		if (!currentFromToken) {
			const preferred = baseTokenAddress
				? sortedTokens.find((token) => token.token === baseTokenAddress)
				: undefined;
			setFromToken((preferred ?? sortedTokens[0]).token);
		}

		// Set toToken only if empty
		const currentToToken = store.getState().toToken;
		if (!currentToToken) {
			const fallback = sortedTokens.find((token) => {
				if (baseTokenAddress && token.token === baseTokenAddress) {
					return false;
				}
				return true;
			});
			if (fallback) {
				setToToken(fallback.token);
			} else {
				setToToken(sortedTokens[0].token);
			}
		}
	}, [baseTokenAddress, sortedTokens, store, setFromToken, setToToken]);

	const handleAmountChange: React.ChangeEventHandler<HTMLInputElement> = (event) => {
		const sanitized = sanitizeAmount(event.target.value);
		setAmount(sanitized);
	};

	const fromTokenRow = useMemo(
		() => sortedTokens.find((token) => token.token === fromToken) ?? null,
		[sortedTokens, fromToken]
	);

	const filteredToTokens = useMemo(() => {
		if (allTradeableToTokens.length === 0) {
			return [] as TokenRow[];
		}
		const allowed = new Set(allTradeableToTokens);
		// Include owned tokens that are FX-tradeable
		const ownedTradeableTokens = sortedTokens.filter((token) => allowed.has(token.token));
		// Also include external FX tokens (tokens user doesn't own but can receive)
		const combined = [...ownedTradeableTokens, ...externalFxTokens];
		// Dedupe by token address (prefer owned tokens if duplicates)
		const seen = new Set<string>();
		return combined.filter((token) => {
			if (seen.has(token.token)) return false;
			seen.add(token.token);
			return true;
		});
	}, [sortedTokens, allTradeableToTokens, externalFxTokens]);

	const toTokenRow = useMemo(
		() => filteredToTokens.find((token) => token.token === toToken) ?? null,
		[filteredToTokens, toToken]
	);

	const fromTokenOptions = useMemo(
		() => sortedTokens,
		[sortedTokens]
	);

	const filteredFromTokens = useMemo(() => {
		// If check is in progress, just return all tokens to avoid weird flashing
		if (isTokensLoading && validSourceAddresses.size === 0) {
			return fromTokenOptions;
		}
		// If we have data, filter by valid sources
		// If validSourceAddresses is empty after loading, it means no tokens are supported
		if (!isTokensLoading && validSourceAddresses.size === 0) {
			return [];
		}
		return fromTokenOptions.filter((token) => validSourceAddresses.has(token.token));
	}, [fromTokenOptions, validSourceAddresses, isTokensLoading]);

	const fromBalanceDisplay = useMemo(() => {
		if (!fromTokenRow) {
			return '0';
		}
		const decimals = fromTokenRow.decimalPlaces ?? 0;
		const fieldType = fromTokenRow.fieldType ?? 'decimalPlaces';
		return formatTokenAmountWithCommas(fromTokenRow.amount, decimals);
	}, [fromTokenRow]);

	const toBalanceDisplay = useMemo(() => {
		if (!toTokenRow) {
			return '0';
		}
		const decimals = toTokenRow.decimalPlaces ?? 0;
		const fieldType = toTokenRow.fieldType ?? 'decimalPlaces';
		return formatTokenAmountWithCommas(toTokenRow.amount, decimals);
	}, [toTokenRow]);
	const handleUseMax = () => {
		if (!fromTokenRow) {
			return;
		}
		const decimals = fromTokenRow.decimalPlaces ?? 0;
		const fieldType = fromTokenRow.fieldType ?? 'decimalPlaces';
		const display = formatTokenAmount(fromTokenRow.amount, decimals);
		setAmount(display);
	};

	const handleSwapDirection = () => {
		if (!fromToken && !toToken) {
			return;
		}
		setFromToken(toToken);
		setToToken(fromToken);
	};

	const formId = 'swap-form';

	// ─── TanStack Query: Possible Conversions ──────────────────────────────────
	const { data: tradeableToTokensData } = usePossibleConversionsQuery(
		client,
		network === 'test' || network === 'main' ? network : null,
		resolverAddress,
		fromTokenRow?.token ?? null
	);

	useEffect(() => {
		if (tradeableToTokensData) {
			setTradeableToTokens(tradeableToTokensData);
		} else {
			setTradeableToTokens([]);
		}
	}, [tradeableToTokensData, setTradeableToTokens]);

	// ─── TanStack Query: Tradeable Tokens Discovery ─────────────────────────────
	const fromTokenAddresses = useMemo(() => fromTokenOptions.map((t) => t.token), [fromTokenOptions]);
	const tradeableTokensQuery = useSwapTradeableTokens({
		client,
		network: network === 'test' || network === 'main' ? network : null,
		resolverAddress,
		fromTokenAddresses
	});

	// Sync query results to Zustand store
	useEffect(() => {
		setAllTradeableToTokens(tradeableTokensQuery.allTradeableTokens);
		setValidSourceAddresses(tradeableTokensQuery.validSourceAddresses);
		setIsTokensLoading(tradeableTokensQuery.isLoading || tradeableTokensQuery.isFetching);
	}, [tradeableTokensQuery.allTradeableTokens, tradeableTokensQuery.validSourceAddresses, tradeableTokensQuery.isLoading, tradeableTokensQuery.isFetching, setAllTradeableToTokens, setValidSourceAddresses, setIsTokensLoading]);

	// Fetch metadata for FX tokens that aren't in the user's wallet
	// Fetch metadata for FX tokens that aren't in the user's wallet
	useEffect(() => {
		if (!allTradeableToTokens.length || !getTokenMetadata) {
			setExternalFxTokens([]);
			return;
		}

		// Calculate needed tokens synchronously to avoid effect churn
		const ownedTokenAddresses = new Set(sortedTokens.map((t) => t.token));
		const externalAddresses = allTradeableToTokens.filter((addr) => !ownedTokenAddresses.has(addr));

		if (externalAddresses.length === 0) {
			setExternalFxTokens([]);
			return;
		}

		const program = Effect.gen(function* () {
			yield* Effect.sync(() => setIsMetadataLoading(true));

			// Fetch metadata in parallel with concurrency limit
			const externalTokens = yield* Effect.all(
				externalAddresses.map((address) =>
					Effect.promise(async () => {
						try {
							const metadata = await getTokenMetadata(address);
							return {
								token: address,
								name: metadata?.name || '',
								ticker: metadata?.ticker || '',
								amount: 0n,
								decimalPlaces: metadata?.decimalPlaces ?? 0,
								fieldType: (metadata?.fieldType ?? 'decimalPlaces') as 'decimalPlaces',
								metadata: metadata?.fullMetadata
							};
						} catch {
							// Return stripped token on failure (null/empty handling filtered later)
							return {
								token: '',
								name: '',
								ticker: '',
								amount: 0n,
								decimalPlaces: 0,
								fieldType: 'decimalPlaces' as const
							};
						}
					})
				),
				{ concurrency: 10 }
			).pipe(
				Effect.map((tokens) => tokens.filter((t) => t.token !== ''))
			);

			yield* Effect.sync(() => {
				setExternalFxTokens(externalTokens);
				setIsMetadataLoading(false);
			});
		}).pipe(
			Effect.catchAll((error) =>
				Effect.sync(() => {
					secureLogger.warn('Swap: failed to load external token metadata', error);
					setIsMetadataLoading(false);
				})
			)
		);

		const fiber = Effect.runFork(program);

		return () => {
			Effect.runSync(fiber.interruptAsFork(FiberId.none));
		};
	}, [allTradeableToTokens, sortedTokens, getTokenMetadata]);

	useEffect(() => {
		if (!filteredToTokens.length) {
			return;
		}

		const currentToToken = store.getState().toToken;
		const hasPrevious = currentToToken && filteredToTokens.some((token) => token.token === currentToToken);
		if (hasPrevious && currentToToken !== fromToken) {
			return;
		}

		const fallback =
			filteredToTokens.find((token) => token.token !== fromToken) ?? filteredToTokens[0];
		setToToken(fallback.token);
	}, [filteredToTokens, fromToken, store, setToToken]);

	useEffect(() => {
		if (!fromTokenOptions.length) {
			return;
		}

		const currentFromToken = store.getState().fromToken;
		const hasPrevious = currentFromToken && fromTokenOptions.some((token) => token.token === currentFromToken);
		if (hasPrevious) {
			return;
		}

		setFromToken(fromTokenOptions[0].token);
	}, [fromTokenOptions, store, setFromToken]);

	// ─── TanStack Query: Swap Estimate ─────────────────────────────────────────
	const [debouncedAmount, setDebouncedAmount] = useState(amount);

	useEffect(() => {
		const timer = setTimeout(() => {
			setDebouncedAmount(amount);
		}, 400);
		return () => clearTimeout(timer);
	}, [amount]);

	const estimateInput = useMemo(() => {
		if (!fromTokenRow || !toTokenRow) return null;
		const trimmed = debouncedAmount.trim();
		if (!trimmed) return null;

		// Basic validation before parsing
		const decimals = fromTokenRow.decimalPlaces ?? 0;
		const amountSchema = createAmountSchema(decimals);
		const amountResult = Schema.decodeUnknownEither(amountSchema)(trimmed);
		if (Either.isLeft(amountResult)) return null;

		try {
			const parsed = parseDecimalStringToBigInt(trimmed, decimals);
			return { amount: parsed, amountString: trimmed };
		} catch {
			return null;
		}
	}, [debouncedAmount, fromTokenRow, toTokenRow]);

	const { data: estimateWithProvider, isFetching: isEstimateFetching } = useSwapEstimateQuery({
		client,
		network: network === 'test' || network === 'main' ? network : null,
		resolverAddress,
		fromTokenAddress: fromTokenRow?.token ?? null,
		toTokenAddress: toTokenRow?.token ?? null,
		amount: estimateInput?.amount ?? null,
		amountString: estimateInput?.amountString ?? ''
	});

	// Sync estimate to store
	useEffect(() => {
		const program = Effect.gen(function* () {
			yield* Effect.sync(() => setIsReceivePreviewLoading(isEstimateFetching));

			if (!estimateWithProvider) {
				if (!isEstimateFetching) {
					yield* Effect.sync(() => {
						setReceiveAmountPreview('0');
						setPreviewRateText(null);
						setPreviewCostText(null);
					});
				}
				return;
			}

			// Cache for submit
			cachedEstimateRef.current = estimateWithProvider;

			const estimate = estimateWithProvider.estimate;
			if (!toTokenRow || !fromTokenRow || !estimateInput) {
				return;
			}

			yield* Effect.sync(() => {
				try {
					// Format Receive Amount
					const toDecimals = toTokenRow.decimalPlaces ?? 0;
					const receiveDisplay = formatTokenAmount(estimate.convertedAmount, toDecimals);
					setReceiveAmountPreview(receiveDisplay);

					// Format Rate
					const fromDecimals = fromTokenRow.decimalPlaces ?? 0;
					const oneUnit = 10n ** BigInt(fromDecimals);
					let rateText: string | null = null;
					if (estimateInput.amount > 0n && estimate.convertedAmount > 0n) {
						const rateReceive = (estimate.convertedAmount * oneUnit) / estimateInput.amount;
						const rateReceiveDisplay = formatTokenAmount(rateReceive, toDecimals);
						const fromTicker = fromTokenRow.ticker ?? 'Token';
						const toTicker = toTokenRow.ticker ?? 'Token';
						rateText = `1 ${fromTicker} = ${rateReceiveDisplay} ${toTicker}`;
					}
					setPreviewRateText(rateText);

					// Format Cost
					let costText: string | null = null;
					if (estimate.expectedCost) {
						const costMin = estimate.expectedCost.min ?? 0n;
						const costMax = estimate.expectedCost.max ?? 0n;
						const costDecimals = fromDecimals;
						const costMinDisplay = formatTokenAmount(costMin, costDecimals);
						const costMaxDisplay = formatTokenAmount(costMax, costDecimals);
						const costTicker = fromTokenRow.ticker ?? 'Token';
						if (costMin === costMax) {
							costText = `${costMinDisplay} ${costTicker}`;
						} else {
							costText = `${costMinDisplay} ~ ${costMaxDisplay} ${costTicker}`;
						}
					}
					setPreviewCostText(costText);
				} catch (error) {
					secureLogger.warn('Swap: failed to format estimate', error);
				}
			});
		}).pipe(
			Effect.catchAll((error) =>
				Effect.sync(() => {
					secureLogger.warn('Swap: failed to sync estimate', error);
				})
			)
		);

		const fiber = Effect.runFork(program);

		return () => {
			Effect.runSync(fiber.interruptAsFork(FiberId.none));
		};
	}, [
		estimateWithProvider,
		isEstimateFetching,
		toTokenRow,
		fromTokenRow,
		estimateInput,
		setReceiveAmountPreview,
		setPreviewRateText,
		setPreviewCostText,
		setIsReceivePreviewLoading
	]);

	const validateAndPrepareReview = useCallback(
		(): {
			parsedAmount: bigint | null;
			from: TokenRow | null;
			to: TokenRow | null;
			error?: string;
		} => {
			if (!client) {
				return { parsedAmount: null, from: null, to: null, error: 'Wallet is not connected.' };
			}

			if (!fromTokenRow || !toTokenRow) {
				return { parsedAmount: null, from: null, to: null, error: 'Select tokens to swap.' };
			}

			const executionCandidate: SwapExecutionInput = {
				fromTokenAddress: fromTokenRow.token,
				toTokenAddress: toTokenRow.token,
				amount: amount.trim()
			};

			const baseValidation = Schema.decodeUnknownEither(SwapExecutionSchema)(executionCandidate);
			if (Either.isLeft(baseValidation)) {
				return {
					parsedAmount: null,
					from: null,
					to: null,
					error: 'Invalid swap details.'
				};
			}

			const validatedData = baseValidation.right;
			const decimals = fromTokenRow.decimalPlaces ?? 0;
			const amountSchema = createAmountSchema(decimals);
			const amountResult = Schema.decodeUnknownEither(amountSchema)(validatedData.amount);
			if (Either.isLeft(amountResult)) {
				return {
					parsedAmount: null,
					from: null,
					to: null,
					error: 'Enter a valid amount.'
				};
			}

			const amountValue = amountResult.right;
			const fieldType = fromTokenRow.fieldType ?? 'decimalPlaces';
			let parsedAmount: bigint;
			try {
				parsedAmount = parseDecimalStringToBigInt(amountValue, decimals);
			} catch (error) {
				secureLogger.warn('Swap: amount parsing error during review preparation', error);
				return {
					parsedAmount: null,
					from: null,
					to: null,
					error: 'Unable to interpret the amount provided.'
				};
			}

			if (parsedAmount <= 0n) {
				return {
					parsedAmount: null,
					from: null,
					to: null,
					error: 'Amount must be greater than zero.'
				};
			}

			return { parsedAmount, from: fromTokenRow, to: toTokenRow };
		},
		[amount, client, fromTokenRow, toTokenRow]
	);

	const hasValidForm = useMemo(() => {
		if (!fromToken || !toToken || fromToken === toToken) {
			return false;
		}
		const trimmed = amount.trim();
		if (!trimmed) {
			return false;
		}
		const value = Number(trimmed);
		if (!Number.isFinite(value) || value <= 0) {
			return false;
		}

		// Valid quote overrides tradeable list restriction
		// This handles cases where the supported tokens list might be stale or incomplete
		// but the resolver is actually able to provide a quote for the pair.
		if (estimateWithProvider && (estimateWithProvider as any).estimate?.convertedAmount > 0n) {
			return true;
		}

		if (!tradeableToTokens.length) {
			return false;
		}

		return tradeableToTokens.includes(toToken);
	}, [amount, fromToken, toToken, tradeableToTokens, estimateWithProvider]);

	const handleReviewSubmit: React.FormEventHandler<HTMLFormElement> = (event) => {
		event.preventDefault();
		if (!hasValidForm) {
			return;
		}

		const { parsedAmount, from, to, error } = validateAndPrepareReview();
		if (!parsedAmount || !from || !to || error) {
			setSwapError(error ?? 'Invalid swap details.');
			return;
		}

		setSwapError(null);
		setSwapResultMessage(null);

		try {
			const fromDecimals = from.decimalPlaces ?? 0;
			const fromFieldType = from.fieldType ?? 'decimalPlaces';
			const sendDisplay = formatTokenAmountWithCommas(parsedAmount, fromDecimals);
			const receiveDisplay =
				estimatedReceive ??
				(receiveAmountPreview && to.ticker
					? `${receiveAmountPreview} ${to.ticker}`.trim()
					: null);

			const review: SwapReviewData = {
				fromToken: from,
				toToken: to,
				sendAmount: parsedAmount,
				sendDisplay,
				receiveDisplay
			};

			setReviewData(review);
			goToStep('review');

			// Pre-fetch quote while user reviews (saves ~1-2s during submit)
			if (cachedEstimateRef.current) {
				void (cachedEstimateRef.current as { getQuote: () => Promise<unknown> }).getQuote().then((q) => {
					cachedQuoteRef.current = q;
				});
			}
		} catch (error) {
			secureLogger.warn('Swap: failed to prepare review data', error);
			setSwapError('Failed to prepare swap review. Please try again.');
		}
	};

	const submitSwap = useCallback(async () => {
		if (!client) {
			setSwapError('Wallet is not connected.');
			return;
		}

		if (!reviewData) {
			setSwapError('Swap details are missing. Please go back and review the form.');
			return;
		}

		setSwapError(null);
		setSwapResultMessage(null);
		setEstimatedReceive(null);

		let fxClient: InstanceType<typeof FX.Client>;
		try {
			fxClient = createFxClient(client, resolverAddress);
		} catch (error) {
			secureLogger.error('Swap: failed to initialize FX client', error);
			setSwapError('Swap service is not available at the moment.');
			return;
		}

		const from = reviewData.fromToken;
		const to = reviewData.toToken;
		const parsedAmount = reviewData.sendAmount;

		const conversionRequest = {
			from: asFxToken(from.token),
			to: asFxToken(to.token),
			amount: parsedAmount,
			affinity: 'from' as const
		};

		try {
			// Reuse cached estimate from preview if available (saves ~2s network call)
			let estimateWithProvider = cachedEstimateRef.current;
			if (!estimateWithProvider) {
				const estimates = await fxClient.getEstimates(conversionRequest);
				if (!estimates || estimates.length === 0) {
					setSwapError('No swap providers available for this token pair.');
					return;
				}
				estimateWithProvider = estimates[0];
			}
			const estimate = (estimateWithProvider as { estimate: { convertedAmount: bigint; expectedCost?: { min?: bigint; max?: bigint }}}).estimate;

			try {
				const toDecimals = to.decimalPlaces ?? 0;
				const toFieldType = to.fieldType ?? 'decimalPlaces';
				const receiveDisplay = formatTokenAmountWithCommas(
					estimate.convertedAmount,
					toDecimals
				);
				const receiveTicker = to.ticker ?? 'Token';
				setEstimatedReceive(`${receiveDisplay} ${receiveTicker}`.trim());
			} catch (formatError) {
				secureLogger.warn('Swap: failed to format estimate for display', formatError);
			}

			// Use pre-fetched quote if available (saves ~1-2s network call)
			type QuoteType = { createExchange: () => Promise<{ exchange: { exchangeID: string }; getExchangeStatus: () => Promise<unknown> }> };
			const quoteWithProvider: QuoteType = cachedQuoteRef.current ?? await (estimateWithProvider as { getQuote: () => Promise<QuoteType> }).getQuote();
			const exchangeWithProvider = await quoteWithProvider.createExchange();

			// Keeta has 400ms finality - use matching retry delays
			const maxAttempts = 5;
			const statusPollDelayMs = 400;
			let statusOk = false;
			let lastError: unknown;

			for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
				try {
					await exchangeWithProvider.getExchangeStatus();
					statusOk = true;
					break;
				} catch (error) {
					lastError = error;
					if (attempt < maxAttempts - 1) {
						await new Promise((resolve) => setTimeout(resolve, statusPollDelayMs));
					}
				}
			}

			if (!statusOk) {
				secureLogger.warn('Swap: FX exchange status polling failed', lastError);
				setSwapError(
					'Swap submitted but status could not be confirmed. Please check your activity later.'
				);
				return;
			}

			setSwapResultMessage('Swap completed successfully.');

			// The swap moved both sides of the pair and paid a fee.
			await invalidateTokenBalancesQueries(queryClient);

			// Report transaction submission (non-critical - failures shouldn't show error toast)
			const statusTimestamp = Date.now();

			try {
				await sendRuntimeMessage({
					type: 'TRANSACTION_SUBMITTED',
					transactionHash: null,
					timestamp: statusTimestamp
				});
			} catch (error) {
				secureLogger.warn('Swap: failed to notify transaction submission', error);
			}

			// Then report FX swap status (may fail, but shouldn't show error toast)
			try {
				const fromDecimals = from.decimalPlaces ?? 0;
				const fromFieldType = from.fieldType ?? 'decimalPlaces';
				const sendDisplay = formatTokenAmountWithCommas(
					parsedAmount,
					fromDecimals
				);

				const toDecimals = to.decimalPlaces ?? 0;
				const toFieldType = to.fieldType ?? 'decimalPlaces';
				const receiveDisplay = formatTokenAmountWithCommas(
					estimate.convertedAmount,
					toDecimals
				);

				const sendTickerSafe =
					typeof from.ticker === 'string' && from.ticker.trim().length > 0
						? from.ticker.trim()
						: undefined;

				const receiveTickerSafe =
					typeof to.ticker === 'string' && to.ticker.trim().length > 0
						? to.ticker.trim()
						: undefined;

				await sendRuntimeMessage({
					type: 'ANCHOR_FX_SWAP_STATUS',
					exchangeId: exchangeWithProvider.exchange.exchangeID,
					status: 'completed',
					fromToken: from.token,
					toToken: to.token,
					sendAmount: sendDisplay,
					sendTicker: sendTickerSafe,
					receiveAmount: receiveDisplay,
					receiveTicker: receiveTickerSafe,
					updatedAt: statusTimestamp
				});
			} catch (fxError) {
				secureLogger.warn('Swap: failed to record FX swap status', fxError);
			}
		} catch (error) {
			secureLogger.error('Swap: failed to execute swap', error);
			setSwapError('Failed to submit swap. Please try again.');
		}
	}, [client, reviewData, resolverAddress]);

	const handleSign = async () => {
		if (!reviewData) {
			return;
		}

		if (requirePasswordPerTransaction) {
			goToStep('password');
			return;
		}

		setSending(true);
		goToStep('processing');

		try {
			await submitSwap();
			goToStep('result');
		} finally {
			setSending(false);
		}
	};

	const handlePasswordSubmit: React.FormEventHandler<HTMLFormElement> = async (event) => {
		event.preventDefault();
		if (!password.trim()) {
			setSwapError('Password is required.');
			return;
		}

		setSwapError(null);
		setSending(true);

		try {
			const result = await unlockSession(password.trim());
			if (!result.success) {
				setSwapError(result.error || 'Unable to unlock wallet.');
				setSending(false);
				return;
			}

			goToStep('processing');
			await submitSwap();
			goToStep('result');
		} catch (error) {
			secureLogger.error('Swap: failed to unlock session', error);
			setSwapError('Unable to unlock session. Try again.');
			setSending(false);
		} finally {
			setPassword('');
		}
	};

	const footerContent = useMemo(() => {
		if (step === 'form') {
			return (
				<>
					{client && fromTokenOptions.length > 0 && allTradeableToTokens.length === 0 && !isTokensLoading ? (
						<div className="text-xs text-text-secondary mb-2 text-center">
							No tradeable pairs available for selected resolver.
						</div>
					) : null}
					{swapError ? (
						<div className="text-xs text-red-500 mb-2 text-center">
							{swapError}
						</div>
					) : null}
					<ActionButton
						type="submit"
						form={formId}
						label="Review swap"
						icon={<ArrowUpDown size={18} />}
						variant="primary"
						fullWidth
						className="bg-[#90D1C0] hover:bg-[#7BC1AF] text-white border-none rounded-2xl h-12 w-full py-3 text-base font-semibold shadow-sm"
						disabled={!hasValidForm || isTokensLoading}
					/>
				</>
			);
		}

		if (step === 'review') {
			return (
				<ActionButton
					label="Sign swap"
					icon={<ArrowUpDown size={18} />}
					variant="primary"
					fullWidth
					className="bg-[#90D1C0] hover:bg-[#7BC1AF] text-white border-none rounded-2xl h-12 w-full py-3 text-base font-semibold shadow-sm"
					onClick={handleSign}
					disabled={sending}
				/>
			);
		}

		if (step === 'password') {
			return (
				<ActionButton
					type="submit"
					form="swap-password-form"
					label={sending ? 'Unlocking...' : 'Unlock & sign'}
					icon={sending ? <Clock size={18} className="animate-spin" /> : <LockKeyhole size={18} />}
					variant="primary"
					fullWidth
					align="center"
					className="bg-[#90D1C0] hover:bg-[#7BC1AF] text-white border-none rounded-2xl h-12 w-full py-3 text-base font-semibold shadow-sm"
					disabled={!password.trim() || sending}
				/>
			);
		}

		return null;
	}, [
		step,
		client,
		fromTokenOptions.length,
		allTradeableToTokens.length,
		isTokensLoading,
		swapError,
		formId,
		hasValidForm,
		handleSign,
		sending,
		password
	]);

	useEffect(() => {
		if (onFooterChange) {
			onFooterChange(footerContent);
		}
	}, [onFooterChange, footerContent]);

	const progress = useMemo(() => {
		const progressSteps: readonly SwapStep[] = requirePasswordPerTransaction
			? SWAP_STEP_FLOW
			: SWAP_STEP_FLOW.filter((value) => value !== 'password');

		const currentIndex = progressSteps.indexOf(step);
		if (currentIndex === -1) {
			return 0;
		}

		if (progressSteps.length <= 1) {
			return 100;
		}

		return Math.round(((currentIndex + 1) / progressSteps.length) * 100);
	}, [requirePasswordPerTransaction, step]);

	useEffect(() => {
		if (!onProgressChange) {
			return;
		}

		onProgressChange(progress);
		return () => onProgressChange(null);
	}, [onProgressChange, progress]);

	const renderTokenIcon = (token: TokenRow) => {
		const tokenIcon = token.metadata ? getTokenIconFromMetadata(token.metadata) : null;
		const icon = tokenIcon || (token.ticker === 'KTA' ? getBaseTokenIcon() : null);
		const cryptoIconUrl = token.ticker ? getCryptoIconUrl(token.ticker) : undefined;
		const fallbackIcon = !icon ? createFallbackTokenIcon(token.ticker || 'T') : null;
		const src = icon
			? getTokenIconDataUrl(icon)
			: cryptoIconUrl ?? (fallbackIcon ? getTokenIconDataUrl(fallbackIcon) : null);
		const fallbackLabel = token.ticker?.slice(0, 2).toUpperCase() || 'T';

		if (src) {
			if (src) {
				return <img src={src} alt={`${token.ticker || 'Token'} icon`} className="swap-token-icon-img" style={{ width: '20px', height: '20px', borderRadius: '50%', objectFit: 'cover', maxWidth: 'none' }} />;
			}
		}

		return (
			<div className="token-fallback-icon" aria-hidden="true">
				{fallbackLabel}
			</div>
		);
	};

	const openTokenMenu = (selector: 'from' | 'to') => {
		setActiveTokenSelector(selector);
		setTokenMenuOpen(true);
	};

	const closeTokenMenu = () => {
		setTokenMenuOpen(false);
		setActiveTokenSelector(null);
	};

	const handleSelectToken = (token: TokenRow) => {
		if (activeTokenSelector === 'from') {
			setFromToken(token.token);
			// If same token selected for both, swap them or clear the other?
			// Let's just allow it for now, validation handles the error "fromToken === toToken"
			if (token.token === toToken) {
				// Optional: Auto-switch or clear to avoid error state
			}
		} else if (activeTokenSelector === 'to') {
			setToToken(token.token);
		}
		closeTokenMenu();
	};

	const toggleResolverMenu = () => {
		setResolverMenuOpen(!isResolverMenuOpen);
	};

	const handleNavigateToAddResolver = () => {
		secureLogger.debug('Navigate to add resolver');
		setResolverMenuOpen(false);
		if (onNavigateToAddResolver) {
			onNavigateToAddResolver();
		}
	};

	const handleSelectResolver = (resolver: ResolverRecord) => {
		setResolverAddress(resolver.address);
		setResolverMenuOpen(false);
	};

	const handleSelectDefaultResolver = () => {
		setResolverAddress('');
		setResolverMenuOpen(false);
	};

	const stageClasses = ['send-flow-stage', 'sliding-stage'];
	if (isStepAnimating) stageClasses.push('send-flow-stage--animating', 'sliding-stage--animating');

	const getStepTitle = (value: SwapStep) => {
		switch (value) {
			case 'form':
				return 'Swap tokens';
			case 'review':
				return 'Review Swap';
			case 'password':
				return 'Confirm Swap';
			case 'processing':
				return 'Processing';
			case 'result':
				return 'Swap Complete';
			default:
				return 'Swap tokens';
		}
	};

	const getStepIcon = (value: SwapStep) => {
		switch (value) {
			case 'form':
				return <ArrowUpDown size={16} />;
			case 'review':
				return <Search size={16} />;
			case 'password':
				return <LockKeyhole size={16} />;
			case 'processing':
				return <Clock size={16} />;
			case 'result':
				return <CheckCircle2 size={16} />;
			default:
				return <ArrowUpDown size={16} />;
		}
	};

	const handleBack = () => {
		if (step === 'review') {
			goToStep('form');
		} else if (step === 'password') {
			goToStep('review');
		} else {
			onBack();
		}
	};
	const renderStep = (stepToRender: SwapStep) => {
		if (stepToRender === 'form') {
			return (
				<div className="token-form-layout" style={{ display: 'flex', flexDirection: 'column', minHeight: '100%' }}>
					<div className="token-form-body" style={{ flex: 1 }}>
						<form id={formId} className="token-form" onSubmit={handleReviewSubmit}>


							<PopupPageHeader
								title="Swap tokens"
								subtitle="Exchange one token for another."
								className="text-center"
							/>
							{/* Resolver Section - Grouped Card Style */}
							<div className="send-form-grouped-card">
								<div className="send-form-grouped-row">
									<div className="send-form-label">
										<span>Resolver</span>
										<Button
											type="button"
											className="send-form-label-action"
											onClick={toggleResolverMenu}
											variant="ghost"
										>
											<UserRoundPlus size={14} />
											<span>Resolvers</span>
										</Button>
									</div>
									<Input
										type="text"
										className="send-form-grouped-input"
										placeholder="Enter resolver address"
										value={resolverAddress}
										onChange={(e) => setResolverAddress(e.target.value)}
									/>
								</div>
							</div>

							{/* Token Swap Module */}
							<div className="swap-module-container relative flex flex-col gap-2">
								<SwapCard
									label="You Pay"
									token={fromTokenRow}
									balance={fromBalanceDisplay}
									isInput
									amount={amount}
									onTokenClick={() => openTokenMenu('from')}
									onAmountChange={handleAmountChange}
									onMaxClick={handleUseMax}
									renderTokenIcon={renderTokenIcon}
								/>

								<div className="swap-direction-wrapper">
									<Button
										type="button"
										className="swap-direction-btn"
										onClick={handleSwapDirection}
										aria-label="Swap direction"
										variant="ghost"
									>
										<ArrowUpDown size={20} />
									</Button>
								</div>

								<SwapCard
									label="You Receive"
									token={toTokenRow}
									balance={toBalanceDisplay}
									isInput={false}
									amount={receiveAmountPreview ? formatDecimalWithCommas(receiveAmountPreview) : '0'}
									amountLoading={isReceivePreviewLoading}
									tokenLoading={isTokensLoading || isMetadataLoading}
									secondaryText={
										!isReceivePreviewLoading && !isTokensLoading && previewRateText
											? previewRateText
											: null
									}
									onTokenClick={() => openTokenMenu('to')}
									renderTokenIcon={renderTokenIcon}
								/>

								<div
									className="swap-preview-info mt-2 px-3 py-2 bg-surface-secondary rounded-lg text-sm"
									style={{ visibility: previewCostText ? 'visible' : 'hidden', minHeight: '32px' }}
								>
									<div className="flex justify-between items-center">
										<span className="text-text-secondary">Estimated Cost</span>
										<span className="font-medium text-text-primary">{previewCostText || ''}</span>
									</div>
								</div>
							</div >

						</form >
					</div >

				</div >
			);
		}

		if (stepToRender === 'review' && reviewData) {
			return (
				<div className="send-review">
					<PopupPageHeader
						title="Review Swap"
						subtitle="Please review the details before signing."
					/>

					<div className="send-review-grouped-card">
						{/* From */}
						<div className="send-review-grouped-row">
							<div className="send-review-grouped-label">
								<Wallet size={14} />
								<span>From</span>
							</div>
							<div className="send-review-grouped-content">
								<div className="send-review-address-box">
									<ReviewAddressDisplay
										client={client}
										address={accountAddress}
										fallbackName="Your Wallet"
										network="keeta"
									/>
								</div>
							</div>
						</div>

						{/* Swap Pair */}
						<div className="send-review-grouped-row">
							<div className="send-review-grouped-label">
								<ArrowUpDown size={14} />
								<span>Swap Pair</span>
							</div>
							<div className="send-review-grouped-content">
								<span className="send-review-grouped-value">
									{reviewData.fromToken.ticker || 'Token'} → {reviewData.toToken.ticker || 'Token'}
								</span>
							</div>
						</div>

						{/* You Pay */}
						<div className="send-review-grouped-row">
							<div className="send-review-grouped-label">
								<CreditCard size={14} />
								<span>You Pay</span>
							</div>
							<div className="send-review-grouped-content">
								<div className="send-review-grouped-value send-review-amount">
									{reviewData.sendDisplay}
									<span className="send-review-token-pill">
										{reviewData.fromToken.ticker || ''}
										{renderTokenIcon(reviewData.fromToken)}
									</span>
								</div>
							</div>
						</div>

						{/* You Receive */}
						<div className="send-review-grouped-row">
							<div className="send-review-grouped-label">
								<BadgeCheck size={14} />
								<span>You Receive</span>
							</div>
							<div className="send-review-grouped-content">
								<div className="send-review-grouped-value send-review-amount send-review-value--success">
									{reviewData.receiveDisplay ?? estimatedReceive ?? 'Calculating…'}
									<span className="send-review-token-pill">
										{reviewData.toToken.ticker || ''}
										{renderTokenIcon(reviewData.toToken)}
									</span>
								</div>
							</div>
						</div>
					</div>
				</div>
			);
		}

		if (stepToRender === 'password') {
			return (
				<form className="send-password" onSubmit={handlePasswordSubmit} id="swap-password-form">
					<div className="send-password-content">
						<PopupPageHeader
							title="Confirm password"
							subtitle={
								<>
									This extra step is required because "Password per transaction" is enabled in your wallet settings.
									To change this, click{' '}
									<Button
										type="button"
										className="send-settings-link"
										onClick={onNavigateToSettings}
										variant="surface"
									>
										<Settings size={14} />
										Settings
									</Button>
								</>
							}
						/>
						<div className="send-password-input-wrapper">
							<h3 className="send-section-title">Password</h3>
							<Input
								type="password"
								className="send-input"
								placeholder="Enter your password"
								value={password}
								onChange={(e) => setPassword(e.target.value)}
								autoComplete="current-password"
							/>
							{swapError && (
								<span className="send-field-error" role="alert">
									{swapError}
								</span>
							)}
						</div>
					</div>
				</form>
			);
		}

		if (stepToRender === 'processing') {
			return (
				<div className="send-processing" role="status" aria-live="polite">
					<div className="send-processing-content">
						<div className="send-processing-visual">
							{processingVideoError ? (
								<div className="send-processing-fallback" role="img" aria-label="Keeta avatar">
									KEETA
								</div>
							) : (
								<video
									className="send-processing-video"
									autoPlay
									loop
									muted
									onError={() => setProcessingVideoError(true)}
									onLoadedData={() => setProcessingVideoError(false)}
								>
									<source src={PROCESSING_AVATAR_URL} type="video/mp4" />
									Your browser does not support the video tag.
								</video>
							)}
						</div>
						<h2 className="send-processing-title">Processing Swap</h2>
						<p className="send-processing-description">
							Please wait while your swap is being processed...
						</p>
					</div>
				</div>
			);
		}

		if (stepToRender === 'result') {
			return (
				<div className="send-result" role="status" aria-live="polite">
					<div className="send-result-content">
						<div className="send-result-icon">
							<CheckCircle2 size={48} />
						</div>
						<h2 className="send-result-title">Swap Complete</h2>
						<p className="send-result-description">{swapResultMessage || 'Your swap has been submitted.'}</p>
						<p className="send-result-hint">Closing shortly or tap anywhere to dismiss.</p>
					</div>
				</div>
			);
		}

		return null;
	};

	return (
		<div className="send-flow token-form-page" ref={containerRef}>


			<div className={stageClasses.join(' ')} data-direction={stepDirection}>
				<div className="send-flow-panel send-flow-panel--current sliding-panel sliding-panel--current">
					{renderStep(step)}
				</div>
				{isStepAnimating && previousStep ? (
					<div className="send-flow-panel send-flow-panel--previous sliding-panel sliding-panel--previous">
						{renderStep(previousStep)}
					</div>
				) : null}
			</div>

			{/* Token Menu Modal */}
			{isTokenMenuOpen && (
				<div className="send-token-menu-backdrop" onClick={closeTokenMenu}>
					<div
						className="send-token-menu"
						role="dialog"
						aria-labelledby="token-menu-title"
						aria-modal="true"
						onClick={(e) => e.stopPropagation()}
						ref={tokenMenuRef}
					>
						<div className="send-token-menu-header">
							<h3 id="token-menu-title" className="send-token-menu-title">Select Token</h3>
							<Button
								type="button"
								className="send-token-menu-close"
								onClick={closeTokenMenu}
								aria-label="Close token menu"
								variant="ghost"
							>
								<ArrowLeft size={16} />
							</Button>
						</div>
						<div className="send-token-menu-content">
							<div className="send-token-menu-list">
								<ul role="listbox" aria-label="Available tokens">
									{(activeTokenSelector === 'to' ? filteredToTokens : filteredFromTokens).map((token) => (
										<li key={token.token} role="option" tabIndex={0} onClick={() => handleSelectToken(token)} className="token-card token-card--clickable">
											<div className="token-card-icon">{renderTokenIcon(token)}</div>
											<div className="token-card-meta">
												<span className="token-card-name">
													{token.name || 'Unknown token'}
													{resolverSupportedTokens.has(token.token) && (
														<BadgeCheck size={14} className={token.ticker === 'KTA' ? 'profile-verified-badge--kta' : 'profile-verified-badge'} aria-label="Supported by Default Resolver" />
													)}
												</span>
												<span className="token-card-symbol">{token.ticker || '—'}</span>
											</div>
											<div className="token-card-amount">
												<span className="token-card-amount-value">
													{formatTokenAmountWithCommas(token.amount ?? 0n, token.decimalPlaces)}
												</span>
												{token.ticker && <span className="token-card-amount-ticker">{token.ticker}</span>}
											</div>
										</li>
									))}
								</ul>
							</div>
						</div>
					</div>
				</div>
			)}

			{/* Resolver Menu Modal */}
			{isResolverMenuOpen && (
				<div className="send-contacts-menu-backdrop" onClick={toggleResolverMenu}>
					<div
						className="send-contacts-menu"
						role="dialog"
						aria-modal="true"
						onClick={(e) => e.stopPropagation()}
						ref={resolverMenuRef}
					>
						<div className="send-contacts-menu-header">
							<h3 className="send-contacts-menu-title">Select Resolver</h3>
							<Button type="button" className="send-contacts-menu-close" onClick={toggleResolverMenu} aria-label="Close resolver menu" variant="ghost">
								<ArrowLeft size={16} />
							</Button>
						</div>
						<div className="send-contacts-menu-content">
							<ul className="send-contacts-menu-list">
								{/* Add Resolver Row - Always first */}
								<li>
									<Button
										type="button"
										className="send-contacts-menu-item send-contacts-menu-item--add"
										onClick={handleNavigateToAddResolver}
										variant="surface"
									>
										<div className="send-contacts-menu-avatar" aria-hidden="true">
											<Plus size={16} />
										</div>
										<div className="send-contacts-menu-info">
											<span className="send-contacts-menu-name">Add a new resolver</span>
										</div>
									</Button>
								</li>
								{/* Keeta Network Default Resolver - Always second, can't delete */}
								<li>
									<Button
										type="button"
										className={`send-contacts-menu-item ${!resolverAddress ? 'send-contacts-menu-item--selected' : ''}`}
										onClick={handleSelectDefaultResolver}
										variant="surface"
									>
										<div className="send-contacts-menu-avatar" aria-hidden="true">
											<img src={keetaLogo} alt="" className="send-contacts-menu-avatar-image" />
										</div>
										<div className="send-contacts-menu-info">
											<span className="send-contacts-menu-name">Keeta Network Default Resolver</span>
										</div>
										{!resolverAddress && (
											<span className="resolver-active-pill">Active</span>
										)}
									</Button>
								</li>
								{/* Recommended Resolvers */}
								{RECOMMENDED_RESOLVERS.map((resolver) => (
									<li key={resolver.id}>
										<Button
											type="button"
											className={`send-contacts-menu-item ${resolverAddress === resolver.address ? 'send-contacts-menu-item--selected' : ''}`}
											onClick={() => {
												setResolverAddress(resolver.address);
												setResolverMenuOpen(false);
											}}
											variant="surface"
										>
											<div className="send-contacts-menu-avatar" aria-hidden="true">
												<img src={resolver.logo} alt="" className="send-contacts-menu-avatar-image" />
											</div>
											<div className="send-contacts-menu-info">
												<span className="send-contacts-menu-name">{resolver.name}</span>
												<span className="send-contacts-menu-subtitle">
													<Globe size={12} className="resolver-network-icon" />
													{formatResolverAddress(resolver.address)}
												</span>
											</div>
											{resolverAddress === resolver.address && (
												<span className="resolver-active-pill">Active</span>
											)}
										</Button>
									</li>
								))}
								{resolvers.map((resolver) => (
									<li key={resolver.id}>
										<Button
											type="button"
											className={`send-contacts-menu-item ${resolverAddress === resolver.address ? 'send-contacts-menu-item--selected' : ''}`}
											onClick={() => handleSelectResolver(resolver)}
											variant="surface"
										>
											<div className="send-contacts-menu-avatar" aria-hidden="true">
												<img src={keetaLogo} alt="" className="send-contacts-menu-avatar-image" />
											</div>
											<div className="send-contacts-menu-info">
												<span className="send-contacts-menu-name">{resolver.name}</span>
												<span className="send-contacts-menu-subtitle">
													<Globe size={12} className="resolver-network-icon" />
													{formatResolverAddress(resolver.address)}
												</span>
											</div>
											{resolverAddress === resolver.address && (
												<span className="resolver-active-pill">Active</span>
											)}
										</Button>
									</li>
								))}
							</ul>
						</div>
					</div>
				</div>
			)}
		</div>
	);
}



