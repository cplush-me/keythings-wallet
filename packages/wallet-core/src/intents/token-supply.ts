import { Schema, Either } from 'effect';

import { Account } from '../keeta-sdk.js';

import type { BuilderPlan } from './builder-plan.js';

export type TokenSupplyAction = 'mint' | 'burn';

export type TokenSupplyIntent = {
	kind: 'tokenSupply';
	tokenAddress: string;
	action: TokenSupplyAction;
	amount: string;
	delta: string;
};

export type TokenSupplyDeltaIntent = {
	kind: 'tokenSupplyDelta';
	tokenAddress: string;
	delta: string;
};

const AmountStringSchema = Schema.String.pipe(
	Schema.pattern(/^\d+$/, { message: () => 'Amount must be a base-10 integer string' })
);
const DeltaStringSchema = Schema.String.pipe(
	Schema.pattern(/^-?\d+$/, { message: () => 'Amount must be a base-10 integer string' })
);

export type BuildTokenSupplyInput = {
	tokenAddress: string;
	action: TokenSupplyAction;
	amount: bigint;
};

export function buildTokenSupplyBundle(input: BuildTokenSupplyInput): { intent: TokenSupplyIntent; plan: BuilderPlan } {
	const tokenAddress = input.tokenAddress.trim();
	if (!tokenAddress) {
		throw (new Error('Token address is required'));
	}
	if (input.amount <= 0n) {
		throw (new Error('Amount must be greater than 0'));
	}

	try {
		const token = Account.fromPublicKeyString(tokenAddress);
		if (token.keyType !== Account.AccountKeyAlgorithm.TOKEN) {
			throw (new Error('Provided token identifier is not a token account'));
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Token address is invalid';
		throw (new Error(message));
	}

	const action = input.action;
	if (action !== 'mint' && action !== 'burn') {
		throw (new Error('Invalid supply action'));
	}

	const amount = input.amount.toString();
	const parsed = Schema.decodeUnknownEither(AmountStringSchema)(amount);
	if (Either.isLeft(parsed)) {
		throw (new Error('Amount is invalid'));
	}

	const delta = action === 'burn' ? `-${amount}` : amount;

	const intent: TokenSupplyIntent = {
		kind: 'tokenSupply',
		tokenAddress,
		action,
		amount,
		delta
	};

	const plan: BuilderPlan = {
		v: 1,
		ops: [
			{ op: 'updateAccounts', accountRef: 'account', signerRef: 'signer' },
			{ op: 'modifyTokenSupply', amount: intent.delta, accountRef: 'account' }
		]
	};

	return ({ intent, plan });
}

export type BuildTokenSupplyDeltaInput = {
	tokenAddress: string;
	delta: bigint;
};

export function buildTokenSupplyDeltaBundle(
	input: BuildTokenSupplyDeltaInput
): { intent: TokenSupplyDeltaIntent; plan: BuilderPlan } {
	const tokenAddress = input.tokenAddress.trim();
	if (!tokenAddress) {
		throw (new Error('Token address is required'));
	}
	if (input.delta === 0n) {
		throw (new Error('Amount must be non-zero'));
	}

	try {
		const token = Account.fromPublicKeyString(tokenAddress);
		if (token.keyType !== Account.AccountKeyAlgorithm.TOKEN) {
			throw (new Error('Provided token identifier is not a token account'));
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Token address is invalid';
		throw (new Error(message));
	}

	const delta = input.delta.toString();
	const parsed = Schema.decodeUnknownEither(DeltaStringSchema)(delta);
	if (Either.isLeft(parsed)) {
		throw (new Error('Amount is invalid'));
	}

	const intent: TokenSupplyDeltaIntent = {
		kind: 'tokenSupplyDelta',
		tokenAddress,
		delta
	};

	const plan: BuilderPlan = {
		v: 1,
		ops: [
			{ op: 'modifyTokenSupply', amount: intent.delta, accountRef: 'account' }
		]
	};

	return ({ intent, plan });
}
