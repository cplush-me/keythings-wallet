/* eslint-disable no-console */
const KeetaNet = require('@keetanetwork/keetanet-client');
const util = require('util');

async function testEncryption() {
	try {
		const seed = new Uint8Array(32).fill(1).buffer;
		// Try accessing the class directly if possible, but usually via lib.Account
		const sender = KeetaNet.lib.Account.fromSeed(seed, 0);

		console.log('Sender Type:', sender.constructor.name);
		// util.inspect to see hidden properties
		console.log('Sender Object:', util.inspect(sender, { showHidden: true, depth: 1 }));

		try {
			console.log('supportsEncryption check:', sender.supportsEncryption ? 'Property Exists' : 'Undefined');
			if (typeof sender.supportsEncryption === 'function') {
				console.log('Result:', sender.supportsEncryption());
			} else {
				console.log('supportsEncryption is NOT a function, it is:', typeof sender.supportsEncryption);
			}
		} catch (e) { console.log('Check failed:', e.message); }

		// Try encrypt anyway
		const message = 'Hello World';
		const recipient = KeetaNet.lib.Account.fromSeed(seed, 1);
		console.log('Encrypting:', message);

		let encrypted;
		try {
			encrypted = await sender.encrypt(message, recipient.publicKey);
			console.log('Encrypted:', encrypted);
		} catch (e) {
			console.log('Encrypt failed:', e.message);
		}

	} catch (error) {
		console.error('Fatal:', error);
	}
}

testEncryption();
