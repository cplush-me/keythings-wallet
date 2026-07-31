import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { db } from '~/lib/db';
import { enforceMessagingCacheRetention } from '~/features/messaging/model/messaging-cache';

const MESSAGE_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const makeMessage = (txHash: string, timestamp: number) => ({
	txHash,
	network: 'test' as const,
	participantAddress: 'keeta_receiver',
	senderAddress: 'keeta_sender',
	content: 'payload',
	timestamp,
	isOwn: true,
	status: 'sent' as const
});

const makeConversation = (participantAddress: string, updatedAt: number, lastTimestamp: number) => ({
	network: 'test' as const,
	participantAddress,
	lastMessage: 'preview',
	lastTimestamp,
	unreadCount: 0,
	updatedAt
});

describe('messaging-cache retention', () => {
	beforeEach(async () => {
		await db.open();
		await db.messageCache.clear();
		await db.conversationCache.clear();
	});

	afterEach(async () => {
		await db.messageCache.clear();
		await db.conversationCache.clear();
	});

	it('removes expired messages and conversations', async () => {
		const now = 1_700_000_000_000;
		const dateSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);

		const expired = now - MESSAGE_CACHE_TTL_MS - 1000;
		const fresh = now - MESSAGE_CACHE_TTL_MS + 1000;

		await db.messageCache.bulkAdd([
			makeMessage('expired-msg', expired),
			makeMessage('fresh-msg', fresh)
		]);

		await db.conversationCache.bulkAdd([
			makeConversation('expired-participant', expired, expired),
			makeConversation('fresh-participant', fresh, fresh)
		]);

		await enforceMessagingCacheRetention();

		expect(await db.messageCache.get('expired-msg')).toBeUndefined();
		expect(await db.messageCache.get('fresh-msg')).toBeDefined();
		expect(await db.conversationCache.get(['test', 'expired-participant'])).toBeUndefined();
		expect(await db.conversationCache.get(['test', 'fresh-participant'])).toBeDefined();

		dateSpy.mockRestore();
	});

	it('skips pruning within the interval and resumes later', async () => {
		let now = 1_700_000_600_000;
		const dateSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);

		const expired = now - MESSAGE_CACHE_TTL_MS - 1000;

		await db.messageCache.add(makeMessage('expired-msg-1', expired));
		await enforceMessagingCacheRetention();
		expect(await db.messageCache.get('expired-msg-1')).toBeUndefined();

		await db.messageCache.add(makeMessage('expired-msg-2', expired));
		await enforceMessagingCacheRetention();
		expect(await db.messageCache.get('expired-msg-2')).toBeDefined();

		now += 5 * 60 * 1000 + 1;
		await enforceMessagingCacheRetention();
		expect(await db.messageCache.get('expired-msg-2')).toBeUndefined();

		dateSpy.mockRestore();
	});
});
