/**
 * ECIES-based messaging encryption for on-chain memos
 *
 * Format: v7m:<base64(ephemeralPubKey || nonce || ciphertext)>
 *
 * Uses X25519 for key exchange + XChaCha20-Poly1305 for authenticated encryption.
 * Anonymous sender: only the recipient can decrypt.
 *
 * Key derivation:
 * - Sender generates ephemeral X25519 keypair
 * - Recipient's X25519 key is derived from their Ed25519 seed (sha512(seed)[0:32] clamped)
 * - Shared secret via ECDH, then HKDF to derive symmetric key
 */

import { x25519 as x25519Raw } from '@noble/curves/ed25519.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { bytesToBase64, base64ToBytes } from '@keetanetwork/wallet-core';

interface X25519Lib {
	getPublicKey(priv: Uint8Array): Uint8Array;
	getSharedSecret(priv: Uint8Array, pub: Uint8Array): Uint8Array;
}

const x25519: X25519Lib = x25519Raw;

// Constants
const MEMO_PREFIX = 'v7m_';
const LEGACY_PREFIX = 'v7m:';
const EPHEMERAL_PUBKEY_LEN = 32;
const NONCE_LEN = 24;
const TAG_LEN = 16; // Poly1305 tag
const KDF_INFO = new TextEncoder().encode('keythings-ecies-v1');

/**
 * Convert Base64 to Base64URL (RFC 4648)
 */
function toBase64Url(base64: string): string {
	return (base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
}

/**
 * Convert Base64URL to standard Base64
 */
function fromBase64Url(base64url: string): string {
	let base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
	while (base64.length % 4) {
		base64 += '=';
	}
	return (base64);
}

/**
 * Convert Ed25519 private key (seed) to X25519 private scalar
 */
export function ed25519SeedToX25519Private(seed: Uint8Array): Uint8Array {
	const digest = sha512(seed);
	const scalar = digest.slice(0, 32);
	scalar[0] &= 248;
	scalar[31] &= 127;
	scalar[31] |= 64;
	return (scalar);
}

/**
 * Derive X25519 public key from Ed25519 seed
 */
export function ed25519SeedToX25519Public(seed: Uint8Array): Uint8Array {
	const x25519Priv = ed25519SeedToX25519Private(seed);
	const pubKey: unknown = x25519.getPublicKey(x25519Priv);
	if (pubKey instanceof Uint8Array) {
		return (pubKey);
	}
	throw (new Error('Failed to derive X25519 public key'));
}

/**
 * Generate ephemeral X25519 keypair for encryption
 */
function generateEphemeralX25519(): { priv: Uint8Array; pub: Uint8Array } {
	const priv = new Uint8Array(32);
	crypto.getRandomValues(priv);
	// Clamp for X25519
	priv[0] &= 248;
	priv[31] &= 127;
	priv[31] |= 64;
	const pubKey: unknown = x25519.getPublicKey(priv);
	if (!(pubKey instanceof Uint8Array)) {
		throw (new Error('Failed to generate X25519 public key'));
	}
	return ({ priv, pub: pubKey });
}

/**
 * Encrypt a message for a recipient (ECIES).
 * Sender is anonymous - only the recipient can decrypt.
 *
 * @param recipientX25519Pub - Recipient's X25519 public key (32 bytes)
 * @param plaintext - Message to encrypt
 * @returns Encrypted memo string with v7m_ prefix (Base64URL)
 */
export function packEncryptedMemo(
	recipientX25519Pub: Uint8Array,
	plaintext: string
): string {
	const ephemeral = generateEphemeralX25519();

	// ECDH: ephemeral priv + recipient pub
	const sharedSecret = x25519.getSharedSecret(ephemeral.priv, recipientX25519Pub);

	// KDF
	const symmetricKey = hkdf(sha256, sharedSecret, new Uint8Array(0), KDF_INFO, 32);

	// Encrypt
	const nonce = new Uint8Array(NONCE_LEN);
	crypto.getRandomValues(nonce);
	const plaintextBytes = new TextEncoder().encode(plaintext);
	const ciphertext = xchacha20poly1305(symmetricKey, nonce).encrypt(plaintextBytes);

	// Pack: ephemeralPub || nonce || ciphertext
	const payload = new Uint8Array(EPHEMERAL_PUBKEY_LEN + NONCE_LEN + ciphertext.length);
	payload.set(ephemeral.pub, 0);
	payload.set(nonce, EPHEMERAL_PUBKEY_LEN);
	payload.set(ciphertext, EPHEMERAL_PUBKEY_LEN + NONCE_LEN);

	// Zero out ephemeral private key
	ephemeral.priv.fill(0);

	const base64 = bytesToBase64(payload);
	return (MEMO_PREFIX + toBase64Url(base64));
}

/**
 * Decrypt an encrypted memo (ECIES).
 *
 * @param recipientX25519Priv - Recipient's X25519 private key (32 bytes, clamped)
 * @param memo - Encrypted memo string with v7m_ or v7m: prefix
 * @returns Decrypted plaintext, or null if decryption fails
 */
export function unpackEncryptedMemo(
	recipientX25519Priv: Uint8Array,
	memo: string
): string | null {
	let payloadBytes: Uint8Array;

	try {
		if (memo.startsWith(MEMO_PREFIX)) {
			const payloadB64Url = memo.slice(MEMO_PREFIX.length);
			const payloadB64 = fromBase64Url(payloadB64Url);
			payloadBytes = base64ToBytes(payloadB64);
		} else if (memo.startsWith(LEGACY_PREFIX)) {
			const payloadB64 = memo.slice(LEGACY_PREFIX.length);
			payloadBytes = base64ToBytes(payloadB64);
		} else {
			return (null);
		}

		if (payloadBytes.length < EPHEMERAL_PUBKEY_LEN + NONCE_LEN + TAG_LEN) {
			return (null); // Too short
		}

		const ephemeralPub = payloadBytes.slice(0, EPHEMERAL_PUBKEY_LEN);
		const nonce = payloadBytes.slice(EPHEMERAL_PUBKEY_LEN, EPHEMERAL_PUBKEY_LEN + NONCE_LEN);
		const ciphertext = payloadBytes.slice(EPHEMERAL_PUBKEY_LEN + NONCE_LEN);

		// ECDH: recipient priv + ephemeral pub
		const sharedSecret = x25519.getSharedSecret(recipientX25519Priv, ephemeralPub);

		// KDF
		const symmetricKey = hkdf(sha256, sharedSecret, new Uint8Array(0), KDF_INFO, 32);

		// Decrypt
		const plaintextBytes = xchacha20poly1305(symmetricKey, nonce).decrypt(ciphertext);

		return (new TextDecoder().decode(plaintextBytes));
	} catch {
		return (null);
	}
}

/**
 * Check if a memo is an encrypted v7m message
 */
export function isEncryptedMemo(memo: string): boolean {
	return (memo.startsWith(MEMO_PREFIX) || memo.startsWith(LEGACY_PREFIX));
}

/**
 * Get the memo prefix used for encrypted messages
 */
export const ENCRYPTED_MEMO_PREFIX = MEMO_PREFIX;
