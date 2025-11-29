let cachedCrypto: Crypto | null = null;

function resolveCrypto(): Crypto {
  if (cachedCrypto) {
    return(cachedCrypto);
  }

  if (typeof globalThis !== 'undefined' && typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    cachedCrypto = globalThis.crypto;
    return(cachedCrypto);
  }

  throw(new Error('Secure random number generation is not available in this environment'));
}

export function generateSecureRandomBytes(length: number): Uint8Array {
  if (!Number.isFinite(length) || length <= 0) {
    throw(new Error('Byte length must be a positive finite number'));
  }

  const cryptoObj = resolveCrypto();
  const buffer = new Uint8Array(length);
  cryptoObj.getRandomValues(buffer);
  return(buffer);
}

export function generateSecureRandomHex(byteLength: number): string {
  const bytes = generateSecureRandomBytes(byteLength);
  return(Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join(''));
}

const BASE36_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

export function generateSecureRandomString(length: number, alphabet: string = BASE36_ALPHABET): string {
  if (!Number.isFinite(length) || length <= 0) {
    throw(new Error('String length must be a positive finite number'));
  }

  if (alphabet.length === 0) {
    throw(new Error('Alphabet must not be empty'));
  }

  const bytes = generateSecureRandomBytes(length);
  const chars: string[] = [];
  for (const byte of bytes) {
    const index = byte % alphabet.length;
    chars.push(alphabet.charAt(index));
  }
  return(chars.join(''));
}

export function generateSecureIdentifier(prefix: string, byteLength: number = 16): string {
  const hex = generateSecureRandomHex(byteLength);
  return(prefix ? `${prefix}-${hex}` : hex);
}

export function shouldSample(probability: number): boolean {
  if (!(probability >= 0 && probability <= 1)) {
    throw(new Error('Probability must be between 0 and 1 inclusive'));
  }

  if (probability === 0) {
    return(false);
  }
  if (probability === 1) {
    return(true);
  }

  const threshold = Math.round(probability * 256);
  if (threshold <= 0) {
    return(false);
  }

  const sample = generateSecureRandomBytes(1)[0];
  return(sample < threshold);
}

export function generateSecureUppercaseString(length: number): string {
  const alphabet = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return(generateSecureRandomString(length, alphabet));
}
