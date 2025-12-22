
import { z } from 'zod';
import { Account } from '../keeta-sdk';
import type { BuilderPlan } from './builder-plan';
import { base64ToBytes } from '../utils/base64';

export const SendMessageIntentSchema = z.object({
	kind: z.literal('sendMessage'),
	recipientAddress: z.string(),
	tokenAddress: z.string().optional(), // Defaults to base token
	memoOverride: z.string().min(1)
});

export type SendMessageIntent = z.infer<typeof SendMessageIntentSchema>;

interface BuildSendMessageInput {
	recipientAddress: string;
	tokenAddress?: string;
	memoOverride: string;
	baseTokenAddress: string;
}

const EXTERNAL_MAX_LENGTH = 1024; // Increased for V5 payload overhead (JSON + Keys + Sig)
const V4_PREFIX_BYTES = new TextEncoder().encode('v4d');
const V5_PREFIX_BYTES = new Uint8Array([0x76, 0x35, 0x6d]); // 'v5m'
const V6_PREFIX_BYTES = new Uint8Array([0x76, 0x36, 0x6d]); // 'v6m'
const VALID_PREFIXES = [V4_PREFIX_BYTES, V5_PREFIX_BYTES, V6_PREFIX_BYTES];
const MEMO_SCHEMA = z
	.string()
	.min(1)
	.max(EXTERNAL_MAX_LENGTH)
	.regex(/^[A-Za-z0-9+/_=-]+$/, 'Message memo has invalid characters');

const normaliseBase64Url = (value: string): string => {
	const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
	const padLength = (4 - (base64.length % 4)) % 4;
	return (base64 + '='.repeat(padLength));
};

const ensureV4Memo = (memo: string): string => {
	const trimmed = memo.trim();
	const parsed = MEMO_SCHEMA.safeParse(trimmed);
	if (!parsed.success) {
		throw (new Error('Message memo must be Base64'));
	}
	const normalized = normaliseBase64Url(parsed.data);
	if (normalized.length > EXTERNAL_MAX_LENGTH) {
		throw (new Error(`Message memo is too long (max ${EXTERNAL_MAX_LENGTH} characters)`));
	}
	let decoded: Uint8Array;
	try {
		decoded = base64ToBytes(normalized);
	} catch {
		throw (new Error('Message memo must be Base64'));
	}
	// Check Prefix
	const hasValidPrefix = VALID_PREFIXES.some(prefix => {
		if (decoded.length < prefix.length) { return (false); }
		for (let i = 0; i < prefix.length; i++) {
			if (decoded[i] !== prefix[i]) { return (false); }
		}
		return (true);
	});

	if (!hasValidPrefix) {
		throw (new Error('Message memo must be an authenticated Secure Message (V4/V5/V6)'));
	}
	return (normalized);
};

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
		throw (new Error('Authenticated memo is required'));
	}
	const memo = ensureV4Memo(input.memoOverride);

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
