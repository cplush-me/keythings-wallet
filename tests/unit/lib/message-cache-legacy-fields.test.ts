import { describe, it, expect } from 'vitest';
import { Schema, Either } from 'effect';
import { MessageCacheSchema } from '~/features/messaging/model/messaging-cache';

/**
 * Quote reply and reactions were removed, taking `replyTo` and `reaction` off
 * MessageCacheDB and its schema. Rows written before that change still carry
 * both fields in users' IndexedDB, and no migration clears them.
 *
 * If the schema ever rejected those leftovers, every message a user had
 * reacted to or replied to would silently fail to decode and disappear from
 * the conversation. Excess properties must stay tolerated.
 */
describe('MessageCacheSchema with pre-removal rows', () => {
	const legacyRow = {
		txHash: 'abc123',
		network: 'test',
		participantAddress: 'keeta_participant',
		senderAddress: 'keeta_sender',
		content: 'hello',
		timestamp: 1_234_567_890,
		replyTo: 'someOtherTxHash',
		reaction: '\u{1F44D}',
		isOwn: false,
		status: 'delivered'
	};

	it('decodes a row that still carries replyTo and reaction', () => {
		const parsed = Schema.decodeUnknownEither(MessageCacheSchema)(legacyRow);
		expect(Either.isRight(parsed)).toBe(true);
	});

	it('drops the removed fields from the decoded result', () => {
		const parsed = Schema.decodeUnknownEither(MessageCacheSchema)(legacyRow);
		if (Either.isLeft(parsed)) {
			throw (new Error('Expected the legacy row to decode'));
		}
		expect(parsed.right).not.toHaveProperty('replyTo');
		expect(parsed.right).not.toHaveProperty('reaction');
	});
});
