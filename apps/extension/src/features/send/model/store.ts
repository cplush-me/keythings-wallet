import { createStore } from 'zustand/vanilla';
import { subscribeWithSelector } from 'zustand/middleware';
import { useStore } from 'zustand';
import type { SendFormState, SendFormInputs, BankDestinationState, SendFormErrors } from './send-form-state';

export { type SendFormState, type SendFormInputs, type BankDestinationState, type SendFormErrors } from './send-form-state';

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
	form: { ...initialFormInputs },
	errors: {},
	isContactMenuOpen: false,
	isTokenMenuOpen: false,
	isAccountTypeOpen: false,
	showPassword: false,
	isLoadingContacts: false,
	isSending: false,
	bankQuoteLoading: false,
	contacts: [],
	baseTokenRow: null,
	reviewData: null,
	transferStatus: null,
	supportedAnchorTokens: new Set(),
	kycStatus: 'unknown',
	bankQuote: null,
	bankQuoteError: null,
	bankFlagIcons: {},
	resultMessage: null,
	processingVideoError: false,
	requirePasswordPerTransaction: false,
	walletName: 'Account 1'
};

export { initialState };

export const createSendFormStore = () =>
	createStore<SendFormState>()(subscribeWithSelector(() => ({ ...initialState })));

export type SendFormStore = ReturnType<typeof createSendFormStore>;

export const setSendField = <K extends keyof SendFormState>(
	store: SendFormStore,
	field: K,
	value: SendFormState[K]
): void => {
	const update: Partial<SendFormState> = {};
	update[field] = value;
	store.setState(update);
};

export const setSendFields = (
	store: SendFormStore,
	fields: Partial<SendFormState>
): void => {
	store.setState(fields);
};

export const updateFormInputs = (
	store: SendFormStore,
	updates: Partial<SendFormInputs>
): void => {
	store.setState((state) => ({
		form: { ...state.form, ...updates }
	}));
};

export const updateBankDestination = (
	store: SendFormStore,
	updates: Partial<BankDestinationState>
): void => {
	store.setState((state) => ({
		form: { ...state.form, bankDestination: { ...state.form.bankDestination, ...updates }}
	}));
};

export const setFormErrors = (
	store: SendFormStore,
	errors: SendFormErrors
): void => {
	store.setState({ errors });
};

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

export const resetSendForm = (store: SendFormStore): void => {
	store.setState({
		...initialState,
		supportedAnchorTokens: new Set()
	});
};

export const openContactMenu = (store: SendFormStore): void => {
	store.setState({ isContactMenuOpen: true });
};

export const closeContactMenu = (store: SendFormStore): void => {
	store.setState({ isContactMenuOpen: false });
};

export const openTokenMenu = (store: SendFormStore): void => {
	store.setState({ isTokenMenuOpen: true });
};

export const closeTokenMenu = (store: SendFormStore): void => {
	store.setState({ isTokenMenuOpen: false });
};

export const setResultMessage = (store: SendFormStore, message: string | null): void => {
	store.setState({ resultMessage: message });
};

export const clearSendMessages = (store: SendFormStore): void => {
	store.setState({ resultMessage: null, bankQuoteError: null });
};

export function useSendFormStore<T>(
	store: SendFormStore,
	selector: (state: SendFormState) => T
): T {
	return (useStore(store, selector));
}
