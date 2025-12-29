import { describe, expect, it } from 'vitest';
import {
	createP2PMemo,
	ENCRYPTED_MEMO_MAX_PLAINTEXT,
	PLAINTEXT_MEMO_MAX_LENGTH
} from '~/lib/p2p-memo';
import { isEncryptedMemo } from '~/lib/messaging-crypto';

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
