/* eslint-disable no-console */
const { lib } = require('@keetanetwork/keetanet-client');
const crypto = require('crypto');

// Setup using fromSeed
const senderPriv = crypto.randomBytes(32);
const senderAccFull = lib.Account.fromSeed(senderPriv, 0);

const recipientPriv = crypto.randomBytes(32);
const recipientAccFull = lib.Account.fromSeed(recipientPriv, 0);

async function check() {
	console.log('Starting SDK Encrypt/Decrypt Check (fromSeed)...');
	const msg = "1";
	const msgBytes = new TextEncoder().encode(msg);

	try {
		// Enrypt
		// encrypt(message: string | Uint8Array, recipients: Account[])
		const encrypted = await senderAccFull.encrypt(msgBytes, [recipientAccFull]);
		console.log('Encrypted Type:', encrypted.constructor.name);
		console.log('Encrypted Len:', encrypted.byteLength);

		// Decrypt
		// decrypt(message: ArrayBuffer, senders?: Account[] | PublicKey[])
		try {
			const dec1 = await recipientAccFull.decrypt(encrypted, []); // No sender
			console.log('Decrypt(cipher) Success:', new TextDecoder().decode(dec1));
		} catch (e) { console.log('Decrypt(cipher) Failed:', e.message); }

		try {
			// Pass Sender Account
			const dec2 = await recipientAccFull.decrypt(encrypted, [senderAccFull]);
			console.log('Decrypt(cipher, senderAcc) Success:', new TextDecoder().decode(dec2));
		} catch (e) { console.log('Decrypt(cipher, senderAcc) Failed:', e.message); }

		try {
			// Pass Sender PublicKey
			const dec3 = await recipientAccFull.decrypt(encrypted, [senderAccFull.publicKey]);
			console.log('Decrypt(cipher, senderPub) Success:', new TextDecoder().decode(dec3));
		} catch (e) { console.log('Decrypt(cipher, senderPub) Failed:', e.message); }

	} catch (e) {
		console.error('Check failed:', e);
	}
}

check();
