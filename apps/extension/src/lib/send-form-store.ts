/**
 * Send Form Store - Zustand store for SendFlow component state.
 *
 * This store consolidates the 26+ useState calls from SendFlow.tsx into a single
 * manageable store with fine-grained subscriptions via subscribeWithSelector.
 *
 * SECURITY NOTE: Password field is NOT included - it remains as local useState
 * in the component to avoid any persistence or logging risks.
 */
import { createStore } from 'zustand/vanilla';
import { subscribeWithSelector } from 'zustand/middleware';
import { useStore } from 'zustand';
import type { TokenRow } from '~/types/token';
import type { ContactRecord } from '~/features/contacts/model/contacts';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type SendStep = 'payout' | 'form' | 'review' | 'password' | 'processing' | 'result';

export type BankAccountTypeDetail = 'checking' | 'savings';

export type BankDestinationState = {
	beneficiaryName: string;
	bankName: string;
	accountNumber: string;
	routingNumber: string;
	accountTypeDetail: BankAccountTypeDetail;
	iban: string;
	bic: string;
};

export type PayoutMethodId = string;

export type SendFormInputs = {
	to: string;
	toName?: string;
	amount: string;
	tokenAddress: string | null;
	payoutMethodId: PayoutMethodId;
	bankDestination: BankDestinationState;
};

export type SendFormErrors = {
	to?: string;
	amount?: string;
	tokenAddress?: string;
	bankDestination?: {
		beneficiaryName?: string;
		bankName?: string;
		accountNumber?: string;
		routingNumber?: string;
		iban?: string;
		bic?: string;
	};
};

export type ReviewData = {
	to: string;
	toName?: string;
	amount: bigint;
	displayAmount: string;
	token: TokenRow;
	payoutMethodId?: PayoutMethodId;
};

export type TransferStatus = {
	transferId?: string;
	status?: string;
	evmTxHash?: string;
	updatedAt?: number;
};

export type KycStatus = 'unknown' | 'checking' | 'verified' | 'unverified';

export type BankQuote = {
	rate: string | null;
	estimatedReceive: string | null;
	fee: string | null;
	expiresAt: number | null;
};

export type SendFormState = {
	// ─── Form Inputs ───────────────────────────────────────────────────────────
	form: SendFormInputs;
	errors: SendFormErrors;

	// ─── UI State ──────────────────────────────────────────────────────────────
	isContactMenuOpen: boolean;
	isTokenMenuOpen: boolean;
	isAccountTypeOpen: boolean;
	showPassword: boolean;

	// ─── Loading States ────────────────────────────────────────────────────────
	isLoadingContacts: boolean;
	isSending: boolean;
	bankQuoteLoading: boolean;

	// ─── Data ──────────────────────────────────────────────────────────────────
	contacts: ContactRecord[];
	baseTokenRow: TokenRow | null;
	reviewData: ReviewData | null;
	transferStatus: TransferStatus | null;
	supportedAnchorTokens: Set<string>;

	// ─── Bank Payout State ─────────────────────────────────────────────────────
	kycStatus: KycStatus;
	bankQuote: BankQuote | null;
	bankQuoteError: string | null;
	bankFlagIcons: { usd?: string; eur?: string };

	// ─── Errors & Results ──────────────────────────────────────────────────────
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

const initialBankDestination: BankDestinationState = {
	beneficiaryName: '',
	bankName: '',
	accountNumber: '',
	routingNumber: '',
	accountTypeDetail: 'checking',
	iban: '',
	bic: ''
};

const initialFormInputs: SendFormInputs = {
	to: '',
	toName: undefined,
	amount: '',
	tokenAddress: null,
	payoutMethodId: 'keeta-internal',
	bankDestination: { ...initialBankDestination }
};

const initialState: SendFormState = {
	// Form inputs
	form: { ...initialFormInputs },
	errors: {},

	// UI state
	isContactMenuOpen: false,
	isTokenMenuOpen: false,
	isAccountTypeOpen: false,
	showPassword: false,

	// Loading states
	isLoadingContacts: false,
	isSending: false,
	bankQuoteLoading: false,

	// Data
	contacts: [],
	baseTokenRow: null,
	reviewData: null,
	transferStatus: null,
	supportedAnchorTokens: new Set(),

	// Bank payout state
	kycStatus: 'unknown',
	bankQuote: null,
	bankQuoteError: null,
	bankFlagIcons: {},

	// Errors & Results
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
 * Creates a new send form store instance.
 * Each SendFlow component should create its own instance to avoid state bleeding.
 */
export const createSendFormStore = () =>
	createStore<SendFormState>()(subscribeWithSelector(() => ({ ...initialState })));

export type SendFormStore = ReturnType<typeof createSendFormStore>;

// ─────────────────────────────────────────────────────────────────────────────
// Actions (Pure Functions)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Set a single field in the send form store.
 */
export const setSendField = <K extends keyof SendFormState>(
	store: SendFormStore,
	field: K,
	value: SendFormState[K]
): void => {
	const update: Partial<SendFormState> = {};
	update[field] = value;
	store.setState(update);
};

/**
 * Set multiple fields at once.
 */
export const setSendFields = (
	store: SendFormStore,
	fields: Partial<SendFormState>
): void => {
	store.setState(fields);
};

/**
 * Update form inputs.
 */
export const updateFormInputs = (
	store: SendFormStore,
	updates: Partial<SendFormInputs>
): void => {
	store.setState((state) => ({
		form: { ...state.form, ...updates }
	}));
};

/**
 * Update bank destination fields.
 */
export const updateBankDestination = (
	store: SendFormStore,
	updates: Partial<BankDestinationState>
): void => {
	store.setState((state) => ({
		form: {
			...state.form,
			bankDestination: { ...state.form.bankDestination, ...updates }
		}
	}));
};

/**
 * Set form errors.
 */
export const setFormErrors = (
	store: SendFormStore,
	errors: SendFormErrors
): void => {
	store.setState({ errors });
};

/**
 * Clear specific error field.
 */
export const clearFormError = (
	store: SendFormStore,
	field: keyof SendFormErrors
): void => {
	store.setState((state) => {
		const { [field]: _removed, ...rest } = state.errors;
		void _removed;
		return ({ errors: rest });
	});
};

/**
 * Reset the form to initial state.
 */
export const resetSendForm = (store: SendFormStore): void => {
	store.setState({
		...initialState,
		supportedAnchorTokens: new Set()
	});
};

/**
 * Open contact selector menu.
 */
export const openContactMenu = (store: SendFormStore): void => {
	store.setState({ isContactMenuOpen: true });
};

/**
 * Close contact selector menu.
 */
export const closeContactMenu = (store: SendFormStore): void => {
	store.setState({ isContactMenuOpen: false });
};

/**
 * Open token selector menu.
 */
export const openTokenMenu = (store: SendFormStore): void => {
	store.setState({ isTokenMenuOpen: true });
};

/**
 * Close token selector menu.
 */
export const closeTokenMenu = (store: SendFormStore): void => {
	store.setState({ isTokenMenuOpen: false });
};

/**
 * Set result message.
 */
export const setResultMessage = (store: SendFormStore, message: string | null): void => {
	store.setState({ resultMessage: message });
};

/**
 * Clear result and error states.
 */
export const clearSendMessages = (store: SendFormStore): void => {
	store.setState({ resultMessage: null, bankQuoteError: null });
};

// ─────────────────────────────────────────────────────────────────────────────
// React Hook
// ─────────────────────────────────────────────────────────────────────────────

/**
 * React hook to access send form store state with fine-grained subscriptions.
 *
 * @example
 * // Create store in component
 * const storeRef = useRef(createSendFormStore());
 *
 * // Use with selector
 * const form = useSendFormStore(storeRef.current, (s) => s.form);
 * const { to, amount } = useSendFormStore(storeRef.current, (s) => ({
 *   to: s.form.to,
 *   amount: s.form.amount
 * }));
 */
export function useSendFormStore<T>(
	store: SendFormStore,
	selector: (state: SendFormState) => T
): T {
	return (useStore(store, selector));
}
