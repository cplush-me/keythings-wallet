/**
 * Cryptographic utilities for secure on-chain messaging
 * Uses @noble/curves and @noble/ciphers for X25519 key exchange + XChaCha20-Poly1305 encryption
 */

// We import from secondary entrypoints to keep bundle size optimized if possible,
// though noble packages are generally tree-shakeable.
import { x25519 } from '@noble/curves/ed25519.js';
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { base64 } from '@scure/base';

type X25519Api = typeof x25519;
type XChaCha20Poly1305Factory = typeof xchacha20poly1305;
type HashFn = typeof sha256;
type Sha512Fn = typeof sha512;
type HkdfFn = typeof hkdf;

const x25519Api: X25519Api = x25519;
const xchacha20poly1305Factory: XChaCha20Poly1305Factory = xchacha20poly1305;
const sha256Fn: HashFn = sha256;
const sha512Fn: Sha512Fn = sha512;
const hkdfFn: HkdfFn = hkdf;

// Polyfill randomBytes using Web Crypto API
function randomBytes(length: number): Uint8Array {
	const out = new Uint8Array(length);
	crypto.getRandomValues(out);
	return (out);
}

// Constants
const KDF_SALT = new Uint8Array(0); // Empty salt for HKDF
const KDF_INFO = new TextEncoder().encode('keythings-messaging-v1');

/**
 * Convert an Ed25519 private key (signing) to X25519 private key (encryption)
 *
 * Note: Keythings uses Ed25519 for signing. To enable encryption without managing
 * a separate keypair, we mathematically convert the signing key to an encryption key.
 *
 * @param ed25519PrivateKey - 32-byte Ed25519 private key
 */
export function convertEd25519PrivateKeyToX25519(ed25519PrivateKey: Uint8Array): Uint8Array {
	const digest = sha512Fn(ed25519PrivateKey);
	const p = digest.slice(0, 32);
	p[0] &= 248;
	p[31] &= 127;
	p[31] |= 64;
	return (p);
}

/**
 * Convert an Ed25519 public key to X25519 public key
 *
 * Uses the birational equivalence between Ed25519 (Edwards curve) and X25519 (Montgomery curve):
 * u = (1 + y) / (1 - y) mod p
 *
 * @param ed25519PublicKey - 32-byte Ed25519 public key (y-coordinate encoded)
 */
export function convertEd25519PublicKeyToX25519(ed25519PublicKey: Uint8Array): Uint8Array {
	// Ed25519 prime: p = 2^255 - 19
	const P = BigInt('0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffed');

	// Decode the y-coordinate from the Ed25519 public key
	// Ed25519 keys are 32 bytes, little-endian y-coordinate with x sign in MSB
	const bytes = new Uint8Array(ed25519PublicKey);
	bytes[31] &= 0x7f; // Clear the sign bit

	// Convert to BigInt (little-endian)
	let y = 0n;
	for (let i = 0; i < 32; i++) {
		y += BigInt(bytes[i]) << BigInt(i * 8);
	}

	// Apply the birational map: u = (1 + y) / (1 - y) mod p
	const one = 1n;

	// Modular inversion using Fermat's little theorem: a^(-1) = a^(p-2) mod p
	const modPow = (base: bigint, exp: bigint, mod: bigint): bigint => {
		let result = 1n;
		base = base % mod;
		while (exp > 0) {
			if (exp % 2n === 1n) {
				result = (result * base) % mod;
			}
			exp = exp / 2n;
			base = (base * base) % mod;
		}
		return (result);
	};

	const modInverse = (a: bigint, p: bigint): bigint => {
		// Handle negative numbers
		const normalized = ((a % p) + p) % p;
		return (modPow(normalized, p - 2n, p));
	};

	// u = (1 + y) * (1 - y)^(-1) mod p
	const numerator = (one + y) % P;
	const denominator = ((one - y) % P + P) % P; // Ensure positive
	const denominatorInv = modInverse(denominator, P);
	const u = (numerator * denominatorInv) % P;

	// Convert u to 32-byte little-endian output
	const result = new Uint8Array(32);
	let uVal = u;
	for (let i = 0; i < 32; i++) {
		result[i] = Number(uVal & 0xffn);
		uVal = uVal >> 8n;
	}

	return (result);
}

/**
 * Derive the shared symmetric key between sender and recipient
 */
export function deriveSharedKey(myPrivateKey: Uint8Array, theirPublicKey: Uint8Array): Uint8Array {
	// 1. Convert my private key (which might be Ed25519 seed) to a dedicated X25519 private scalar
	const myX25519Private = convertEd25519PrivateKeyToX25519(myPrivateKey);

	// 2. Convert their public key (Ed25519) to X25519
	// Note: We assume the input is an Ed25519 public key (standard address format)
	const theirX25519Public = convertEd25519PublicKeyToX25519(theirPublicKey);

	// 3. Perform ECDH
	const sharedSecret = x25519Api.getSharedSecret(myX25519Private, theirX25519Public);

	// 4. KDF to get the final symmetric key
	return (hkdfFn(sha256Fn, sharedSecret, KDF_SALT, KDF_INFO, 32));
}

/**
 * Encrypt a text message for a specific recipient
 */
export interface EncryptionResult {
	nonce: string; // Base64
	ciphertext: string; // Base64
}

/**
 * @deprecated Legacy unauthenticated encryption. Use packEnvelopeV4 for authenticated messaging.
 */
export function encryptMessage(
	senderPrivateKey: Uint8Array,
	recipientPublicKey: Uint8Array,
	plaintext: string
): EncryptionResult {
	const symmetricKey = deriveSharedKey(senderPrivateKey, recipientPublicKey);
	const nonce = randomBytes(24); // XChaCha20 needs 24-byte nonce
	const contentBytes = new TextEncoder().encode(plaintext);

	const ciphertext = xchacha20poly1305Factory(symmetricKey, nonce).encrypt(contentBytes);

	return ({
		nonce: base64.encode(nonce),
		ciphertext: base64.encode(ciphertext)
	});
}

/**
 * Decrypt a message from a sender
 */
/**
 * @deprecated Legacy unauthenticated decryption. Use unpackEnvelopeV4 for authenticated messaging.
 */
export function decryptMessage(
	recipientPrivateKey: Uint8Array,
	senderPublicKey: Uint8Array,
	nonceBase64: string,
	ciphertextBase64: string
): string | null {
	try {
		const symmetricKey = deriveSharedKey(recipientPrivateKey, senderPublicKey);
		const nonce = base64.decode(nonceBase64);
		const ciphertext = base64.decode(ciphertextBase64);

		const plaintextBytes = xchacha20poly1305Factory(symmetricKey, nonce).decrypt(ciphertext);
		return (new TextDecoder().decode(plaintextBytes));
	} catch {
		// Decryption failed (wrong key, tampered message, etc.)
		return (null);
	}
}
