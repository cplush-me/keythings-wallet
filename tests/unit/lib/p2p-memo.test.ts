import { describe, expect, it } from 'vitest';
import {
	createP2PMemo,
	CHAIN_EXTERNAL_MAX_LENGTH,
	CHAIN_EXTERNAL_PATTERN,
	ENCRYPTED_MEMO_MAX_PLAINTEXT,
	PLAINTEXT_MEMO_MAX_LENGTH
} from '~/lib/p2p-memo';
import { isEncryptedMemo } from '~/features/messaging/model/messaging-crypto';

import * as KeetaNet from '@keetanetwork/keetanet-client';

type MemoParams = Parameters<typeof createP2PMemo>[0];

const makeParams = (overrides: Partial<MemoParams>): MemoParams => {
	const seed = KeetaNet.lib.Account.generateRandomSeed({ asString: true });
	const account = KeetaNet.lib.Account.fromSeed(seed, 0);

	const base: MemoParams = {
		sender: account,
		recipient: account,
		plaintext: 'hi'
	};

	return ({
		...base,
		...overrides
	});
};

const makeKey = (value: number): Uint8Array => {
	const bytes = new Uint8Array(32);
	bytes.fill(value);
	return (bytes);
};

describe('createP2PMemo', () => {
	it('encrypts when recipient key is valid', async () => {
		const memo = await createP2PMemo(makeParams({
			recipientX25519Pub: makeKey(1),
			plaintext: 'hello'
		}));

		expect(isEncryptedMemo(memo)).toBe(true);
	});

	it('falls back to plaintext when key is missing', async () => {
		const memo = await createP2PMemo(makeParams({
			recipientX25519Pub: undefined,
			plaintext: 'hello'
		}));

		expect(memo).toBe('hello');
		expect(isEncryptedMemo(memo)).toBe(false);
	});

	it('does not encrypt when key length is invalid', async () => {
		const memo = await createP2PMemo(makeParams({
			recipientX25519Pub: new Uint8Array(31),
			plaintext: 'hello'
		}));

		expect(memo).toBe('hello');
		expect(isEncryptedMemo(memo)).toBe(false);
	});

	it('rejects oversized encrypted payloads', async () => {
		const plaintext = 'a'.repeat(ENCRYPTED_MEMO_MAX_PLAINTEXT + 1);

		await expect(
			createP2PMemo(makeParams({
				recipientX25519Pub: makeKey(2),
				plaintext
			}))
		).rejects.toThrow(/Message too long/);
	});

	/**
	 * The budget exists to keep the memo inside the chain's `external` field.
	 * If the envelope ever grows, a message at exactly the limit is the first
	 * thing that breaks, and it breaks at publish time rather than here.
	 */
	it('produces a chain-legal memo at the maximum message size', async () => {
		const memo = await createP2PMemo(makeParams({
			recipientX25519Pub: makeKey(3),
			plaintext: 'a'.repeat(ENCRYPTED_MEMO_MAX_PLAINTEXT)
		}));

		expect(memo.length).toBeLessThanOrEqual(CHAIN_EXTERNAL_MAX_LENGTH);
		expect(CHAIN_EXTERNAL_PATTERN.test(memo)).toBe(true);
	});

	it('keeps a full-budget multi-byte message chain-legal', async () => {
		// Four bytes per emoji, so this is the worst case the budget allows.
		const emoji = '\u{1F600}';
		const plaintext = emoji.repeat(Math.floor(ENCRYPTED_MEMO_MAX_PLAINTEXT / 4));

		const memo = await createP2PMemo(makeParams({
			recipientX25519Pub: makeKey(4),
			plaintext
		}));

		expect(memo.length).toBeLessThanOrEqual(CHAIN_EXTERNAL_MAX_LENGTH);
		expect(CHAIN_EXTERNAL_PATTERN.test(memo)).toBe(true);
	});

	/**
	 * Guards the bug this limit raise would otherwise have activated: the size
	 * check counted characters, not bytes.
	 *
	 * The case that exposes it is a 3-byte BMP character, which is one JS
	 * character each — emoji would not, since surrogate pairs inflate `.length`
	 * enough that a character check rejects them by accident. Here the string
	 * is comfortably inside the budget by character count and well over it by
	 * bytes, so only a byte-aware check refuses it.
	 */
	it('measures the budget in bytes, not characters', async () => {
		const threeByteChar = '你';
		const plaintext = threeByteChar.repeat(300);

		expect(plaintext.length).toBeLessThan(ENCRYPTED_MEMO_MAX_PLAINTEXT);
		expect(new TextEncoder().encode(plaintext).length).toBeGreaterThan(ENCRYPTED_MEMO_MAX_PLAINTEXT);

		await expect(
			createP2PMemo(makeParams({
				recipientX25519Pub: makeKey(5),
				plaintext
			}))
		).rejects.toThrow(/Message too long/);
	});

	it('rejects oversized plaintext memos', async () => {
		const plaintext = 'a'.repeat(PLAINTEXT_MEMO_MAX_LENGTH + 1);

		await expect(
			createP2PMemo(makeParams({
				recipientX25519Pub: undefined,
				plaintext
			}))
		).rejects.toThrow(/Message too long/);
	});
});
