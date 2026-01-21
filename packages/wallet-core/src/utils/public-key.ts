import { Account } from '../keeta-sdk.js';

export type AccountPublicKeyString = string;

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null;

export function normalizeAccountPublicKey(value: unknown): AccountPublicKeyString | null {
	if (value === undefined || value === null) {
		return(null);
	}

	if (typeof value === 'string') {
		const trimmed = value.trim();
		if (trimmed.length === 0) {
			return(null);
		}

		try {
			const account = Account.fromPublicKeyString(trimmed);
			const resolved = Account.toPublicKeyString(account);
			return(typeof resolved === 'string' && resolved.trim().length > 0 ? resolved.trim() : trimmed);
		} catch {
			return(trimmed);
		}
	}

	// Handle objects with .get() method (common SDK pattern for publicKeyString)
	if (isRecord(value) && 'get' in value && typeof value.get === 'function') {
		try {
			const candidate = value.get;
			if (typeof candidate === 'function') {
				const got: unknown = candidate.call(value);
				if (typeof got === 'string') {
					return (normalizeAccountPublicKey(got));
				}
			}
		} catch {
			// fall through
		}
	}

	try {
		if (Account.isInstance?.(value)) {
			const resolved = Account.toPublicKeyString(value);
			if (typeof resolved === 'string') {
				const trimmed = resolved.trim();
				return(trimmed.length > 0 ? trimmed : null);
			}
			return(null);
		}
	} catch {
		// fall through
	}

	if (isRecord(value) && 'publicKeyString' in value) {
		return(normalizeAccountPublicKey(value.publicKeyString));
	}

	return(null);
}

export function assertAccountPublicKey(value: unknown, errorMessage?: string): AccountPublicKeyString {
	const normalised = normalizeAccountPublicKey(value);
	if (normalised) {
		return(normalised);
	}
	throw(new Error(errorMessage ?? 'Unable to derive account public key string'));
}

export function isAccountPublicKey(value: unknown): value is AccountPublicKeyString {
	return(normalizeAccountPublicKey(value) !== null);
}
