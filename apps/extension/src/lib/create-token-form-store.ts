/**
 * Create Token Form Store - Zustand store for CreateToken component state.
 *
 * This store consolidates the 19 useState calls from CreateToken.tsx into a single
 * manageable store with fine-grained subscriptions via subscribeWithSelector.
 *
 * SECURITY NOTE: Password field is NOT included - it remains as local useState
 * in the component to avoid any persistence or logging risks.
 */
import { createStore } from 'zustand/vanilla';
import { subscribeWithSelector } from 'zustand/middleware';
import { useStore } from 'zustand';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type CreateTokenStep = 'form' | 'review' | 'password' | 'processing' | 'result';

export type TokenAccessType = 'private' | 'public';

export type TokenIconPayload = {
	format: 'svg' | 'webp';
	data: string;
};

export type CreateTokenReviewData = {
	name: string;
	ticker: string;
	supply: bigint;
	supplyDisplay: string;
	decimals: number;
	access: TokenAccessType;
	icon?: TokenIconPayload | null;
};

export type CreateTokenPayload = {
	name: string;
	ticker: string;
	supply: bigint;
	decimals: number;
	access: TokenAccessType;
	icon?: TokenIconPayload | null;
};

export type CreateTokenFormErrors = {
	name?: string;
	ticker?: string;
	supply?: string;
	decimals?: string;
	image?: string;
};

export type CreateTokenFormState = {
	// ─── Form Inputs ───────────────────────────────────────────────────────────
	tokenName: string;
	tokenTicker: string;
	tokenSupply: string;
	tokenDecimals: string;
	tokenAccess: TokenAccessType;

	// ─── Image Upload ──────────────────────────────────────────────────────────
	uploadedImage: string | null;
	processedIconPayload: TokenIconPayload | null;
	tokenImageError: string | null;

	// ─── UI State ──────────────────────────────────────────────────────────────
	showPassword: boolean;

	// ─── Loading States ────────────────────────────────────────────────────────
	tokenLoading: boolean;

	// ─── Data ──────────────────────────────────────────────────────────────────
	reviewData: CreateTokenReviewData | null;
	pendingPayload: CreateTokenPayload | null;

	// ─── Errors & Results ──────────────────────────────────────────────────────
	errors: CreateTokenFormErrors;
	resultTokenAddress: string | null;
	resultMessage: string | null;
	processingVideoError: boolean;

	// ─── Settings ──────────────────────────────────────────────────────────────
	requirePasswordPerTransaction: boolean;

	// ─── Profile ───────────────────────────────────────────────────────────────
	walletName: string;
};

// ─────────────────────────────────────────────────────────────────────────────
// Initial State
// ─────────────────────────────────────────────────────────────────────────────

const initialState: CreateTokenFormState = {
	// Form inputs
	tokenName: '',
	tokenTicker: '',
	tokenSupply: '',
	tokenDecimals: '9',
	tokenAccess: 'public',

	// Image upload
	uploadedImage: null,
	processedIconPayload: null,
	tokenImageError: null,

	// UI state
	showPassword: false,

	// Loading states
	tokenLoading: false,

	// Data
	reviewData: null,
	pendingPayload: null,

	// Errors & Results
	errors: {},
	resultTokenAddress: null,
	resultMessage: null,
	processingVideoError: false,

	// Settings
	requirePasswordPerTransaction: false,

	// Profile
	walletName: 'Account 1'
};

// ─────────────────────────────────────────────────────────────────────────────
// Store Factory
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Creates a new create token form store instance.
 * Each CreateToken component should create its own instance to avoid state bleeding.
 */
export const createCreateTokenFormStore = () =>
	createStore<CreateTokenFormState>()(subscribeWithSelector(() => ({ ...initialState })));

export type CreateTokenFormStore = ReturnType<typeof createCreateTokenFormStore>;

// ─────────────────────────────────────────────────────────────────────────────
// Actions (Pure Functions)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Set a single field in the create token form store.
 */
export const setCreateTokenField = <K extends keyof CreateTokenFormState>(
	store: CreateTokenFormStore,
	field: K,
	value: CreateTokenFormState[K]
): void => {
	store.setState((state) => ({ ...state, [field]: value }));
};

/**
 * Set multiple fields at once.
 */
export const setCreateTokenFields = (
	store: CreateTokenFormStore,
	fields: Partial<CreateTokenFormState>
): void => {
	store.setState(fields);
};

/**
 * Set form errors.
 */
export const setCreateTokenErrors = (
	store: CreateTokenFormStore,
	errors: CreateTokenFormErrors
): void => {
	store.setState({ errors });
};

/**
 * Clear specific error field.
 */
export const clearCreateTokenError = (
	store: CreateTokenFormStore,
	field: keyof CreateTokenFormErrors
): void => {
	store.setState((state) => {
		const entries = Object.entries(state.errors).filter(([key]) => key !== field);
		const newErrors: CreateTokenFormErrors = Object.fromEntries(entries);
		return({ errors: newErrors });
	});
};

/**
 * Reset the form to initial state.
 */
export const resetCreateTokenForm = (store: CreateTokenFormStore): void => {
	store.setState({ ...initialState });
};

/**
 * Set image data.
 */
export const setTokenImage = (
	store: CreateTokenFormStore,
	uploadedImage: string | null,
	processedPayload: TokenIconPayload | null
): void => {
	store.setState({
		uploadedImage,
		processedIconPayload: processedPayload,
		tokenImageError: null
	});
};

/**
 * Clear image data.
 */
export const clearTokenImage = (store: CreateTokenFormStore): void => {
	store.setState({
		uploadedImage: null,
		processedIconPayload: null,
		tokenImageError: null
	});
};

/**
 * Set image error.
 */
export const setTokenImageError = (store: CreateTokenFormStore, error: string | null): void => {
	store.setState({ tokenImageError: error });
};

/**
 * Set result message.
 */
export const setCreateTokenResult = (
	store: CreateTokenFormStore,
	resultMessage: string | null,
	resultTokenAddress: string | null
): void => {
	store.setState({ resultMessage, resultTokenAddress });
};

/**
 * Clear result and error states.
 */
export const clearCreateTokenMessages = (store: CreateTokenFormStore): void => {
	store.setState({
		resultMessage: null,
		resultTokenAddress: null,
		errors: {}
	});
};

// ─────────────────────────────────────────────────────────────────────────────
// React Hook
// ─────────────────────────────────────────────────────────────────────────────

/**
 * React hook to access create token form store state with fine-grained subscriptions.
 *
 * @example
 * // Create store in component
 * const storeRef = useRef(createCreateTokenFormStore());
 *
 * // Use with selector
 * const tokenName = useCreateTokenFormStore(storeRef.current, (s) => s.tokenName);
 * const { name, ticker } = useCreateTokenFormStore(storeRef.current, (s) => ({
 *   name: s.tokenName,
 *   ticker: s.tokenTicker
 * }));
 */
export function useCreateTokenFormStore<T>(
	store: CreateTokenFormStore,
	selector: (state: CreateTokenFormState) => T
): T {
	return(useStore(store, selector));
}
