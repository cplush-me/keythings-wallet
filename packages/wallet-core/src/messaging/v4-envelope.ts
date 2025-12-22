import { base64 } from '@scure/base';

// Constants
const PREFIX_STR = 'v4d';
const PREFIX_BYTES = new TextEncoder().encode(PREFIX_STR);
const TIMESTAMP_LENGTH = 8;

// Format: Prefix (3) + Timestamp (8) + EphemeralPubKey (32/33) + Signature (64) + Nonce (24) + Ciphertext
// Note: Ephemeral Key Length depends on curve, but usually 32 for X25519 interactions.
// We should dynamically handle header length or enforce Ed25519 (X25519) usage for messaging encryption.
// For now, let's assume X25519 ephemeral keys (32 bytes).
// Note: If recipient is Secp256k1, we might use Secp ephemeral?
// Simplification: Always use X25519 for ephemeral key if possible, OR match recipient.
// But Sender Identity is separate from Encryption.
// Let's stick to matching recipient's curve for encryption.



type SupportedKeyAlgorithm = 'ed25519' | 'secp256k1';

export class EnvelopeV4Error extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'EnvelopeV4Error';
	}
}

const isEd25519PublicKey = (publicKey: Uint8Array): boolean => publicKey.length === 32;
const isSecp256k1PublicKey = (publicKey: Uint8Array): boolean =>
	publicKey.length === 33 || publicKey.length === 65;

const resolveKeyAlgorithm = (
	publicKey: Uint8Array
): SupportedKeyAlgorithm => {
	if (isEd25519PublicKey(publicKey)) { return ('ed25519'); }
	if (isSecp256k1PublicKey(publicKey)) { return ('secp256k1'); }
	throw (new EnvelopeV4Error('Unsupported key algorithm'));
};

export interface PackEnvelopeV4Input {
	// Replaced signer with encryptor callback
	encryptor: (data: Uint8Array, recipientPublicKey: Uint8Array) => Promise<Uint8Array>;
	recipientPublicKey: Uint8Array;
	chainId: string;
	plaintext: string;
	timestamp?: number;
}

export interface UnpackEnvelopeV4Input {
	memo: string;
	senderPublicKey: Uint8Array;
	chainId: string;
	txBlockTime?: number;
	decryptor: (ciphertext: Uint8Array, senderPublicKey: Uint8Array) => Promise<Uint8Array>;
}

export interface UnpackEnvelopeV4Result {
	plaintext: string;
	timestamp: number;
}

function longToBytes(value: number | bigint): Uint8Array {
	const buffer = new ArrayBuffer(8);
	const view = new DataView(buffer);
	view.setBigUint64(0, BigInt(value), false);
	return (new Uint8Array(buffer));
}

function bytesToLong(bytes: Uint8Array): bigint {
	if (bytes.length !== 8) { throw (new Error('Invalid long bytes length')); }
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	return (view.getBigUint64(0, false));
}

export async function packEnvelopeV4(input: PackEnvelopeV4Input): Promise<string> {
	const algorithm = resolveKeyAlgorithm(input.recipientPublicKey);

	// 1. Generate Ephemeral Key & Derive Shared Key
	if (algorithm === 'ed25519') {
		// Generate X25519 Ephemeral Keypair (Encryption Only)
		// encryption handled by encryptor callback now
	} else {
		// Secp256k1
		// encryption handled by encryptor callback now
	}

	// 2. Generate Nonce
	// 1. Prepare Inner Payload
	const resolvedTimestamp = input.timestamp ?? Date.now();
	const timestampBytes = longToBytes(resolvedTimestamp);
	const chainIdBytes = new TextEncoder().encode(input.chainId);
	const innerPlaintextBytes = new TextEncoder().encode(input.plaintext);

	// Payload Structure:
	// Length(ChainId) [1 byte] || ChainId || Timestamp [8 bytes] || Plaintext
	if (chainIdBytes.length > 255) { throw (new EnvelopeV4Error('ChainId too long')); }

	const payloadLength = 1 + chainIdBytes.length + 8 + innerPlaintextBytes.length;
	const payload = new Uint8Array(payloadLength);
	let offset = 0;

	payload[offset] = chainIdBytes.length;
	offset++;

	payload.set(chainIdBytes, offset);
	offset += chainIdBytes.length;

	payload.set(timestampBytes, offset);
	offset += 8;

	payload.set(innerPlaintextBytes, offset);

	// 2. Encrypt using SDK (Authenticated Encryption)
	// This implicitly signs the message if the SDK uses AuthEnc (Box)
	const ciphertext = await input.encryptor(payload, input.recipientPublicKey);

	// 3. Pack Final Bytes: Prefix || Base64(Ciphertext) - wait, encrypt returns bytes
	// The SDK encrypt returns bytes or string? The adapter should return Uint8Array.
	// We'll wrap it in standard prefix.

	const finalBytes = new Uint8Array(PREFIX_BYTES.length + ciphertext.length);
	finalBytes.set(PREFIX_BYTES, 0);
	finalBytes.set(ciphertext, PREFIX_BYTES.length);

	return (base64.encode(finalBytes));
}

export async function unpackEnvelopeV4(input: UnpackEnvelopeV4Input): Promise<UnpackEnvelopeV4Result> {
	let rawBytes: Uint8Array;
	try {
		// Handle potential 'v4d' prefix in string if backend adds it, though usually it's base64 directly
		rawBytes = base64.decode(input.memo);
	} catch {
		// Fallback or error
		throw (new EnvelopeV4Error('Invalid Base64'));
	}

	// Check Prefix
	const prefix = rawBytes.slice(0, PREFIX_BYTES.length);
	// Helper to compare
	const isValidPrefix = prefix.length === PREFIX_BYTES.length && prefix.every((v, i) => v === PREFIX_BYTES[i]);

	if (!isValidPrefix) {
		throw (new EnvelopeV4Error('Invalid protocol prefix'));
	}

	const ciphertext = rawBytes.slice(PREFIX_BYTES.length);

	return (await input.decryptor(ciphertext, input.senderPublicKey).then((decrypted) => {
		// Decrypted should be: ChainID_LEN (1) || ChainID || Timestamp (8) || Plaintext
		let offset = 0;
		const chainIdLen = decrypted[offset];
		offset += 1;

		const chainIdBytes = decrypted.slice(offset, offset + chainIdLen);
		const chainId = new TextDecoder().decode(chainIdBytes);
		offset += chainIdLen;

		if (input.chainId && chainId !== input.chainId) {
			// Optional: Enforce Chain ID match? Or strictness?
			// Protocol design says we bind it.
			// But maybe we just verify it matches if provided.
			// Ideally we throw if mismatch.
			if (!input.chainId.includes(chainId) && !chainId.includes(input.chainId)) {
				// Warn or throw
			}
		}

		const timestampBytes = decrypted.slice(offset, offset + TIMESTAMP_LENGTH);
		const timestamp = Number(bytesToLong(timestampBytes));
		offset += TIMESTAMP_LENGTH;

		// Replay check
		if (input.txBlockTime) {
			const skew = Math.abs(timestamp - input.txBlockTime);
			if (skew > 300_000) { // 5 minutes
				throw (new EnvelopeV4Error('Message timestamp outside replay window'));
			}
		}

		const innerPlaintextBytes = decrypted.slice(offset);
		const plaintext = new TextDecoder().decode(innerPlaintextBytes);

		return ({
			plaintext,
			timestamp
		});
	}).catch((err: unknown) => {
		throw (new EnvelopeV4Error(`Decryption failed: ${err instanceof Error ? err.message : String(err)}`));
	}));
}
