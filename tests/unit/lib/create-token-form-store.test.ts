import { describe, it, expect, beforeEach } from 'vitest';
import {
	createCreateTokenFormStore,
	setCreateTokenField,
	setCreateTokenFields,
	resetCreateTokenForm,
	setCreateTokenErrors,
	clearCreateTokenError,
	setTokenImage,
	clearTokenImage,
	setTokenImageError,
	setCreateTokenResult,
	clearCreateTokenMessages,
	type CreateTokenFormStore
} from '~/features/tokens/model/create-token-form-store';

describe('create-token-form-store', () => {
	let store: CreateTokenFormStore;

	beforeEach(() => {
		store = createCreateTokenFormStore();
	});

	describe('createCreateTokenFormStore', () => {
		it('creates a store with initial state', () => {
			const state = store.getState();

			expect(state.tokenName).toBe('');
			expect(state.tokenTicker).toBe('');
			expect(state.tokenSupply).toBe('');
			expect(state.tokenDecimals).toBe('9');
			expect(state.tokenAccess).toBe('public');
			expect(state.uploadedImage).toBeNull();
			expect(state.processedIconPayload).toBeNull();
			expect(state.tokenImageError).toBeNull();
			expect(state.showPassword).toBe(false);
			expect(state.tokenLoading).toBe(false);
			expect(state.reviewData).toBeNull();
			expect(state.pendingPayload).toBeNull();
			expect(state.errors).toEqual({});
			expect(state.resultTokenAddress).toBeNull();
			expect(state.resultMessage).toBeNull();
			expect(state.processingVideoError).toBe(false);
			expect(state.requirePasswordPerTransaction).toBe(false);
			expect(state.walletName).toBe('Account 1');
		});

		it('creates independent store instances', () => {
			const store1 = createCreateTokenFormStore();
			const store2 = createCreateTokenFormStore();

			setCreateTokenField(store1, 'tokenName', 'Token A');
			setCreateTokenField(store2, 'tokenName', 'Token B');

			expect(store1.getState().tokenName).toBe('Token A');
			expect(store2.getState().tokenName).toBe('Token B');
		});
	});

	describe('setCreateTokenField', () => {
		it('sets a single string field', () => {
			setCreateTokenField(store, 'tokenName', 'My Token');
			expect(store.getState().tokenName).toBe('My Token');
		});

		it('sets tokenAccess field', () => {
			setCreateTokenField(store, 'tokenAccess', 'private');
			expect(store.getState().tokenAccess).toBe('private');
		});

		it('sets boolean field', () => {
			setCreateTokenField(store, 'tokenLoading', true);
			expect(store.getState().tokenLoading).toBe(true);
		});
	});

	describe('setCreateTokenFields', () => {
		it('sets multiple fields at once', () => {
			setCreateTokenFields(store, {
				tokenName: 'Test Token',
				tokenTicker: 'TST',
				tokenSupply: '1000000',
				tokenDecimals: '6'
			});

			const state = store.getState();
			expect(state.tokenName).toBe('Test Token');
			expect(state.tokenTicker).toBe('TST');
			expect(state.tokenSupply).toBe('1000000');
			expect(state.tokenDecimals).toBe('6');
		});
	});

	describe('setCreateTokenErrors / clearCreateTokenError', () => {
		it('sets form errors', () => {
			setCreateTokenErrors(store, {
				name: 'Name is required',
				ticker: 'Ticker too long'
			});

			const state = store.getState();
			expect(state.errors.name).toBe('Name is required');
			expect(state.errors.ticker).toBe('Ticker too long');
		});

		it('clears specific error field', () => {
			setCreateTokenErrors(store, {
				name: 'Invalid',
				supply: 'Required'
			});

			clearCreateTokenError(store, 'name');

			const state = store.getState();
			expect(state.errors.name).toBeUndefined();
			expect(state.errors.supply).toBe('Required');
		});
	});

	describe('resetCreateTokenForm', () => {
		it('resets all fields to initial state', () => {
			setCreateTokenFields(store, {
				tokenName: 'Test',
				tokenTicker: 'TST',
				tokenLoading: true,
				tokenAccess: 'private'
			});

			resetCreateTokenForm(store);

			const state = store.getState();
			expect(state.tokenName).toBe('');
			expect(state.tokenTicker).toBe('');
			expect(state.tokenLoading).toBe(false);
			expect(state.tokenAccess).toBe('public');
			expect(state.tokenDecimals).toBe('9');
		});
	});

	describe('image actions', () => {
		it('setTokenImage sets image data and clears error', () => {
			setTokenImageError(store, 'Previous error');

			setTokenImage(store, 'data:image/png;base64,abc', {
				format: 'webp',
				data: 'encodedData'
			});

			const state = store.getState();
			expect(state.uploadedImage).toBe('data:image/png;base64,abc');
			expect(state.processedIconPayload?.format).toBe('webp');
			expect(state.processedIconPayload?.data).toBe('encodedData');
			expect(state.tokenImageError).toBeNull();
		});

		it('clearTokenImage clears all image data', () => {
			setTokenImage(store, 'data:image/png;base64,abc', {
				format: 'svg',
				data: 'svgData'
			});

			clearTokenImage(store);

			const state = store.getState();
			expect(state.uploadedImage).toBeNull();
			expect(state.processedIconPayload).toBeNull();
			expect(state.tokenImageError).toBeNull();
		});

		it('setTokenImageError sets error', () => {
			setTokenImageError(store, 'Image too large');
			expect(store.getState().tokenImageError).toBe('Image too large');
		});
	});

	describe('result actions', () => {
		it('setCreateTokenResult sets result message and address', () => {
			setCreateTokenResult(store, 'Token created successfully', 'keeta_abc123');

			const state = store.getState();
			expect(state.resultMessage).toBe('Token created successfully');
			expect(state.resultTokenAddress).toBe('keeta_abc123');
		});

		it('clearCreateTokenMessages clears results and errors', () => {
			setCreateTokenResult(store, 'Success', 'keeta_xyz');
			setCreateTokenErrors(store, { name: 'Error' });

			clearCreateTokenMessages(store);

			const state = store.getState();
			expect(state.resultMessage).toBeNull();
			expect(state.resultTokenAddress).toBeNull();
			expect(state.errors).toEqual({});
		});
	});

	describe('subscriptions', () => {
		it('supports subscribeWithSelector for fine-grained updates', () => {
			let callCount = 0;

			const unsubscribe = store.subscribe(
				(state) => state.tokenName,
				() => {
					callCount++;
				}
			);

			// Change tokenName - should trigger
			setCreateTokenField(store, 'tokenName', 'Token A');
			expect(callCount).toBe(1);

			// Change tokenTicker - should NOT trigger
			setCreateTokenField(store, 'tokenTicker', 'TKA');
			expect(callCount).toBe(1);

			// Change tokenName again - should trigger
			setCreateTokenField(store, 'tokenName', 'Token B');
			expect(callCount).toBe(2);

			unsubscribe();
		});
	});

	describe('complex state scenarios', () => {
		it('handles reviewData correctly', () => {
			const reviewData = {
				name: 'My Token',
				ticker: 'MTK',
				supply: 1000000n,
				supplyDisplay: '1,000,000',
				decimals: 6,
				access: 'public' as const,
				icon: { format: 'webp' as const, data: 'base64data' }
			};

			setCreateTokenField(store, 'reviewData', reviewData);

			const state = store.getState();
			expect(state.reviewData).toEqual(reviewData);
			expect(state.reviewData?.supply).toBe(1000000n);
		});

		it('handles pendingPayload correctly', () => {
			const payload = {
				name: 'Token',
				ticker: 'TKN',
				supply: 500n,
				decimals: 9,
				access: 'private' as const
			};

			setCreateTokenField(store, 'pendingPayload', payload);

			expect(store.getState().pendingPayload).toEqual(payload);
		});
	});
});
