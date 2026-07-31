import type { KeetaNet } from './platform/keetanet-client';
import { packEncryptedMemo } from '~/features/messaging/model/messaging-crypto';

type AccountInstance = InstanceType<typeof KeetaNet.lib.Account>;

type CreateMemoParams = {
	sender: AccountInstance;
	recipient: AccountInstance;
	plaintext: string;
	/**
	 * Recipient's X25519 public key for ECIES encryption (32 bytes).
	 * If not provided, the message will be sent in PLAINTEXT.
	 */
	recipientX25519Pub?: Uint8Array;
};

/**
 * The chain caps a block operation's `external` field at 1024 characters and
 * restricts it to `/^[-_A-Za-z0-9+/= ]+$/` (the SDK's
 * baseValidationConfig.blockOperations.external, identical on every network).
 *
 * An encrypted memo spends that budget on `v7m_` plus base64url of
 * (32-byte ephemeral key + 24-byte nonce + ciphertext + 16-byte tag), so the
 * ceiling works out to exactly 693 plaintext bytes. We stop short of it to
 * leave room for the envelope changing shape.
 *
 * The previous value here was 44, with a comment citing a "150 byte memo
 * limit" that does not exist — 44 bytes already produces a 159-character
 * memo, so the constant contradicted its own stated rule.
 */
const EncryptedPlaintextMaxBytes = 600;

/**
 * Unencrypted memos travel as-is, so they must themselves satisfy the
 * `external` character class above. That class has no punctuation and no
 * non-ASCII, meaning a plaintext "Hey, how are you?" would be rejected by
 * chain validation. Nothing reaches this path today — the composer refuses to
 * send until the recipient has published an encryption key — and anyone
 * re-enabling it needs to encode the text, not just widen this number.
 */
const PlaintextMaxBytes = 148;

const utf8Length = (value: string): number => (new TextEncoder().encode(value).length);

export const createP2PMemo = async ({
	plaintext,
	recipientX25519Pub
}: CreateMemoParams): Promise<string> => {
	const trimmed = plaintext.trim();
	if (!trimmed) {
		throw (new Error('Plaintext is empty'));
	}

	// Budgets are in bytes, not characters: the memo carries UTF-8, so one
	// emoji costs four. Measuring length in characters would let a short but
	// multi-byte message build a memo the chain refuses.
	const byteLength = utf8Length(trimmed);

	// If recipient X25519 key is provided, encrypt the memo
	if (recipientX25519Pub?.length === 32) {
		if (byteLength > EncryptedPlaintextMaxBytes) {
			throw (new Error(`Message too long for encryption (max ${EncryptedPlaintextMaxBytes} bytes)`));
		}
		return (packEncryptedMemo(recipientX25519Pub, trimmed));
	}

	// Fallback: send plaintext (no encryption)
	if (byteLength > PlaintextMaxBytes) {
		throw (new Error(`Message too long (max ${PlaintextMaxBytes} bytes)`));
	}

	return (trimmed);
};

/**
 * Maximum message size, in UTF-8 bytes, for encrypted memos.
 */
export const ENCRYPTED_MEMO_MAX_PLAINTEXT = EncryptedPlaintextMaxBytes;

/**
 * Maximum message size, in UTF-8 bytes, for unencrypted memos.
 */
export const PLAINTEXT_MEMO_MAX_LENGTH = PlaintextMaxBytes;

/**
 * The chain's own ceiling on an `external` field, exported so tests can prove
 * the encrypted budget above still fits inside it.
 */
export const CHAIN_EXTERNAL_MAX_LENGTH = 1024;

/** The character class the chain accepts in an `external` field. */
export const CHAIN_EXTERNAL_PATTERN = /^[-_A-Za-z0-9+/= ]+$/;
