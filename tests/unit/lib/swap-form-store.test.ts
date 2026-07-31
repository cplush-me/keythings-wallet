import { describe, it, expect, beforeEach } from 'vitest';
import {
	createSwapFormStore,
	setSwapField,
	setSwapFields,
	resetSwapForm,
	swapTokenDirection,
	openTokenSelector,
	closeTokenSelector,
	openResolverMenu,
	closeResolverMenu,
	setSwapError,
	clearSwapMessages,
	type SwapFormStore
} from '~/features/swap/model';

describe('swap-form-store', () => {
	let store: SwapFormStore;

	beforeEach(() => {
		store = createSwapFormStore();
	});

	describe('createSwapFormStore', () => {
		it('creates a store with initial state', () => {
			const state = store.getState();

			expect(state.fromToken).toBe('');
			expect(state.toToken).toBe('');
			expect(state.amount).toBe('');
			expect(state.resolverAddress).toBe('');
			expect(state.isResolverMenuOpen).toBe(false);
			expect(state.isTokenMenuOpen).toBe(false);
			expect(state.activeTokenSelector).toBeNull();
			expect(state.isReceivePreviewLoading).toBe(false);
			expect(state.isTokensLoading).toBe(false);
			expect(state.isMetadataLoading).toBe(false);
			expect(state.isSending).toBe(false);
			expect(state.resolvers).toEqual([]);
			expect(state.tradeableToTokens).toEqual([]);
			expect(state.allTradeableToTokens).toEqual([]);
			expect(state.validSourceAddresses.size).toBe(0);
			expect(state.externalFxTokens).toEqual([]);
			expect(state.receiveAmountPreview).toBe('0');
			expect(state.previewRateText).toBeNull();
			expect(state.previewCostText).toBeNull();
			expect(state.reviewData).toBeNull();
			expect(state.estimatedReceive).toBeNull();
			expect(state.error).toBeNull();
			expect(state.resultMessage).toBeNull();
			expect(state.processingVideoError).toBe(false);
			expect(state.requirePasswordPerTransaction).toBe(false);
		});

		it('creates independent store instances', () => {
			const store1 = createSwapFormStore();
			const store2 = createSwapFormStore();

			setSwapField(store1, 'fromToken', 'token-a');
			setSwapField(store2, 'fromToken', 'token-b');

			expect(store1.getState().fromToken).toBe('token-a');
			expect(store2.getState().fromToken).toBe('token-b');
		});
	});

	describe('setSwapField', () => {
		it('sets a single string field', () => {
			setSwapField(store, 'fromToken', 'keeta_abc123');
			expect(store.getState().fromToken).toBe('keeta_abc123');
		});

		it('sets a single boolean field', () => {
			setSwapField(store, 'isSending', true);
			expect(store.getState().isSending).toBe(true);
		});

		it('sets a single array field', () => {
			const tokens = ['token1', 'token2'];
			setSwapField(store, 'tradeableToTokens', tokens);
			expect(store.getState().tradeableToTokens).toEqual(tokens);
		});

		it('sets validSourceAddresses Set', () => {
			const addresses = new Set(['addr1', 'addr2']);
			setSwapField(store, 'validSourceAddresses', addresses);
			expect(store.getState().validSourceAddresses.has('addr1')).toBe(true);
			expect(store.getState().validSourceAddresses.has('addr2')).toBe(true);
		});
	});

	describe('setSwapFields', () => {
		it('sets multiple fields at once', () => {
			setSwapFields(store, {
				fromToken: 'token-a',
				toToken: 'token-b',
				amount: '100'
			});

			const state = store.getState();
			expect(state.fromToken).toBe('token-a');
			expect(state.toToken).toBe('token-b');
			expect(state.amount).toBe('100');
		});

		it('does not affect unspecified fields', () => {
			setSwapField(store, 'resolverAddress', 'keeta_resolver');
			setSwapFields(store, { fromToken: 'token-a' });

			expect(store.getState().resolverAddress).toBe('keeta_resolver');
		});
	});

	describe('resetSwapForm', () => {
		it('resets all fields to initial state', () => {
			// Set various fields
			setSwapFields(store, {
				fromToken: 'token-a',
				toToken: 'token-b',
				amount: '500',
				isResolverMenuOpen: true,
				isSending: true,
				error: 'Some error'
			});

			resetSwapForm(store);

			const state = store.getState();
			expect(state.fromToken).toBe('');
			expect(state.toToken).toBe('');
			expect(state.amount).toBe('');
			expect(state.isResolverMenuOpen).toBe(false);
			expect(state.isSending).toBe(false);
			expect(state.error).toBeNull();
		});

		it('creates a new Set instance for validSourceAddresses', () => {
			const addresses = new Set(['addr1']);
			setSwapField(store, 'validSourceAddresses', addresses);

			resetSwapForm(store);

			expect(store.getState().validSourceAddresses.size).toBe(0);
			expect(store.getState().validSourceAddresses).not.toBe(addresses);
		});
	});

	describe('swapTokenDirection', () => {
		it('swaps from and to tokens', () => {
			setSwapFields(store, {
				fromToken: 'token-a',
				toToken: 'token-b'
			});

			swapTokenDirection(store);

			expect(store.getState().fromToken).toBe('token-b');
			expect(store.getState().toToken).toBe('token-a');
		});

		it('handles empty tokens', () => {
			swapTokenDirection(store);

			expect(store.getState().fromToken).toBe('');
			expect(store.getState().toToken).toBe('');
		});

		it('handles one empty token', () => {
			setSwapField(store, 'fromToken', 'token-a');

			swapTokenDirection(store);

			expect(store.getState().fromToken).toBe('');
			expect(store.getState().toToken).toBe('token-a');
		});
	});

	describe('token selector actions', () => {
		it('openTokenSelector opens menu with correct selector', () => {
			openTokenSelector(store, 'from');

			expect(store.getState().isTokenMenuOpen).toBe(true);
			expect(store.getState().activeTokenSelector).toBe('from');
		});

		it('openTokenSelector works for "to" selector', () => {
			openTokenSelector(store, 'to');

			expect(store.getState().isTokenMenuOpen).toBe(true);
			expect(store.getState().activeTokenSelector).toBe('to');
		});

		it('closeTokenSelector closes menu and clears selector', () => {
			openTokenSelector(store, 'from');
			closeTokenSelector(store);

			expect(store.getState().isTokenMenuOpen).toBe(false);
			expect(store.getState().activeTokenSelector).toBeNull();
		});
	});

	describe('resolver menu actions', () => {
		it('openResolverMenu opens the menu', () => {
			openResolverMenu(store);
			expect(store.getState().isResolverMenuOpen).toBe(true);
		});

		it('closeResolverMenu closes the menu', () => {
			openResolverMenu(store);
			closeResolverMenu(store);
			expect(store.getState().isResolverMenuOpen).toBe(false);
		});
	});

	describe('error/message actions', () => {
		it('setSwapError sets the error', () => {
			setSwapError(store, 'Insufficient balance');
			expect(store.getState().error).toBe('Insufficient balance');
		});

		it('setSwapError can clear the error', () => {
			setSwapError(store, 'Some error');
			setSwapError(store, null);
			expect(store.getState().error).toBeNull();
		});

		it('clearSwapMessages clears both error and resultMessage', () => {
			setSwapFields(store, {
				error: 'An error',
				resultMessage: 'A result'
			});

			clearSwapMessages(store);

			expect(store.getState().error).toBeNull();
			expect(store.getState().resultMessage).toBeNull();
		});
	});

	describe('subscriptions', () => {
		it('supports subscribeWithSelector for fine-grained updates', () => {
			let callCount = 0;

			// Subscribe to only fromToken changes
			const unsubscribe = store.subscribe(
				(state) => state.fromToken,
				() => {
					callCount++;
				}
			);

			// Change fromToken - should trigger
			setSwapField(store, 'fromToken', 'token-a');
			expect(callCount).toBe(1);

			// Change toToken - should NOT trigger
			setSwapField(store, 'toToken', 'token-b');
			expect(callCount).toBe(1);

			// Change fromToken again - should trigger
			setSwapField(store, 'fromToken', 'token-c');
			expect(callCount).toBe(2);

			unsubscribe();
		});
	});

	describe('complex state scenarios', () => {
		it('handles reviewData correctly', () => {
			const reviewData = {
				fromToken: {
					token: 'keeta_from',
					name: 'From Token',
					ticker: 'FROM',
					amount: 1000n,
					decimalPlaces: 6,
					fieldType: 'decimalPlaces' as const
				},
				toToken: {
					token: 'keeta_to',
					name: 'To Token',
					ticker: 'TO',
					amount: 0n,
					decimalPlaces: 6,
					fieldType: 'decimalPlaces' as const
				},
				sendAmount: 500n,
				sendDisplay: '0.0005',
				receiveDisplay: '0.001'
			};

			setSwapField(store, 'reviewData', reviewData);

			const state = store.getState();
			expect(state.reviewData).toEqual(reviewData);
			expect(state.reviewData?.sendAmount).toBe(500n);
		});

		it('handles resolvers array correctly', () => {
			const resolvers = [
				{ id: 'res-1', name: 'Alpaca DEX', address: 'keeta_abc', createdAt: '2025-01-01T00:00:00Z' },
				{ id: 'res-2', name: 'Murphy DEX', address: 'keeta_xyz', createdAt: '2025-01-01T00:00:00Z' }
			];

			setSwapField(store, 'resolvers', resolvers);

			expect(store.getState().resolvers).toHaveLength(2);
			expect(store.getState().resolvers[0].name).toBe('Alpaca DEX');
		});

		it('handles externalFxTokens array correctly', () => {
			const tokens = [
				{
					token: 'keeta_ext1',
					name: 'External Token',
					ticker: 'EXT',
					amount: 0n,
					decimalPlaces: 8,
					fieldType: 'decimalPlaces' as const
				}
			];

			setSwapField(store, 'externalFxTokens', tokens);

			expect(store.getState().externalFxTokens).toHaveLength(1);
			expect(store.getState().externalFxTokens[0].ticker).toBe('EXT');
		});
	});
});
