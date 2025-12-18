
import { z } from 'zod';
import type { BuilderPlan } from './builder-plan';

/**
 * Schema for message deletion request
 */
export const DeleteMessageIntentSchema = z.object({
	kind: z.literal('deleteMessage'),
	messageTransactionHash: z.string(),
	reason: z.string().optional()
});

export type DeleteMessageIntent = z.infer<typeof DeleteMessageIntentSchema>;

interface BuildDeleteMessageInput {
	messageTransactionHash: string;
	recipientAddress: string; // Required to notify the other party
	reason?: string;
}

/**
 * Builds a plan to "delete" a message by sending a tombstone signal.
 * The original message remains on-chain (immutable), but this signal tells
 * clients to hide the message content.
 */
export function buildDeleteMessageBundle(input: BuildDeleteMessageInput): {
	intent: DeleteMessageIntent;
	plan: BuilderPlan;
} {
	const intent: DeleteMessageIntent = {
		kind: 'deleteMessage',
		messageTransactionHash: input.messageTransactionHash,
		reason: input.reason
	};

	// We send a standardized "tombstone" message
	// This payload tells clients to hide the referenced message
	const tombstonePayload = {
		v: 2,
		t: 'del', // Deletion marker
		ref: input.messageTransactionHash
	};

	// Encode payload
	const memo = btoa(JSON.stringify(tombstonePayload));

	const plan: BuilderPlan = {
		v: 1,
		ops: [
			{ op: 'updateAccounts', accountRef: 'account', signerRef: 'signer' },
			{
				op: 'send',
				toAddress: input.recipientAddress,
				// Token address is empty string to signal "use base token" or resolve at runtime
				tokenAddress: '',
				amount: '1', // Min amount carrier
				memo: memo
			}
		]
	};

	return ({ intent, plan });
}
