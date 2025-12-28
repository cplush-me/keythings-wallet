import { describe, it, expect, beforeEach } from 'vitest';
import {
	createPaginationStore,
	setPaginationField,
	setPaginationFields,
	loadMore,
	loadMoreComplete,
	resetPagination,
	setSearchQuery,
	clearSearchQuery,
	openFilterMenu,
	closeFilterMenu,
	toggleFilterMenu,
	initialLoadComplete,
	startSyncing,
	stopSyncing,
	updateLastSeenTimestamp,
	addHoveredId,
	removeHoveredId,
	clearHoveredIds,
	resetPaginationStore,
	type PaginationStore
} from '~/lib/pagination-store';

describe('pagination-store', () => {
	let store: PaginationStore;

	beforeEach(() => {
		store = createPaginationStore();
	});

	describe('createPaginationStore', () => {
		it('creates a store with default initial state', () => {
			const state = store.getState();

			expect(state.visibleLimit).toBe(25);
			expect(state.initialLimit).toBe(25);
			expect(state.limitStep).toBe(25);
			expect(state.isLoadingMore).toBe(false);
			expect(state.isInitialLoad).toBe(true);
			expect(state.hasMore).toBe(true);
			expect(state.searchQuery).toBe('');
			expect(state.isFilterMenuOpen).toBe(false);
			expect(state.isLoading).toBe(true);
			expect(state.isSyncing).toBe(false);
			expect(state.lastSeenTimestamp).toBeNull();
			expect(state.hoveredIds.size).toBe(0);
		});

		it('accepts custom configuration', () => {
			const customStore = createPaginationStore({
				initialLimit: 50,
				limitStep: 10
			});

			const state = customStore.getState();
			expect(state.visibleLimit).toBe(50);
			expect(state.initialLimit).toBe(50);
			expect(state.limitStep).toBe(10);
		});

		it('creates independent store instances', () => {
			const store1 = createPaginationStore();
			const store2 = createPaginationStore();

			setPaginationField(store1, 'visibleLimit', 100);
			setPaginationField(store2, 'visibleLimit', 200);

			expect(store1.getState().visibleLimit).toBe(100);
			expect(store2.getState().visibleLimit).toBe(200);
		});
	});

	describe('setPaginationField', () => {
		it('sets a single field', () => {
			setPaginationField(store, 'visibleLimit', 50);
			expect(store.getState().visibleLimit).toBe(50);
		});

		it('sets boolean fields', () => {
			setPaginationField(store, 'isLoading', false);
			expect(store.getState().isLoading).toBe(false);
		});
	});

	describe('setPaginationFields', () => {
		it('sets multiple fields at once', () => {
			setPaginationFields(store, {
				visibleLimit: 100,
				isLoading: false,
				hasMore: false
			});

			const state = store.getState();
			expect(state.visibleLimit).toBe(100);
			expect(state.isLoading).toBe(false);
			expect(state.hasMore).toBe(false);
		});
	});

	describe('loadMore / loadMoreComplete', () => {
		it('loadMore increments visible limit and sets loading state', () => {
			loadMore(store);

			const state = store.getState();
			expect(state.visibleLimit).toBe(50); // 25 + 25
			expect(state.isLoadingMore).toBe(true);
		});

		it('loadMoreComplete sets hasMore and clears loading', () => {
			loadMore(store);
			loadMoreComplete(store, false);

			const state = store.getState();
			expect(state.isLoadingMore).toBe(false);
			expect(state.hasMore).toBe(false);
		});

		it('uses custom limit step', () => {
			const customStore = createPaginationStore({ limitStep: 10 });

			loadMore(customStore);
			loadMore(customStore);

			expect(customStore.getState().visibleLimit).toBe(45); // 25 + 10 + 10
		});
	});

	describe('resetPagination', () => {
		it('resets pagination to initial values', () => {
			loadMore(store);
			loadMore(store);
			setPaginationField(store, 'hasMore', false);

			resetPagination(store);

			const state = store.getState();
			expect(state.visibleLimit).toBe(25);
			expect(state.isLoadingMore).toBe(false);
			expect(state.isInitialLoad).toBe(true);
			expect(state.hasMore).toBe(true);
		});
	});

	describe('search actions', () => {
		it('setSearchQuery sets the query', () => {
			setSearchQuery(store, 'test query');
			expect(store.getState().searchQuery).toBe('test query');
		});

		it('clearSearchQuery clears the query', () => {
			setSearchQuery(store, 'test');
			clearSearchQuery(store);
			expect(store.getState().searchQuery).toBe('');
		});
	});

	describe('filter menu actions', () => {
		it('openFilterMenu opens the menu', () => {
			openFilterMenu(store);
			expect(store.getState().isFilterMenuOpen).toBe(true);
		});

		it('closeFilterMenu closes the menu', () => {
			openFilterMenu(store);
			closeFilterMenu(store);
			expect(store.getState().isFilterMenuOpen).toBe(false);
		});

		it('toggleFilterMenu toggles the menu', () => {
			toggleFilterMenu(store);
			expect(store.getState().isFilterMenuOpen).toBe(true);

			toggleFilterMenu(store);
			expect(store.getState().isFilterMenuOpen).toBe(false);
		});
	});

	describe('loading state actions', () => {
		it('initialLoadComplete sets loading states', () => {
			initialLoadComplete(store);

			const state = store.getState();
			expect(state.isInitialLoad).toBe(false);
			expect(state.isLoading).toBe(false);
		});

		it('startSyncing / stopSyncing controls syncing state', () => {
			startSyncing(store);
			expect(store.getState().isSyncing).toBe(true);

			stopSyncing(store);
			expect(store.getState().isSyncing).toBe(false);
		});
	});

	describe('timestamp actions', () => {
		it('updateLastSeenTimestamp sets the timestamp', () => {
			const now = Date.now();
			updateLastSeenTimestamp(store, now);
			expect(store.getState().lastSeenTimestamp).toBe(now);
		});
	});

	describe('hovered IDs actions', () => {
		it('addHoveredId adds an ID', () => {
			addHoveredId(store, 'item-1');
			addHoveredId(store, 'item-2');

			const ids = store.getState().hoveredIds;
			expect(ids.has('item-1')).toBe(true);
			expect(ids.has('item-2')).toBe(true);
		});

		it('removeHoveredId removes an ID', () => {
			addHoveredId(store, 'item-1');
			addHoveredId(store, 'item-2');
			removeHoveredId(store, 'item-1');

			const ids = store.getState().hoveredIds;
			expect(ids.has('item-1')).toBe(false);
			expect(ids.has('item-2')).toBe(true);
		});

		it('clearHoveredIds clears all IDs', () => {
			addHoveredId(store, 'item-1');
			addHoveredId(store, 'item-2');
			clearHoveredIds(store);

			expect(store.getState().hoveredIds.size).toBe(0);
		});
	});

	describe('resetPaginationStore', () => {
		it('fully resets the store while preserving config', () => {
			const customStore = createPaginationStore({
				initialLimit: 50,
				limitStep: 10
			});

			loadMore(customStore);
			setSearchQuery(customStore, 'test');
			addHoveredId(customStore, 'item-1');

			resetPaginationStore(customStore);

			const state = customStore.getState();
			expect(state.visibleLimit).toBe(50); // Preserved config
			expect(state.limitStep).toBe(10); // Preserved config
			expect(state.searchQuery).toBe('');
			expect(state.hoveredIds.size).toBe(0);
			expect(state.isInitialLoad).toBe(true);
		});
	});

	describe('subscriptions', () => {
		it('supports subscribeWithSelector for fine-grained updates', () => {
			let callCount = 0;

			const unsubscribe = store.subscribe(
				(state) => state.visibleLimit,
				() => {
					callCount++;
				}
			);

			// Change visibleLimit - should trigger
			loadMore(store);
			expect(callCount).toBe(1);

			// Change searchQuery - should NOT trigger
			setSearchQuery(store, 'test');
			expect(callCount).toBe(1);

			// Change visibleLimit again - should trigger
			loadMore(store);
			expect(callCount).toBe(2);

			unsubscribe();
		});
	});
});
