import * as KeetaNet from '@keetanetwork/keetanet-client';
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
export function normalizeAccountPublicKey(value: unknown): string | null {
  if (!value && value !== '') {
    return(null);
  }

  if (value === undefined || value === null) {
    return(null);
  }

  const { Account } = KeetaNet.lib;
  type ToPublicKeyStringParameter = Parameters<(typeof Account)['toPublicKeyString']>[0];

  try {
    const resolved = Account.toPublicKeyString(
      value as ToPublicKeyStringParameter
    );
    if (typeof resolved === 'string') {
      const trimmed = resolved.trim();
      return(trimmed.length > 0 ? trimmed : null);
    }
    if (resolved === null || resolved === undefined) {
      return(null);
    }
  } catch {
    // Ignore and fall through to structural checks below.
  }

  if (isObject(value) && 'publicKeyString' in value) {
    return(normalizeAccountPublicKey(value.publicKeyString));
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    return(trimmed.length > 0 ? trimmed : null);
  }

  if (typeof value === 'object' || typeof value === 'function') {
    const candidate = value?.toString?.();
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      return(trimmed.length > 0 ? trimmed : null);
    }
  }

  return(null);
}

export function assertAccountPublicKey(value: unknown, errorMessage?: string): string {
  const normalised = normalizeAccountPublicKey(value);
  if (normalised) {
    return(normalised);
  }
  throw(new Error(errorMessage ?? 'Unable to derive account public key string'));
}

export function isAccountPublicKey(value: unknown): value is string {
  return(normalizeAccountPublicKey(value) !== null);
}
