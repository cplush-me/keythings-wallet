import { validateMnemonic } from '@scure/bip39';
import { wordlist as english } from '@scure/bip39/wordlists/english.js';
import { hexStringToBytes, seedBytesToString } from '@keetanetwork/wallet-core';
import * as KeetaNet from '~/lib/platform/keetanet-client';

const normaliseMnemonic = (input: string): string => input.trim().toLowerCase().replace(/\s+/g, ' ');

const normaliseSeedString = (input: string): string => {
	const bytes = hexStringToBytes(input);
	return(seedBytesToString(bytes));
};

export type ParsedSecretInput = { bytes: Uint8Array; mnemonic?: string; seedHex: string };

export const parseSecretInput = async (input: string): Promise<ParsedSecretInput> => {
	const trimmed = input.trim();
	if (!trimmed) {
		throw(new Error('EMPTY'));
	}

	const compact = trimmed.replace(/\s+/g, '');
	const hexBody = compact.replace(/^0x/i, '');
	const isHexCandidate = hexBody.length > 0 && hexBody.length % 2 === 0 && /^[0-9a-fA-F]+$/.test(hexBody);

	if (isHexCandidate) {
		const bytes = hexStringToBytes(trimmed);
		const seedHex = seedBytesToString(bytes);
		return({ bytes, seedHex });
	}

	const collapsed = trimmed.replace(/\s+/g, ' ');
	const wordCount = collapsed.split(' ').length;

	if (wordCount >= 12) {
		const mnemonic = normaliseMnemonic(collapsed);
		if (!validateMnemonic(mnemonic, english)) {
			throw(new Error('INVALID_MNEMONIC'));
		}

		// Use Keeta SDK's native seedFromPassphrase instead of BIP39 mnemonicToEntropy
		try {
			const keetaSeed = await KeetaNet.lib.Account.seedFromPassphrase(mnemonic, { asString: true });
			const bytes = hexStringToBytes(keetaSeed);
			const seedHex = seedBytesToString(bytes);
			return({ bytes, mnemonic, seedHex });
		} catch (error) {
			// Handle Keeta SDK rejections
			// Some valid BIP39 mnemonics may not meet Keeta SDK's internal requirements
			// This includes weak entropy patterns (e.g., all zeros) and passphrase length issues
			if (error instanceof Error) {
				throw(new Error('INVALID_MNEMONIC'));
			}
			throw(error);
		}
	}

	const seedHex = normaliseSeedString(trimmed);
	const bytes = hexStringToBytes(seedHex);
	return({ bytes, seedHex });
};
