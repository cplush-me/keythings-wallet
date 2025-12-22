/* eslint-disable no-console */
const KeetaNet = require('@keetanetwork/keetanet-client');
const util = require('util');

async function testEncryption() {
	try {
		const seed = new Uint8Array(32).fill(1);
		const sender = KeetaNet.lib.Account.fromSeed(seed.buffer, 0);
		const recipient = KeetaNet.lib.Account.fromSeed(seed.buffer, 1);

		console.log('Sender:', sender.publicKeyString);
		console.log('Recipient:', recipient.publicKeyString);

		if (!sender.supportsEncryption()) {
			console.log('Sender does not support encryption');
			return;
		}

		const message = 'Hello World';
		console.log('Encrypting:', message);

		// Try to encrypt
		// Assuming signature: encrypt(message, recipientPublicKey)
		// Or encrypt(message, recipientAccount)

		let encrypted;
		try {
			encrypted = await sender.encrypt(message, recipient.publicKey);
			console.log('Encrypted (Base64/Hex?):', encrypted);
		} catch (e) {
			console.log('Encrypt failed with publicKey object:', e.message);
			// Try with bytes
			try {
				encrypted = await sender.encrypt(message, recipient.publicKey.get()); // get bytes
				console.log('Encrypted with bytes:', encrypted);
			} catch (e2) {
				console.log('Encrypt failed with bytes:', e2.message);
			}
		}

		if (encrypted) {
			// Try to decrypt with Recipient
			try {
				// Assuming signature: decrypt(cipher)
				// Or decrypt(cipher, senderPublicKey)
				const decrypted = await recipient.decrypt(encrypted, sender.publicKey);
				console.log('Decrypted:', decrypted);

				if (decrypted.toString() === message) {
					console.log('SUCCESS: Round trip worked!');
				} else {
					console.log('FAILURE: Decrypted text does not match');
				}
			} catch (e) {
				console.log('Decrypt failed:', e.message);
			}
		}

	} catch (error) {
		console.error('Fatal:', error);
	}
}

testEncryption();
