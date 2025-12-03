export const BIP39_ENTROPY_BYTE_LENGTHS: readonly [16, 20, 24, 28, 32] = [16, 20, 24, 28, 32];

export type Bip39EntropyByteLength = (typeof BIP39_ENTROPY_BYTE_LENGTHS)[number];

export function isValidBip39EntropyLength(value: number): value is Bip39EntropyByteLength {
	return(BIP39_ENTROPY_BYTE_LENGTHS.some((allowed) => allowed === value));
}

export function assertValidBip39Entropy(entropy: Uint8Array): asserts entropy is Uint8Array & { length: Bip39EntropyByteLength } {
	if (!isValidBip39EntropyLength(entropy.length)) {
		const allowed = BIP39_ENTROPY_BYTE_LENGTHS.join(', ');
		throw(new Error(`Invalid BIP39 entropy length: ${entropy.length} bytes (expected one of ${allowed})`));
	}
}
