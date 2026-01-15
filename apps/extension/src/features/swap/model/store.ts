import { createStore } from 'zustand/vanilla';
import { subscribeWithSelector } from 'zustand/middleware';
import { useStore } from 'zustand';
import type { SwapFormState } from './swap-form-state';
import { initialState } from './swap-form-state';

export { type SwapFormState, type SwapStep, type SwapReviewData } from './swap-form-state';

export const createSwapFormStore = () =>
	createStore<SwapFormState>()(subscribeWithSelector(() => ({ ...initialState })));

export type SwapFormStore = ReturnType<typeof createSwapFormStore>;

export const setSwapField = <K extends keyof SwapFormState>(
	store: SwapFormStore,
	field: K,
	value: SwapFormState[K]
): void => {
	const update: Partial<SwapFormState> = {};
	update[field] = value;
	store.setState(update);
};

export const setSwapFields = (
	store: SwapFormStore,
	fields: Partial<SwapFormState>
): void => {
	store.setState(fields);
};

export const resetSwapForm = (store: SwapFormStore): void => {
	store.setState({ ...initialState, validSourceAddresses: new Set() });
};

export const swapTokenDirection = (store: SwapFormStore): void => {
	const { fromToken, toToken } = store.getState();
	store.setState({ fromToken: toToken, toToken: fromToken });
};

export const openTokenSelector = (
	store: SwapFormStore,
	selector: 'from' | 'to'
): void => {
	store.setState({ isTokenMenuOpen: true, activeTokenSelector: selector });
};

export const closeTokenSelector = (store: SwapFormStore): void => {
	store.setState({ isTokenMenuOpen: false, activeTokenSelector: null });
};

export const openResolverMenu = (store: SwapFormStore): void => {
	store.setState({ isResolverMenuOpen: true });
};

export const closeResolverMenu = (store: SwapFormStore): void => {
	store.setState({ isResolverMenuOpen: false });
};

export const setSwapError = (store: SwapFormStore, error: string | null): void => {
	store.setState({ error });
};

export const clearSwapMessages = (store: SwapFormStore): void => {
	store.setState({ error: null, resultMessage: null });
};

export function useSwapFormStore<T>(
	store: SwapFormStore,
	selector: (state: SwapFormState) => T
): T {
	return (useStore(store, selector));
}
