
import { z } from 'zod';
import { Account } from '../keeta-sdk';
import type { BuilderPlan } from './builder-plan';
import { base64 } from '@scure/base';
import { COMPACT_DM_PREFIX, type OnChainMessagePayload } from '../messaging/types';

export const SendMessageIntentSchema = z.object({
	kind: z.literal('sendMessage'),
	recipientAddress: z.string(),
	tokenAddress: z.string().optional(), // Defaults to base token
	encryptedPayload: z.custom<OnChainMessagePayload>((val) => typeof val === 'object', 'Invalid payload')
});

export type SendMessageIntent = z.infer<typeof SendMessageIntentSchema>;

interface BuildSendMessageInput {
	recipientAddress: string;
	tokenAddress?: string;
	encryptedPayload: OnChainMessagePayload;
	baseTokenAddress: string;
}

const BASE64_PAYLOAD_SCHEMA = z.string().min(1).regex(/^[A-Za-z0-9+/=]+$/, 'Invalid base64 payload');
const EXTERNAL_PAYLOAD_SCHEMA = z.string().min(1).regex(/^[-_A-Za-z0-9+/= ]+$/, 'External payload has invalid characters');
const EXTERNAL_MAX_LENGTH = 256;

const canUseCompactDm = (payload: OnChainMessagePayload): payload is OnChainMessagePayload & { t: 'dm'; ct: string } =>
	payload.v === 2 &&
	payload.t === 'dm' &&
	typeof payload.ct === 'string' &&
	payload.ct.length > 0 &&
	payload.content === undefined &&
	payload.ref === undefined &&
	payload.re === undefined &&
	payload.ts === undefined;

const encodeMessageExternal = (payload: OnChainMessagePayload): string => {
	if (canUseCompactDm(payload)) {
		const parsedCt = BASE64_PAYLOAD_SCHEMA.safeParse(payload.ct);
		if (!parsedCt.success) {
			throw (new Error('Encrypted payload is invalid'));
		}
		return (`${COMPACT_DM_PREFIX}${payload.ct}`);
	}

	const payloadJson = JSON.stringify(payload);
	return (base64.encode(new TextEncoder().encode(payloadJson)));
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

	const intent: SendMessageIntent = {
		kind: 'sendMessage',
		recipientAddress,
		tokenAddress: tokenAddressOverride && tokenAddressOverride.length > 0 ? tokenAddressOverride : undefined,
		encryptedPayload: input.encryptedPayload
	};

	const memo = encodeMessageExternal(input.encryptedPayload);
	if (memo.length > EXTERNAL_MAX_LENGTH) {
		throw (new Error(`Message payload is too long (max ${EXTERNAL_MAX_LENGTH} characters after encryption)`));
	}
	const externalValidated = EXTERNAL_PAYLOAD_SCHEMA.safeParse(memo);
	if (!externalValidated.success) {
		throw (new Error('Message payload has invalid characters'));
	}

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
