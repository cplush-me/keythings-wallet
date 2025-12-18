import { describe, expect, it } from 'vitest';
import { encryptMessage, decryptMessage } from '@keetanetwork/wallet-core';
import { ed25519 } from '@noble/curves/ed25519.js';

type Ed25519Api = {
	getPublicKey: (privateKey: Uint8Array) => Uint8Array;
};

const ed25519Api = ed25519 as unknown as Ed25519Api;

function randomBytes(length: number): Uint8Array {
	const out = new Uint8Array(length);
	crypto.getRandomValues(out);
	return (out);
}

describe('Messaging Crypto', () => {
	it('should successfully encrypt and decrypt a message between two parties', () => {
		const aliceSeed = randomBytes(32);
		const bobSeed = randomBytes(32);

		const alicePub = ed25519Api.getPublicKey(aliceSeed);
		const bobPub = ed25519Api.getPublicKey(bobSeed);

		const message = "Hello Bob, this is Alice!";

		// Alice encrypts for Bob
		const encrypted = encryptMessage(aliceSeed, bobPub, message);

		// Bob decrypts from Alice
		const decrypted = decryptMessage(bobSeed, alicePub, encrypted.nonce, encrypted.ciphertext);

		expect(decrypted).toBe(message);
	});
});
