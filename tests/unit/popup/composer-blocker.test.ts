import { describe, it, expect } from 'vitest';
import { composerBlocker, composerKeyAction, messageSendGate } from '~/popup/Conversation';

/**
 * The send button reported nothing when it refused to send — every blocker
 * was a bare `return` inside handleSend. Messaging itself is now always on:
 * the auto-send toggle decides whether a send publishes immediately or goes
 * through a transaction-style confirmation first.
 */
const ready = {
	encryptionStatus: 'ok',
	isOverMemoLimit: false
} as const;

describe('composerBlocker', () => {
	it('allows sending when the key is usable and the memo fits', () => {
		expect(composerBlocker(ready)).toBeNull();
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

	it('covers every reason the button can be disabled for', () => {
		// If a new blocker is added without a message, the button would disable
		// with nothing shown — the exact failure this fixes.
		const reasons = [
			composerBlocker({ ...ready, encryptionStatus: 'missing' }),
			composerBlocker({ ...ready, encryptionStatus: 'invalid' }),
			composerBlocker({ ...ready, isOverMemoLimit: true })
		];

		expect(new Set(reasons).size).toBe(reasons.length);
		expect(reasons.every((reason) => reason !== null)).toBe(true);
	});
});

describe('messageSendGate', () => {
	it('publishes immediately with auto-send on — the default', () => {
		expect(messageSendGate({ autoSend: true, requirePassword: false })).toBe('send');
	});

	it('never asks for a password while auto-send is on', () => {
		// The password-per-transaction setting gates confirmations; auto-send
		// bypasses confirmation entirely, so it must bypass the password too.
		expect(messageSendGate({ autoSend: true, requirePassword: true })).toBe('send');
	});

	it('confirms each send with auto-send off', () => {
		expect(messageSendGate({ autoSend: false, requirePassword: false })).toBe('confirm');
	});

	it('adds the wallet password when password-per-transaction is on', () => {
		expect(messageSendGate({ autoSend: false, requirePassword: true })).toBe('confirm-password');
	});
});

describe('composerKeyAction', () => {
	const typing = { key: 'Enter', shiftKey: false, isComposing: false } as const;

	it('sends on a plain Enter', () => {
		expect(composerKeyAction(typing)).toBe('send');
	});

	it('breaks the line on Shift+Enter', () => {
		expect(composerKeyAction({ ...typing, shiftKey: true })).toBe('newline');
	});

	/**
	 * Enter closes an IME candidate window. Treating that as a send would fire
	 * mid-word with half-composed text -- and would hit exactly the languages
	 * the byte-based memo budget was widened for.
	 */
	it('ignores Enter while an IME candidate is open', () => {
		expect(composerKeyAction({ ...typing, isComposing: true })).toBeNull();
	});

	it('ignores Shift+Enter while an IME candidate is open', () => {
		expect(composerKeyAction({ key: 'Enter', shiftKey: true, isComposing: true })).toBeNull();
	});

	it('leaves every other key to the textarea', () => {
		for (const key of ['a', 'Tab', 'Escape', 'Backspace', 'ArrowUp']) {
			expect(composerKeyAction({ ...typing, key })).toBeNull();
		}
	});
});
