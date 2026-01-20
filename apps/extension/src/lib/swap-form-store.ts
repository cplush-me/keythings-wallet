/**
 * Swap Form Store - Zustand store for Swap component state.
 *
 * This store consolidates the 27+ useState calls from Swap.tsx into a single
 * manageable store with fine-grained subscriptions via subscribeWithSelector.
 *
 * SECURITY NOTE: Password field is NOT included - it remains as local useState
 * in the component to avoid any persistence or logging risks.
 */
import { createStore } from 'zustand/vanilla';
import { subscribeWithSelector } from 'zustand/middleware';
import { useStore } from 'zustand';
import type { TokenRow } from '~/types/token';
import type { ResolverRecord } from '~/lib/resolvers';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type SwapStep = 'form' | 'review' | 'password' | 'processing' | 'result';

export type SwapReviewData = {
	fromToken: TokenRow;
	toToken: TokenRow;
	sendAmount: bigint;
	sendDisplay: string;
	receiveDisplay: string | null;
};

export type SwapFormState = {
	// ─── Form Inputs ───────────────────────────────────────────────────────────
	fromToken: string;
	toToken: string;
	amount: string;
	resolverAddress: string;

	// ─── UI State ──────────────────────────────────────────────────────────────
	isResolverMenuOpen: boolean;
	isTokenMenuOpen: boolean;
	activeTokenSelector: 'from' | 'to' | null;

	// ─── Loading States ────────────────────────────────────────────────────────
	isReceivePreviewLoading: boolean;
	isTokensLoading: boolean;
	isMetadataLoading: boolean;
	isSending: boolean;

	// ─── Data ──────────────────────────────────────────────────────────────────
	resolvers: ResolverRecord[];
	tradeableToTokens: string[];
	allTradeableToTokens: string[];
	validSourceAddresses: Set<string>;
	externalFxTokens: TokenRow[];
	receiveAmountPreview: string;
	previewRateText: string | null;
	previewCostText: string | null;
	reviewData: SwapReviewData | null;
	estimatedReceive: string | null;

	// ─── Errors & Results ──────────────────────────────────────────────────────
	error: string | null;
	resultMessage: string | null;
	processingVideoError: boolean;

	// ─── Settings ──────────────────────────────────────────────────────────────
	requirePasswordPerTransaction: boolean;
};

// ─────────────────────────────────────────────────────────────────────────────
// Initial State
// ─────────────────────────────────────────────────────────────────────────────

// Stable empty Set to avoid creating new instances on every reset
const stableEmptySet = new Set<string>();

const initialState: SwapFormState = {
	// Form inputs
	fromToken: '',
	toToken: '',
	amount: '',
	resolverAddress: '',

	// UI state
	isResolverMenuOpen: false,
	isTokenMenuOpen: false,
	activeTokenSelector: null,

	// Loading states
	isReceivePreviewLoading: false,
	isTokensLoading: false,
	isMetadataLoading: false,
	isSending: false,

	// Data
	resolvers: [],
	tradeableToTokens: [],
	allTradeableToTokens: [],
	validSourceAddresses: stableEmptySet,
	externalFxTokens: [],
	receiveAmountPreview: '0',
	previewRateText: null,
	previewCostText: null,
	reviewData: null,
	estimatedReceive: null,

	// Errors & Results
	error: null,
	resultMessage: null,
	processingVideoError: false,

	// Settings
	requirePasswordPerTransaction: false
};

// ─────────────────────────────────────────────────────────────────────────────
// Store Factory
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Creates a new swap form store instance.
 * Each Swap component should create its own instance to avoid state bleeding.
 */
export const createSwapFormStore = () =>
	createStore<SwapFormState>()(subscribeWithSelector(() => ({ ...initialState })));

export type SwapFormStore = ReturnType<typeof createSwapFormStore>;

// ─────────────────────────────────────────────────────────────────────────────
// Actions (Pure Functions)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Set a single field in the swap form store.
 */
export const setSwapField = <K extends keyof SwapFormState>(
	store: SwapFormStore,
	field: K,
	value: SwapFormState[K]
): void => {
	const update: Partial<SwapFormState> = {};
	update[field] = value;
	store.setState(update);
};

/**
 * Set multiple fields at once.
 */
export const setSwapFields = (
	store: SwapFormStore,
	fields: Partial<SwapFormState>
): void => {
	store.setState(fields);
};

/**
 * Reset the form to initial state.
 */
export const resetSwapForm = (store: SwapFormStore): void => {
	store.setState({ ...initialState });
};

/**
 * Swap from and to tokens.
 */
export const swapTokenDirection = (store: SwapFormStore): void => {
	const { fromToken, toToken } = store.getState();
	store.setState({ fromToken: toToken, toToken: fromToken });
};

/**
 * Open token selector menu.
 */
export const openTokenSelector = (
	store: SwapFormStore,
	selector: 'from' | 'to'
): void => {
	store.setState({ isTokenMenuOpen: true, activeTokenSelector: selector });
};

/**
 * Close token selector menu.
 */
export const closeTokenSelector = (store: SwapFormStore): void => {
	store.setState({ isTokenMenuOpen: false, activeTokenSelector: null });
};

/**
 * Open resolver menu.
 */
export const openResolverMenu = (store: SwapFormStore): void => {
	store.setState({ isResolverMenuOpen: true });
};

/**
 * Close resolver menu.
 */
export const closeResolverMenu = (store: SwapFormStore): void => {
	store.setState({ isResolverMenuOpen: false });
};

/**
 * Set error message.
 */
export const setSwapError = (store: SwapFormStore, error: string | null): void => {
	store.setState({ error });
};

/**
 * Clear error and result messages.
 */
export const clearSwapMessages = (store: SwapFormStore): void => {
	store.setState({ error: null, resultMessage: null });
};

// ─────────────────────────────────────────────────────────────────────────────
// React Hook
// ─────────────────────────────────────────────────────────────────────────────

/**
 * React hook to access swap form store state with fine-grained subscriptions.
 *
 * @example
 * // Create store in component
 * const storeRef = useRef(createSwapFormStore());
 *
 * // Use with selector
 * const fromToken = useSwapFormStore(storeRef.current, (s) => s.fromToken);
 * const { amount, error } = useSwapFormStore(storeRef.current, (s) => ({
 *   amount: s.amount,
 *   error: s.error
 * }));
 */
export function useSwapFormStore<T>(
	store: SwapFormStore,
	selector: (state: SwapFormState) => T
): T {
	return (useStore(store, selector));
}
