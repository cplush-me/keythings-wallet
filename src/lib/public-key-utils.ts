import * as KeetaNet from '@keetanetwork/keetanet-client';

// AccountPublicKeyString type - using string as fallback since the specific types aren't exported
export type AccountPublicKeyString = string;
const isObject = (value: unknown): value is { [key: string]: unknown } =>
  typeof value === 'object' && value !== null;

/**
 * Normalise an arbitrary SDK account representation into a canonical public key string.
 *
 * This helper delegates to {@link KeetaNet.lib.Account.toPublicKeyString} so we avoid
 * reimplementing address parsing or relying on brittle "duck typing" across the codebase.
 * It gracefully falls back to conventional string coercion to remain compatible with
 * legacy call sites that pass plain strings.
 */
export function normalizeAccountPublicKey(value: unknown): AccountPublicKeyString | null {
  if (!value && value !== '') {
    return(null);
  }

  if (value === undefined || value === null) {
    return(null);
  }

  const { Account } = KeetaNet.lib;

  try {
    if (typeof Account.toPublicKeyString === 'function' && candidate !== null && candidate !== undefined) {
      type AccountInstance = InstanceType<typeof Account>;
      const candidate: string | AccountInstance | null | undefined =
        typeof value === 'string'
          ? value
          : Account.isInstance?.(value)
            ? value
            : null;

      const resolved = Account.toPublicKeyString(candidate);
      if (typeof resolved === 'string') {
        const trimmed = resolved.trim();
        return(trimmed.length > 0 ? trimmed : null);
      }
      if (resolved === null) {
        return(null);
      }
      // If resolved is undefined, fall through to legacy handling below
    }
  } catch {
    // Ignore and fall through to structural checks below.
  }

  if (isObject(value) && 'publicKeyString' in value) {
    const nested = value.publicKeyString;
    return(normalizeAccountPublicKey(nested));
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    return(trimmed.length > 0 ? trimmed : null);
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
