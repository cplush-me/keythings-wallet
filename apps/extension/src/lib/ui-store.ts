/**
 * UI Store - Centralized Zustand store for shared UI state.
 *
 * This store consolidates commonly duplicated UI state across components:
 * - Toast notifications
 * - Modal state
 * - Global loading indicators
 * - Theme preferences
 *
 * SECURITY NOTE: This store does NOT contain sensitive data.
 * Seeds, mnemonics, session tokens remain in sessionManager/secure-store.
 */
import { createStore } from 'zustand/vanilla';
import { subscribeWithSelector, persist, createJSONStorage } from 'zustand/middleware';
import { useStore } from 'zustand';

// Toast notification type
export type ToastType = 'success' | 'error' | 'info' | 'warning';

export type Toast = {
	id: string;
	message: string;
	type: ToastType;
	duration?: number;
};

// Theme preference
export type ThemePreference = 'light' | 'dark' | 'system';

export type UIStoreState = {
	// Toast/notification state - supports multiple toasts
	toasts: Toast[];

	// Active modal identifier
	activeModal: string | null;
	modalData: { [key: string]: unknown } | null;

	// Global loading indicator
	isGlobalLoading: boolean;

	// Theme preference
	theme: ThemePreference;
};

// Persisted subset (non-sensitive preferences only)
type PersistedUIState = Pick<UIStoreState, 'theme'>;

const initialState: UIStoreState = {
	toasts: [],
	activeModal: null,
	modalData: null,
	isGlobalLoading: false,
	theme: 'system'
};

// Create the store with subscribeWithSelector and persist middleware
export const uiStore = createStore<UIStoreState>()(
	subscribeWithSelector(
		persist(() => initialState, {
			name: 'keeta-ui-prefs',
			storage: createJSONStorage(() => localStorage),
			partialize: (state): PersistedUIState => ({ theme: state.theme })
		})
	)
);

// ─────────────────────────────────────────────────────────────────────────────
// Actions
// ─────────────────────────────────────────────────────────────────────────────

let toastIdCounter = 0;

/**
 * Dismiss a specific toast by ID.
 */
export const dismissToast = (id: string): void => {
	uiStore.setState((state) => ({
		toasts: state.toasts.filter((t) => t.id !== id)
	}));
};

/**
 * Show a toast notification.
 * @param message - The message to display
 * @param type - Toast type: 'success' | 'error' | 'info' | 'warning'
 * @param duration - Auto-dismiss duration in ms (default: 4000, 0 = no auto-dismiss)
 * @returns The toast ID for manual dismissal
 */
export const showToast = (
	message: string,
	type: ToastType = 'info',
	duration = 4000
): string => {
	const id = `toast-${++toastIdCounter}-${Date.now()}`;

	uiStore.setState((state) => ({
		toasts: [...state.toasts, { id, message, type, duration }]
	}));

	// Auto-dismiss if duration > 0
	if (duration > 0) {
		setTimeout(() => {
			dismissToast(id);
		}, duration);
	}

	return (id);
};

/**
 * Clear all toasts.
 */
export const clearAllToasts = (): void => {
	uiStore.setState({ toasts: [] });
};

/**
 * Open a modal by identifier.
 * @param modalId - Unique modal identifier
 * @param data - Optional data to pass to the modal
 */
export const openModal = (modalId: string, data?: { [key: string]: unknown }): void => {
	uiStore.setState({ activeModal: modalId, modalData: data ?? null });
};

/**
 * Close the currently active modal.
 */
export const closeModal = (): void => {
	uiStore.setState({ activeModal: null, modalData: null });
};

/**
 * Set global loading state.
 */
export const setGlobalLoading = (loading: boolean): void => {
	uiStore.setState({ isGlobalLoading: loading });
};

/**
 * Set theme preference.
 */
export const setTheme = (theme: ThemePreference): void => {
	uiStore.setState({ theme });
};

// ─────────────────────────────────────────────────────────────────────────────
// React Hook
// ─────────────────────────────────────────────────────────────────────────────

/**
 * React hook to access UI store state.
 * Uses selector for fine-grained subscriptions.
 *
 * @example
 * const toasts = useUIStore((s) => s.toasts);
 * const theme = useUIStore((s) => s.theme);
 */
export function useUIStore<T>(selector: (state: UIStoreState) => T): T {
	return (useStore(uiStore, selector));
}
