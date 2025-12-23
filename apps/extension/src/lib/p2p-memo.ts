import type { KeetaNet } from './platform/keetanet-client';

type AccountInstance = InstanceType<typeof KeetaNet.lib.Account>;

type CreateMemoParams = {
	sender: AccountInstance;
	recipient: AccountInstance;
	plaintext: string;
};

const PlaintextMaxLength = 148;

export const createP2PMemo = async ({
	sender,
	recipient,
	plaintext
}: CreateMemoParams): Promise<string> => {
	const trimmed = plaintext.trim();
	if (!trimmed) {
		throw (new Error('Plaintext is empty'));
	}
	if (trimmed.length > PlaintextMaxLength) {
		throw (new Error('Plaintext too long for memo'));
	}

	return (trimmed);
};
