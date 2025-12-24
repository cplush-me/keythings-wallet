import type { KeetaNet } from './platform/keetanet-client';
import { packEncryptedMemo } from './messaging-crypto';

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

// Max plaintext length for unencrypted memos (SDK limit is ~148 bytes)
const PlaintextMaxLength = 148;

// Max plaintext length for encrypted memos (~44 bytes to stay under 150 byte memo limit)
const EncryptedPlaintextMaxLength = 44;

export const createP2PMemo = async ({
	plaintext,
	recipientX25519Pub
}: CreateMemoParams): Promise<string> => {
	const trimmed = plaintext.trim();
	if (!trimmed) {
		throw (new Error('Plaintext is empty'));
	}

	// If recipient X25519 key is provided, encrypt the memo
	if (recipientX25519Pub && recipientX25519Pub.length === 32) {
		if (trimmed.length > EncryptedPlaintextMaxLength) {
			throw (new Error(`Message too long for encryption (max ${EncryptedPlaintextMaxLength} chars)`));
		}
		return (packEncryptedMemo(recipientX25519Pub, trimmed));
	}

	// Fallback: send plaintext (no encryption)
	if (trimmed.length > PlaintextMaxLength) {
		throw (new Error(`Message too long (max ${PlaintextMaxLength} chars)`));
	}

	return (trimmed);
};

/**
 * Maximum plaintext length for encrypted memos
 */
export const ENCRYPTED_MEMO_MAX_PLAINTEXT = EncryptedPlaintextMaxLength;

/**
 * Maximum plaintext length for unencrypted memos
 */
export const PLAINTEXT_MEMO_MAX_LENGTH = PlaintextMaxLength;
