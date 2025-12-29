import { Account } from '../keeta-sdk.js';

import type { BuilderPlan } from './builder-plan.js';

export type TokenDistributeIntent = {
	kind: 'tokenDistribute';
	tokenAddress: string;
	recipientAddress: string;
	amount: string;
};

export type BuildTokenDistributeInput = {
	tokenAddress: string;
	recipientAddress: string;
	amount: bigint;
};

export function buildTokenDistributeBundle(input: BuildTokenDistributeInput): { intent: TokenDistributeIntent; plan: BuilderPlan } {
	const tokenAddress = input.tokenAddress.trim();
	const recipientAddress = input.recipientAddress.trim();

	if (!tokenAddress) {
		throw(new Error('Token address is required'));
	}
	if (!recipientAddress) {
		throw(new Error('Recipient address is required'));
	}
	if (input.amount <= 0n) {
		throw(new Error('Amount must be greater than 0'));
	}

	try {
		const token = Account.fromPublicKeyString(tokenAddress);
		if (token.keyType !== Account.AccountKeyAlgorithm.TOKEN) {
			throw(new Error('Provided token identifier is not a token account'));
		}
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Token address is invalid';
		throw(new Error(message));
	}

	try {
		Account.fromPublicKeyString(recipientAddress);
	} catch {
		throw(new Error('Recipient address is invalid'));
	}

	const intent: TokenDistributeIntent = {
		kind: 'tokenDistribute',
		tokenAddress,
		recipientAddress,
		amount: input.amount.toString()
	};

	const plan: BuilderPlan = {
		v: 1,
		ops: [
			{ op: 'updateAccounts', accountRef: 'account', signerRef: 'signer' },
			{
				op: 'send',
				toAddress: intent.recipientAddress,
				tokenAddress: intent.tokenAddress,
				amount: intent.amount
			}
		]
	};

	return({ intent, plan });
}
