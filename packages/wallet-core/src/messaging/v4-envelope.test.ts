import { describe, it, expect } from 'vitest';
import { ed25519 } from '@noble/curves/ed25519.js';
import { packEnvelopeV4, unpackEnvelopeV4, EnvelopeV4Error } from './v4-envelope';
import { base64 } from '@scure/base';

describe('Authenticated Compact V4 Envelope', () => {
	// Setup test keys
	const senderPriv = ed25519.utils.randomPrivateKey();
	const senderPub = ed25519.getPublicKey(senderPriv);

	const recipientPriv = ed25519.utils.randomPrivateKey();
	const recipientPub = ed25519.getPublicKey(recipientPriv);

	const chainId = 'testnet';

	// Mock Encryptor: Identity (returns payload as is)
	const mockEncryptor = async (data: Uint8Array, _ignorePubKey: Uint8Array) => {
		return (data);
	};

	// Mock Decryptor: Identity (returns ciphertext as decrypted payload)
	const mockDecryptor = async (ciphertext: Uint8Array, _ignorePubKey: Uint8Array) => {
		return (ciphertext);
	};

	it('should successfully round-trip a valid message', async () => {
		const plaintext = 'Hello, this is a secure message!';
		const memo = await packEnvelopeV4({
			encryptor: mockEncryptor,
			recipientPublicKey: recipientPub,
			chainId,
			plaintext
		});

		const result = await unpackEnvelopeV4({
			memo,
			senderPublicKey: senderPub,
			chainId,
			txBlockTime: Date.now(),
			decryptor: mockDecryptor
		});

		expect(result.plaintext).toBe(plaintext);
		expect(Math.abs(Date.now() - result.timestamp)).toBeLessThan(1000);
	});

	it('should fail if prefix is invalid', async () => {
		const memo = 'badprefix' + base64.encode(new Uint8Array([1, 2, 3]));
		await expect(unpackEnvelopeV4({
			memo,
			senderPublicKey: senderPub,
			chainId,
			decryptor: mockDecryptor
		})).rejects.toThrow(EnvelopeV4Error);
	});

	it('should fail if decryptor fails', async () => {
		const plaintext = 'Test failure';
		const memo = await packEnvelopeV4({
			encryptor: mockEncryptor,
			recipientPublicKey: recipientPub,
			chainId,
			plaintext
		});

		const failDecryptor = async () => { throw (new Error('Decryption Bad')); };

		await expect(unpackEnvelopeV4({
			memo,
			senderPublicKey: senderPub,
			chainId,
			decryptor: failDecryptor
		})).rejects.toThrow('Decryption failed');
	});
});
