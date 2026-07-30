import { describe, it, expect } from 'vitest';
import { composerBlocker } from '~/popup/Conversation';

/**
 * The send button reported nothing when it refused to send. Every reason below
 * was a bare `return` inside handleSend, and messagingEnabled defaults to false
 * — so on a fresh wallet the button looked live and did nothing at all.
 */
const ready = {
	messagingEnabled: true,
	encryptionStatus: 'ok',
	isOverMemoLimit: false
} as const;

describe('composerBlocker', () => {
	it('allows sending once messaging is on, the key is usable and the memo fits', () => {
		expect(composerBlocker(ready)).toBeNull();
	});

	it('blocks while messaging is off — the default state', () => {
		expect(composerBlocker({ ...ready, messagingEnabled: false })).toBe('messagingOff');
	});

	it('blocks on a recipient without an encryption key', () => {
		expect(composerBlocker({ ...ready, encryptionStatus: 'missing' })).toBe('missingKey');
	});

	it('blocks on an unusable recipient key', () => {
		expect(composerBlocker({ ...ready, encryptionStatus: 'invalid' })).toBe('invalidKey');
	});

	it('blocks a memo that exceeds the limit', () => {
		expect(composerBlocker({ ...ready, isOverMemoLimit: true })).toBe('tooLong');
	});

	it('reports messaging being off ahead of the other reasons', () => {
		// Turning messaging on is the action to take; naming a recipient key
		// problem first would send the user after the wrong thing.
		const blocked = composerBlocker({
			messagingEnabled: false,
			encryptionStatus: 'missing',
			isOverMemoLimit: true
		});

		expect(blocked).toBe('messagingOff');
	});

	it('covers every reason the button can be disabled for', () => {
		// If a new blocker is added without a message, the button would disable
		// with nothing shown — the exact failure this fixes.
		const reasons = [
			composerBlocker({ ...ready, messagingEnabled: false }),
			composerBlocker({ ...ready, encryptionStatus: 'missing' }),
			composerBlocker({ ...ready, encryptionStatus: 'invalid' }),
			composerBlocker({ ...ready, isOverMemoLimit: true })
		];

		expect(new Set(reasons).size).toBe(reasons.length);
		expect(reasons.every((reason) => reason !== null)).toBe(true);
	});
});
