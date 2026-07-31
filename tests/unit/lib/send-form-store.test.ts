import { describe, it, expect, beforeEach } from 'vitest';
import {
	createSendFormStore,
	setSendField,
	setSendFields,
	resetSendForm,
	updateFormInputs,
	updateBankDestination,
	setFormErrors,
	clearFormError,
	openContactMenu,
	closeContactMenu,
	openTokenMenu,
	closeTokenMenu,
	setResultMessage,
	clearSendMessages,
	type SendFormStore
} from '~/features/send/model';

describe('send-form-store', () => {
	let store: SendFormStore;

	beforeEach(() => {
		store = createSendFormStore();
	});

	describe('createSendFormStore', () => {
		it('creates a store with initial state', () => {
			const state = store.getState();

			expect(state.form.to).toBe('');
			expect(state.form.toName).toBeUndefined();
			expect(state.form.amount).toBe('');
			expect(state.form.tokenAddress).toBeNull();
			expect(state.form.payoutMethodId).toBe('keeta-internal');
			expect(state.form.bankDestination.beneficiaryName).toBe('');
			expect(state.form.bankDestination.accountTypeDetail).toBe('checking');
			expect(state.errors).toEqual({});
			expect(state.isContactMenuOpen).toBe(false);
			expect(state.isTokenMenuOpen).toBe(false);
			expect(state.isLoadingContacts).toBe(false);
			expect(state.isSending).toBe(false);
			expect(state.contacts).toEqual([]);
			expect(state.baseTokenRow).toBeNull();
			expect(state.reviewData).toBeNull();
			expect(state.kycStatus).toBe('unknown');
			expect(state.resultMessage).toBeNull();
			expect(state.requirePasswordPerTransaction).toBe(false);
			expect(state.walletName).toBe('Account 1');
		});

		it('creates independent store instances', () => {
			const store1 = createSendFormStore();
			const store2 = createSendFormStore();

			updateFormInputs(store1, { to: 'addr1' });
			updateFormInputs(store2, { to: 'addr2' });

			expect(store1.getState().form.to).toBe('addr1');
			expect(store2.getState().form.to).toBe('addr2');
		});
	});

	describe('setSendField', () => {
		it('sets a single string field', () => {
			setSendField(store, 'walletName', 'My Wallet');
			expect(store.getState().walletName).toBe('My Wallet');
		});

		it('sets a single boolean field', () => {
			setSendField(store, 'isSending', true);
			expect(store.getState().isSending).toBe(true);
		});

		it('sets kycStatus field', () => {
			setSendField(store, 'kycStatus', 'verified');
			expect(store.getState().kycStatus).toBe('verified');
		});
	});

	describe('setSendFields', () => {
		it('sets multiple fields at once', () => {
			setSendFields(store, {
				isContactMenuOpen: true,
				isLoadingContacts: true,
				kycStatus: 'checking'
			});

			const state = store.getState();
			expect(state.isContactMenuOpen).toBe(true);
			expect(state.isLoadingContacts).toBe(true);
			expect(state.kycStatus).toBe('checking');
		});
	});

	describe('updateFormInputs', () => {
		it('updates form input fields', () => {
			updateFormInputs(store, {
				to: 'keeta_recipient',
				amount: '100.5',
				tokenAddress: 'keeta_token'
			});

			const state = store.getState();
			expect(state.form.to).toBe('keeta_recipient');
			expect(state.form.amount).toBe('100.5');
			expect(state.form.tokenAddress).toBe('keeta_token');
		});

		it('preserves unupdated fields', () => {
			updateFormInputs(store, { payoutMethodId: 'usd-bank-ach' });
			updateFormInputs(store, { to: 'keeta_addr' });

			const state = store.getState();
			expect(state.form.payoutMethodId).toBe('usd-bank-ach');
			expect(state.form.to).toBe('keeta_addr');
		});
	});

	describe('updateBankDestination', () => {
		it('updates bank destination fields', () => {
			updateBankDestination(store, {
				beneficiaryName: 'John Doe',
				accountNumber: '1234567890',
				routingNumber: '021000021'
			});

			const state = store.getState();
			expect(state.form.bankDestination.beneficiaryName).toBe('John Doe');
			expect(state.form.bankDestination.accountNumber).toBe('1234567890');
			expect(state.form.bankDestination.routingNumber).toBe('021000021');
		});

		it('preserves unupdated bank fields', () => {
			updateBankDestination(store, { iban: 'DE89370400440532013000' });
			updateBankDestination(store, { bic: 'COBADEFFXXX' });

			const state = store.getState();
			expect(state.form.bankDestination.iban).toBe('DE89370400440532013000');
			expect(state.form.bankDestination.bic).toBe('COBADEFFXXX');
		});

		it('updates accountTypeDetail', () => {
			updateBankDestination(store, { accountTypeDetail: 'savings' });
			expect(store.getState().form.bankDestination.accountTypeDetail).toBe('savings');
		});
	});

	describe('setFormErrors / clearFormError', () => {
		it('sets form errors', () => {
			setFormErrors(store, {
				to: 'Invalid address',
				amount: 'Amount too low'
			});

			const state = store.getState();
			expect(state.errors.to).toBe('Invalid address');
			expect(state.errors.amount).toBe('Amount too low');
		});

		it('clears specific error field', () => {
			setFormErrors(store, {
				to: 'Invalid',
				amount: 'Required'
			});

			clearFormError(store, 'to');

			const state = store.getState();
			expect(state.errors.to).toBeUndefined();
			expect(state.errors.amount).toBe('Required');
		});
	});

	describe('resetSendForm', () => {
		it('resets all fields to initial state', () => {
			updateFormInputs(store, { to: 'keeta_addr', amount: '500' });
			setSendFields(store, { isSending: true, kycStatus: 'verified' });

			resetSendForm(store);

			const state = store.getState();
			expect(state.form.to).toBe('');
			expect(state.form.amount).toBe('');
			expect(state.isSending).toBe(false);
			expect(state.kycStatus).toBe('unknown');
		});

		it('creates a new Set instance for supportedAnchorTokens', () => {
			const tokens = new Set(['token1']);
			setSendField(store, 'supportedAnchorTokens', tokens);

			resetSendForm(store);

			expect(store.getState().supportedAnchorTokens.size).toBe(0);
			expect(store.getState().supportedAnchorTokens).not.toBe(tokens);
		});
	});

	describe('menu actions', () => {
		it('openContactMenu opens the contact menu', () => {
			openContactMenu(store);
			expect(store.getState().isContactMenuOpen).toBe(true);
		});

		it('closeContactMenu closes the contact menu', () => {
			openContactMenu(store);
			closeContactMenu(store);
			expect(store.getState().isContactMenuOpen).toBe(false);
		});

		it('openTokenMenu opens the token menu', () => {
			openTokenMenu(store);
			expect(store.getState().isTokenMenuOpen).toBe(true);
		});

		it('closeTokenMenu closes the token menu', () => {
			openTokenMenu(store);
			closeTokenMenu(store);
			expect(store.getState().isTokenMenuOpen).toBe(false);
		});
	});

	describe('message actions', () => {
		it('setResultMessage sets the result message', () => {
			setResultMessage(store, 'Transaction successful');
			expect(store.getState().resultMessage).toBe('Transaction successful');
		});

		it('clearSendMessages clears result and error messages', () => {
			setSendFields(store, {
				resultMessage: 'Success',
				bankQuoteError: 'Quote expired'
			});

			clearSendMessages(store);

			expect(store.getState().resultMessage).toBeNull();
			expect(store.getState().bankQuoteError).toBeNull();
		});
	});

	describe('subscriptions', () => {
		it('supports subscribeWithSelector for fine-grained updates', () => {
			let callCount = 0;

			// Subscribe to only form.to changes
			const unsubscribe = store.subscribe(
				(state) => state.form.to,
				() => {
					callCount++;
				}
			);

			// Change form.to - should trigger
			updateFormInputs(store, { to: 'addr1' });
			expect(callCount).toBe(1);

			// Change form.amount - should NOT trigger
			updateFormInputs(store, { amount: '100' });
			expect(callCount).toBe(1);

			// Change form.to again - should trigger
			updateFormInputs(store, { to: 'addr2' });
			expect(callCount).toBe(2);

			unsubscribe();
		});
	});
});
