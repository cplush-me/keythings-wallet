import { z } from 'zod';

import { Account, type GenericAccount, type TokenAddress } from '../keeta-sdk.js';

import type { BuilderPlan } from './builder-plan.js';

export type SendIntent = {
	kind: 'send';
	toAddress: string;
	tokenAddress: string;
	amount: string;
	memo?: string;
	external?: string;
};

const AmountStringSchema = z.string().regex(/^\d+$/, 'Amount must be a base-10 integer string');

export type BuildSendInput = {
	toAddress: string;
	tokenAddress: string;
	amount: bigint;
	memo?: string;
	external?: string;
};

export function buildSendBundle(input: BuildSendInput): { intent: SendIntent; plan: BuilderPlan } {
	const toAddress = input.toAddress.trim();
	const tokenAddress = input.tokenAddress.trim();

	if (!toAddress) {
		throw (new Error('Recipient address is required'));
	}
	if (!tokenAddress) {
		throw (new Error('Token address is required'));
	}
	if (input.amount <= 0n) {
		throw (new Error('Amount must be greater than 0'));
	}

	// Validate address shapes by attempting to parse.
	try {
		Account.fromPublicKeyString(toAddress);
	} catch {
		throw (new Error('Recipient address is invalid'));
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

	const memo = input.memo?.trim();
	const external = input.external?.trim();

	const intent: SendIntent = {
		kind: 'send',
		toAddress,
		tokenAddress,
		amount: input.amount.toString(),
		memo: memo && memo.length > 0 ? memo : undefined,
		external: external && external.length > 0 ? external : undefined
	};

	const plan: BuilderPlan = {
		v: 1,
		ops: [
			{ op: 'updateAccounts', accountRef: 'account', signerRef: 'signer' },
			{
				op: 'send',
				toAddress: intent.toAddress,
				tokenAddress: intent.tokenAddress,
				amount: intent.amount,
				memo: intent.memo,
				external: intent.external
			}
		]
	};

	return ({ intent, plan });
}

export function resolveSendPlanAccounts(plan: {
	toAddress: string;
	tokenAddress: string;
	amount: string;
}): { recipient: GenericAccount; token: TokenAddress; amount: bigint } {
	const amountParsed = AmountStringSchema.safeParse(plan.amount);
	if (!amountParsed.success) {
		throw (new Error('Amount is invalid'));
	}

	let amount: bigint;
	try {
		amount = BigInt(amountParsed.data);
	} catch {
		throw (new Error('Amount is invalid'));
	}

	const recipient = Account.fromPublicKeyString(plan.toAddress);
	const tokenParsed = Account.fromPublicKeyString(plan.tokenAddress);
	if (tokenParsed.keyType !== Account.AccountKeyAlgorithm.TOKEN) {
		throw (new Error('Provided token identifier is not a token account'));
	}

	// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
	return ({ recipient, token: tokenParsed as TokenAddress, amount });
}
