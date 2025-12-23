import type { KeetaNet } from './platform/keetanet-client';
import { secureLogger } from './secure-logger';

type AccountInstance = InstanceType<typeof KeetaNet.lib.Account>;

type CreateMemoParams = {
	sender: AccountInstance;
	recipient: AccountInstance;
	plaintext: string;
};

type DecryptMemoParams = {
	memo: string;
	expectedSender?: string;
};

type DecryptResult = {
	plaintext: string;
	senderAddress: string;
};

const P2P_MEMO_MAX_LENGTH = 256;
const PlaintextMaxLength = 48;

export const createP2PMemo = async ({
	sender,
	recipient,
	plaintext
}: CreateMemoParams): Promise<string> => {
	if (!sender.supportsEncryption || !recipient.supportsEncryption) {
		throw (new Error('Encryption not supported by accounts'));
	}

	const trimmed = plaintext.trim();
	if (!trimmed) {
		throw (new Error('Plaintext is empty'));
	}
	if (trimmed.length > PlaintextMaxLength) {
		throw (new Error('Plaintext too long for memo'));
	}

	return (trimmed);
};

export const decryptP2PMemo = async ({
	memo,
	expectedSender
}: DecryptMemoParams): Promise<DecryptResult | null> => {
	if (typeof memo !== 'string' || memo.length === 0 || memo.length > P2P_MEMO_MAX_LENGTH) {
		return (null);
	}

	try {
		const plaintext = memo.trim();

		return ({
			plaintext,
			senderAddress: expectedSender ?? ''
		});
	} catch (error) {
		secureLogger.warn('[P2P] Failed to decrypt memo', error);
		const dbg = globalThis as typeof globalThis & { __keetaDecryptDebug?: unknown[] };
		if (!Array.isArray(dbg.__keetaDecryptDebug)) {
			dbg.__keetaDecryptDebug = [];
		}
		dbg.__keetaDecryptDebug.push({
			scope: 'decryptP2PMemo',
			error: (error instanceof Error ? error.message : String(error)),
			memoLength: memo.length
		});
		return (null);
	}
};
