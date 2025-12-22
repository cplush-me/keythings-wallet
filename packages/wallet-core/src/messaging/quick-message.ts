
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { base64 } from '@scure/base';
import { deriveSharedKey } from './crypto';

// Quick Message V6
// Strategy: XChaCha20Poly1305
// Payload: Type(v6m) + Base64(Nonce(24) + Ciphertext(N + 16))
// Authentication: Relies on L1 Transaction Sender.

const PREFIX_BYTES = new Uint8Array([0x76, 0x36, 0x6d]); // 'v6m'

export interface PackQuickMessageInput {
	plaintext: string;
	recipientPublicKey: Uint8Array; // Recipient's Public Key (Ed25519)
	senderPrivateKey: Uint8Array; // Sender's Private Key (Ed25519)
}

export interface UnpackQuickMessageInput {
	blob: string; // Base64
	recipientPrivateKey: Uint8Array; // Recipient's Private Key (Ed25519)
	senderPublicKey: Uint8Array; // Sender's Public Key (Ed25519)
}

export interface UnpackQuickMessageResult {
	plaintext: string;
}

export async function packQuickMessage(input: PackQuickMessageInput): Promise<string> {
	// Derive shared secret
	const sharedSecret = deriveSharedKey(input.senderPrivateKey, input.recipientPublicKey);

	const plaintextBytes = new TextEncoder().encode(input.plaintext);

	// Generate 24-byte random nonce for XChaCha20-Poly1305
	const nonce = new Uint8Array(24);
	crypto.getRandomValues(nonce);

	const chacha = xchacha20poly1305(sharedSecret, nonce);
	const ciphertext = chacha.encrypt(plaintextBytes);

	// Pack: Prefix + Nonce + Ciphertext
	const totalLen = PREFIX_BYTES.length + nonce.length + ciphertext.length;
	const finalBytes = new Uint8Array(totalLen);
	finalBytes.set(PREFIX_BYTES, 0);
	finalBytes.set(nonce, PREFIX_BYTES.length);
	finalBytes.set(ciphertext, PREFIX_BYTES.length + nonce.length);

	return (base64.encode(finalBytes));
}

export async function unpackQuickMessage(input: UnpackQuickMessageInput): Promise<UnpackQuickMessageResult> {
	const rawBytes = base64.decode(input.blob);

	// Check Prefix
	if (rawBytes.length < PREFIX_BYTES.length) {
		throw (new Error('Invalid message length'));
	}
	const prefix = rawBytes.slice(0, PREFIX_BYTES.length);
	if (!prefix.every((b, i) => b === PREFIX_BYTES[i])) {
		throw (new Error('Invalid QuickMessage prefix'));
	}

	const payload = rawBytes.slice(PREFIX_BYTES.length);
	if (payload.length < 24 + 16) { // Nonce(24) + Mac(16)
		throw (new Error('Message too short'));
	}

	const nonce = payload.slice(0, 24);
	const ciphertext = payload.slice(24);

	const sharedSecret = deriveSharedKey(input.recipientPrivateKey, input.senderPublicKey);
	const chacha = xchacha20poly1305(sharedSecret, nonce);

	// Decrypt
	// If MAC fails, this throws.
	const plaintextBytes = chacha.decrypt(ciphertext);
	const plaintext = new TextDecoder().decode(plaintextBytes);

	return ({ plaintext });
}
