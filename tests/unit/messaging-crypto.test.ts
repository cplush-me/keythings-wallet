import { describe, expect, it } from 'vitest';
import { packEnvelopeV4, unpackEnvelopeV4 } from '@keetanetwork/wallet-core';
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
	// Mock Encryptor: Identity
	const mockEncryptor = async (data: Uint8Array, pubKey: Uint8Array) => data;
	// Mock Decryptor: Identity
	const mockDecryptor = async (data: Uint8Array, pubKey: Uint8Array) => data;

	it('should successfully round-trip a V4 message using mocks', async () => {
		const aliceSeed = randomBytes(32);
		const bobSeed = randomBytes(32);

		const alicePub = ed25519Api.getPublicKey(aliceSeed);
		const bobPub = ed25519Api.getPublicKey(bobSeed);

		const message = "Hello Bob, this is Alice!";
		const recipientAddress = 'keeta_test_bob';
		const chainId = 'test';

		// Alice encrypts for Bob
		const memo = await packEnvelopeV4({
			encryptor: mockEncryptor,
			recipientPublicKey: bobPub,
			chainId,
			plaintext: message
		});

		// Bob decrypts from Alice
		const decrypted = await unpackEnvelopeV4({
			memo,
			senderPublicKey: alicePub,
			// recipientAddress removed from interface
			chainId,
			txBlockTime: Date.now(),
			decryptor: mockDecryptor
		});

		expect(decrypted.plaintext).toBe(message);
	});
});
