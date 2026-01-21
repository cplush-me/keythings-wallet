
import { Schema } from 'effect';
import { Account } from '../keeta-sdk.js';
import type { BuilderPlan } from './builder-plan.js';

export const SendMessageIntentSchema = Schema.Struct({
	kind: Schema.Literal('sendMessage'),
	recipientAddress: Schema.String,
	tokenAddress: Schema.optional(Schema.String),
	memoOverride: Schema.String.pipe(Schema.minLength(1))
});

export type SendMessageIntent = Schema.Schema.Type<typeof SendMessageIntentSchema>;

interface BuildSendMessageInput {
	recipientAddress: string;
	tokenAddress?: string;
	memoOverride: string;
	baseTokenAddress: string;
}

const MEMO_MAX_LENGTH = 1024; // Conservative limit

export function buildSendMessageBundle(input: BuildSendMessageInput): {
	intent: SendMessageIntent;
	plan: BuilderPlan;
} {
	const recipientAddress = input.recipientAddress.trim();
	if (!recipientAddress) {
		throw (new Error('Recipient address is required'));
	}

	try {
		Account.fromPublicKeyString(recipientAddress);
	} catch {
		throw (new Error('Recipient address is invalid'));
	}

	const baseTokenAddress = input.baseTokenAddress.trim();
	const tokenAddressOverride = input.tokenAddress?.trim();
	const resolvedTokenAddress = tokenAddressOverride && tokenAddressOverride.length > 0
		? tokenAddressOverride
		: baseTokenAddress;
	if (!resolvedTokenAddress) {
		throw (new Error('Token address is required'));
	}

	try {
		const tokenAccount = Account.fromPublicKeyString(resolvedTokenAddress);
		if (tokenAccount.keyType !== Account.AccountKeyAlgorithm.TOKEN) {
			throw (new Error('Provided token identifier is not a token account'));
		}
	} catch {
		throw (new Error('Token address is invalid'));
	}

	if (!input.memoOverride) {
		throw (new Error('Memo is required'));
	}

	const memo = input.memoOverride.trim();
	if (memo.length > MEMO_MAX_LENGTH) {
		throw (new Error(`Memo is too long (max ${MEMO_MAX_LENGTH} characters)`));
	}

	const intent: SendMessageIntent = {
		kind: 'sendMessage',
		recipientAddress,
		tokenAddress: tokenAddressOverride && tokenAddressOverride.length > 0 ? tokenAddressOverride : undefined,
		memoOverride: memo
	};

	const plan: BuilderPlan = {
		v: 1,
		ops: [
			{ op: 'updateAccounts', accountRef: 'account', signerRef: 'signer' },
			{
				op: 'send',
				toAddress: recipientAddress,
				tokenAddress: resolvedTokenAddress,
				amount: '1', // 1 atomic unit carrier
				memo: memo
			}
		]
	};

	return ({ intent, plan });
}
