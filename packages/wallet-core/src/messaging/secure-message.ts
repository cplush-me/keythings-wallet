import { lib } from '@keetanetwork/keetanet-client';
import EncryptedContainer from '@keetanetwork/anchor/lib/encrypted-container';
import { base64 } from '@scure/base';

// Compact V5 Secure Message
// Strategy: Encrypt-then-MAC (via EncryptedContainer AEAD)
// Authentication: Relies on L1 Transaction Signature + Sender Binding in Payload.
// Payload: Type(1) + EncryptedContainer.
// Inner Payload: Timestamp(8) + SenderPubLen(1) + SenderPub(N) + Plaintext.

const PREFIX_BYTES = new Uint8Array([0x76, 0x35, 0x6d]); // 'v5m'

export interface PackSecureMessageInput {
	plaintext: string;
	chainId: string;
	timestamp?: number;

	// Sender Identity (to bind inside payload)
	senderPublicKey: Uint8Array;

	// Recipient (for Encryption)
	recipientPublicKey: Uint8Array;
}

export interface UnpackSecureMessageInput {
	blob: string; // Base64

	// Recipient Unlocked Account (to decrypt)
	unlockedAccount: InstanceType<typeof lib.Account>;

	// Expected Context
	chainId: string;
	txBlockTime?: number;

	// Expected Sender (Bound to L1 Transaction)
	senderPublicKey: Uint8Array;
}

export interface UnpackSecureMessageResult {
	plaintext: string;
	timestamp: number;
}

export async function packSecureMessage(input: PackSecureMessageInput): Promise<string> {
	const timestamp = BigInt(input.timestamp ?? Date.now());
	const plaintextBytes = new TextEncoder().encode(input.plaintext);
	const senderPub = input.senderPublicKey;

	// Construct Inner Payload: Timestamp(8) + SenderLen(1) + Sender(N) + Plaintext
	const innerLen = 8 + 1 + senderPub.length + plaintextBytes.length;
	const innerBuffer = new Uint8Array(innerLen);
	const view = new DataView(innerBuffer.buffer);

	let offset = 0;
	view.setBigUint64(offset, timestamp, false); // BigEndian
	offset += 8;

	innerBuffer[offset] = senderPub.length;
	offset++;

	innerBuffer.set(senderPub, offset);
	offset += senderPub.length;

	innerBuffer.set(plaintextBytes, offset);

	// Create Encrypted Container
	// Use factory based on key length
	let recipientAccount: InstanceType<typeof lib.Account>;
	if (input.recipientPublicKey.length === 32) {
		const buf = new Uint8Array(input.recipientPublicKey).buffer;
		recipientAccount = lib.Account.fromED25519PublicKey(buf);
	} else if (input.recipientPublicKey.length === 33) {
		const buf = new Uint8Array(input.recipientPublicKey).buffer;
		recipientAccount = lib.Account.fromECDSASECP256K1PublicKey(buf);
	} else {
		throw (new Error('Unsupported recipient public key length: ' + input.recipientPublicKey.length));
	}

	const container = EncryptedContainer.fromPlaintext(innerBuffer.buffer, [recipientAccount]);
	const containerBlob = new Uint8Array(await container.getEncodedBuffer());

	// Pack Final: Prefix + ContainerBlob
	const finalBytes = new Uint8Array(PREFIX_BYTES.length + containerBlob.length);
	finalBytes.set(PREFIX_BYTES, 0);
	finalBytes.set(containerBlob, PREFIX_BYTES.length);

	return (base64.encode(finalBytes));
}

export async function unpackSecureMessage(input: UnpackSecureMessageInput): Promise<UnpackSecureMessageResult> {
	const rawBytes = base64.decode(input.blob);

	// Check Prefix
	if (rawBytes.length < PREFIX_BYTES.length) {
		throw (new Error('Invalid message length'));
	}
	const prefix = rawBytes.slice(0, PREFIX_BYTES.length);
	if (!prefix.every((b, i) => b === PREFIX_BYTES[i])) {
		throw (new Error('Invalid SecureMessage prefix'));
	}

	// Extract Container Blob
	const containerBlob = rawBytes.slice(PREFIX_BYTES.length);

	// Decrypt
	const container = EncryptedContainer.fromEncryptedBuffer(containerBlob.buffer, [input.unlockedAccount]);
	const plaintextBuffer = await container.getPlaintext(); // ArrayBuffer
	const innerBytes = new Uint8Array(plaintextBuffer);
	const view = new DataView(innerBytes.buffer, innerBytes.byteOffset, innerBytes.byteLength);

	if (innerBytes.length < 9) { // 8 + 1
		throw (new Error('Invalid inner payload length'));
	}

	let offset = 0;
	const timestamp = Number(view.getBigUint64(offset, false));
	offset += 8;

	const senderLen = innerBytes[offset];
	offset++;

	if (innerBytes.length < offset + senderLen) {
		throw (new Error('Truncated inner sender key'));
	}
	const boundSenderPub = innerBytes.slice(offset, offset + senderLen);
	offset += senderLen;

	// Verify Sender Binding
	// Compare boundSenderPub with input.senderPublicKey (L1)
	if (boundSenderPub.length !== input.senderPublicKey.length) {
		throw (new Error('Sender Identity Mismatch (Length)'));
	}
	for (let i = 0; i < boundSenderPub.length; i++) {
		if (boundSenderPub[i] !== input.senderPublicKey[i]) {
			throw (new Error('Sender Identity Mismatch (Relay Attack Detected)'));
		}
	}

	const plaintext = new TextDecoder().decode(innerBytes.slice(offset));

	// Timestamp Check
	if (input.txBlockTime) {
		if (Math.abs(timestamp - input.txBlockTime) > 300_000) { // 5 mins
			throw (new Error('Message expired (Replay check)'));
		}
	}

	return ({
		plaintext,
		timestamp
	});
}
