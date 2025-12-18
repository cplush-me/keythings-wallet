/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { describe, expect, it } from 'vitest';
import { encryptMessage, decryptMessage } from '../../packages/wallet-core/src/messaging/crypto';
import { ed25519 } from '@noble/curves/ed25519.js';

function randomBytes(length: number): Uint8Array {
	const out = new Uint8Array(length);
	crypto.getRandomValues(out);
	return (out);
}

describe('Messaging Crypto', () => {
	it('should successfully encrypt and decrypt a message between two parties', () => {
		const aliceSeed = randomBytes(32);
		const bobSeed = randomBytes(32);

		const alicePub = ed25519.getPublicKey(aliceSeed);
		const bobPub = ed25519.getPublicKey(bobSeed);

		const message = "Hello Bob, this is Alice!";

		// Alice encrypts for Bob
		const encrypted = encryptMessage(aliceSeed, bobPub, message);

		// Bob decrypts from Alice
		const decrypted = decryptMessage(bobSeed, alicePub, encrypted.nonce, encrypted.ciphertext);

		expect(decrypted).toBe(message);
	});
});
