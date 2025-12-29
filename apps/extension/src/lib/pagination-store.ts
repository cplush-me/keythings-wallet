/**
 * Pagination Store - Zustand store for paginated list views.
 *
 * This store provides shared pagination state for History.tsx and Messages.tsx,
 * supporting:
 * - Load more / infinite scroll pagination
 * - Search/filter state
 * - Loading states
 * - Last seen timestamps for "new" indicators
 */
import { createStore } from 'zustand/vanilla';
import { subscribeWithSelector } from 'zustand/middleware';
import { useStore } from 'zustand';

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type PaginationState = {
	// ─── Pagination ────────────────────────────────────────────────────────────
	visibleLimit: number;
	initialLimit: number;
	limitStep: number;
	isLoadingMore: boolean;
	isInitialLoad: boolean;
	hasMore: boolean;

	// ─── Search/Filter ─────────────────────────────────────────────────────────
	searchQuery: string;
	isFilterMenuOpen: boolean;

	// ─── Loading States ────────────────────────────────────────────────────────
	isLoading: boolean;
	isSyncing: boolean;

	// ─── Timestamps & Tracking ─────────────────────────────────────────────────
	lastSeenTimestamp: number | null;
	hoveredIds: Set<string>;
};

// ─────────────────────────────────────────────────────────────────────────────
// Initial State Factory
// ─────────────────────────────────────────────────────────────────────────────

export type PaginationConfig = {
	initialLimit?: number;
	limitStep?: number;
};

const createInitialState = (config: PaginationConfig = {}): PaginationState => ({
	// Pagination
	visibleLimit: config.initialLimit ?? 25,
	initialLimit: config.initialLimit ?? 25,
	limitStep: config.limitStep ?? 25,
	isLoadingMore: false,
	isInitialLoad: true,
	hasMore: true,

	// Search/Filter
	searchQuery: '',
	isFilterMenuOpen: false,

	// Loading states
	isLoading: true,
	isSyncing: false,

	// Timestamps & tracking
	lastSeenTimestamp: null,
	hoveredIds: new Set()
});

// ─────────────────────────────────────────────────────────────────────────────
// Store Factory
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Creates a new pagination store instance.
 * Each paginated list should create its own instance.
 *
 * @param config - Optional configuration for pagination limits
 */
export const createPaginationStore = (config: PaginationConfig = {}) =>
	createStore<PaginationState>()(
		subscribeWithSelector(() => createInitialState(config))
	);

export type PaginationStore = ReturnType<typeof createPaginationStore>;

// ─────────────────────────────────────────────────────────────────────────────
// Actions (Pure Functions)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Set a single field in the pagination store.
 */
export const setPaginationField = <K extends keyof PaginationState>(
	store: PaginationStore,
	field: K,
	value: PaginationState[K]
): void => {
	const update: Partial<PaginationState> = {};
	update[field] = value;
	store.setState(update);
};

/**
 * Set multiple fields at once.
 */
export const setPaginationFields = (
	store: PaginationStore,
	fields: Partial<PaginationState>
): void => {
	store.setState(fields);
};

/**
 * Load more items by incrementing the visible limit.
 */
export const loadMore = (store: PaginationStore): void => {
	store.setState((state) => ({
		visibleLimit: state.visibleLimit + state.limitStep,
		isLoadingMore: true
	}));
};

/**
 * Complete load more operation.
 */
export const loadMoreComplete = (store: PaginationStore, hasMore: boolean): void => {
	store.setState({
		isLoadingMore: false,
		hasMore
	});
};

/**
 * Reset pagination to initial state.
 */
export const resetPagination = (store: PaginationStore): void => {
	const state = store.getState();
	store.setState({
		visibleLimit: state.initialLimit,
		isLoadingMore: false,
		isInitialLoad: true,
		hasMore: true
	});
};

/**
 * Set search query.
 */
export const setSearchQuery = (store: PaginationStore, query: string): void => {
	store.setState({ searchQuery: query });
};

/**
 * Clear search query.
 */
export const clearSearchQuery = (store: PaginationStore): void => {
	store.setState({ searchQuery: '' });
};

/**
 * Open filter menu.
 */
export const openFilterMenu = (store: PaginationStore): void => {
	store.setState({ isFilterMenuOpen: true });
};

/**
 * Close filter menu.
 */
export const closeFilterMenu = (store: PaginationStore): void => {
	store.setState({ isFilterMenuOpen: false });
};

/**
 * Toggle filter menu.
 */
export const toggleFilterMenu = (store: PaginationStore): void => {
	store.setState((state) => ({ isFilterMenuOpen: !state.isFilterMenuOpen }));
};

/**
 * Set initial load complete.
 */
export const initialLoadComplete = (store: PaginationStore): void => {
	store.setState({
		isInitialLoad: false,
		isLoading: false
	});
};

/**
 * Start syncing.
 */
export const startSyncing = (store: PaginationStore): void => {
	store.setState({ isSyncing: true });
};

/**
 * Stop syncing.
 */
export const stopSyncing = (store: PaginationStore): void => {
	store.setState({ isSyncing: false });
};

/**
 * Update last seen timestamp.
 */
export const updateLastSeenTimestamp = (store: PaginationStore, timestamp: number): void => {
	store.setState({ lastSeenTimestamp: timestamp });
};

/**
 * Add hovered item ID.
 */
export const addHoveredId = (store: PaginationStore, id: string): void => {
	store.setState((state) => ({
		hoveredIds: new Set([...state.hoveredIds, id])
	}));
};

/**
 * Remove hovered item ID.
 */
export const removeHoveredId = (store: PaginationStore, id: string): void => {
	store.setState((state) => {
		const next = new Set(state.hoveredIds);
		next.delete(id);
		return ({ hoveredIds: next });
	});
};

/**
 * Clear all hovered IDs.
 */
export const clearHoveredIds = (store: PaginationStore): void => {
	store.setState({ hoveredIds: new Set() });
};

/**
 * Full reset to initial configuration.
 */
export const resetPaginationStore = (store: PaginationStore): void => {
	const state = store.getState();
	store.setState({
		...createInitialState({
			initialLimit: state.initialLimit,
			limitStep: state.limitStep
		}),
		hoveredIds: new Set()
	});
};

// ─────────────────────────────────────────────────────────────────────────────
// React Hook
// ─────────────────────────────────────────────────────────────────────────────

/**
 * React hook to access pagination store state with fine-grained subscriptions.
 *
 * @example
 * // Create store in component
 * const storeRef = useRef(createPaginationStore({ initialLimit: 25 }));
 *
 * // Use with selector
 * const visibleLimit = usePaginationStore(storeRef.current, (s) => s.visibleLimit);
 * const { isLoading, hasMore } = usePaginationStore(storeRef.current, (s) => ({
 *   isLoading: s.isLoading,
 *   hasMore: s.hasMore
 * }));
 */
export function usePaginationStore<T>(
	store: PaginationStore,
	selector: (state: PaginationState) => T
): T {
	return (useStore(store, selector));
}
