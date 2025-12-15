import {
	assertAccountPublicKey as assertAccountPublicKeyCore,
	normalizeAccountPublicKey as normalizeAccountPublicKeyCore,
	isAccountPublicKey as isAccountPublicKeyCore,
	type AccountPublicKeyString
} from '@keetanetwork/wallet-core';

/**
 * Normalise an arbitrary SDK account representation into a canonical public key string.
 *
 * This helper delegates to {@link KeetaNet.lib.Account.toPublicKeyString} so we avoid
 * reimplementing address parsing or relying on brittle "duck typing" across the codebase.
 * It gracefully falls back to conventional string coercion to remain compatible with
 * legacy call sites that pass plain strings.
 */
export function normalizeAccountPublicKey(value: unknown): AccountPublicKeyString | null {
	return(normalizeAccountPublicKeyCore(value));
}

export function assertAccountPublicKey(value: unknown, errorMessage?: string): AccountPublicKeyString {
	return(assertAccountPublicKeyCore(value, errorMessage));
}

export function isAccountPublicKey(value: unknown): value is AccountPublicKeyString {
	return(isAccountPublicKeyCore(value));
}
