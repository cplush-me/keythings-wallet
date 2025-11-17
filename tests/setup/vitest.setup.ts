import '@testing-library/jest-dom/vitest';
import 'whatwg-fetch';
import { TextDecoder, TextEncoder } from 'util';
import { vi } from 'vitest';

// vi is already declared globally by vitest

declare global {
  // eslint-disable-next-line no-var -- Bun runtime available in tests when running under Bun
  var Bun:
    | {
        write(path: string, data: string): Promise<unknown>;
      }
    | undefined;
}

// Make vi available globally
type GlobalWithVi = typeof globalThis & { vi: typeof vi };
(globalThis as GlobalWithVi).vi = vi;

// Polyfill for crypto operations that might be missing in Node.js
import { webcrypto } from 'crypto';
import { sha3_256 } from '@noble/hashes/sha3.js';

// Ensure crypto is available globally
if (!globalThis.crypto) {
  globalThis.crypto = webcrypto as Crypto;
}

// Add sha3-256 support to crypto.subtle
if (globalThis.crypto && globalThis.crypto.subtle) {
  const subtle = globalThis.crypto.subtle as SubtleCrypto & { digest: SubtleCrypto['digest'] };
  const originalDigest = subtle.digest.bind(subtle);
  subtle.digest = function(algorithm: string | Algorithm, data: BufferSource) {
    const algorithmName = typeof algorithm === 'string' ? algorithm : algorithm.name;
    if (typeof algorithmName === 'string' && algorithmName.toLowerCase() === 'sha3-256') {
      // Use @noble/hashes for sha3-256
      const dataArray = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer);
      const hash = sha3_256.create().update(dataArray).digest();
      return Promise.resolve(hash.buffer);
    }
    // Fall back to original digest for other algorithms
    return originalDigest(algorithm, data);
  } as SubtleCrypto['digest'];
}

if (typeof globalThis.atob === 'undefined') {
  globalThis.atob = (data: string): string => Buffer.from(data, 'base64').toString('binary');
}

if (typeof globalThis.btoa === 'undefined') {
  globalThis.btoa = (data: string): string => Buffer.from(data, 'binary').toString('base64');
}

if (typeof globalThis.TextEncoder === 'undefined') {
  globalThis.TextEncoder = TextEncoder as typeof globalThis.TextEncoder;
}

if (typeof globalThis.TextDecoder === 'undefined') {
  globalThis.TextDecoder = TextDecoder as typeof globalThis.TextDecoder;
}
