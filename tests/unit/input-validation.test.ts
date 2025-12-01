import { describe, it, expect } from 'vitest';

import {
  MAX_MESSAGE_LENGTH,
  MAX_TX_DATA_LENGTH,
  MAX_SAFE_AMOUNT,
  MIN_SAFE_AMOUNT,
  parseAndValidateAmount,
  validateAmount,
  validateKeetaAddress,
  validateNonce,
  validateSignMessage,
  validateTransactionData,
} from '~/lib/input-validation';

const FUNDED_KEETA_ADDRESS =
  'keeta_aabnbni4wzpbxcsbdwffi3bsbtso4dftgwhixafwkgcwigvs6cwwznrb3qnmqxa';

describe('input-validation: validateAmount', () => {
  it('accepts zero and positive amounts within bounds', () => {
    expect(() => validateAmount(MIN_SAFE_AMOUNT)).not.toThrowError();
    expect(() => validateAmount(BigInt(1))).not.toThrowError();
    expect(() => validateAmount(MAX_SAFE_AMOUNT)).not.toThrowError();
  });

  it('rejects negative amounts', () => {
    expect(() => validateAmount(BigInt(-1))).toThrowError(/Amount cannot be negative/);
  });

  it('rejects amounts above MAX_SAFE_AMOUNT', () => {
    const aboveMax = MAX_SAFE_AMOUNT + BigInt(1);
    expect(() => validateAmount(aboveMax)).toThrowError(/Amount exceeds maximum safe value/);
  });
});

describe('input-validation: parseAndValidateAmount', () => {
  it('parses decimal amounts with the configured precision', () => {
    const result = parseAndValidateAmount('1.23', 2);
    expect(result).toBe(BigInt(123));
  });

  it('rejects empty amount strings', () => {
    expect(() => parseAndValidateAmount('', 9)).toThrowError(/Amount cannot be empty/);
  });

  it('rejects amounts with more fractional digits than supported decimals', () => {
    expect(() => parseAndValidateAmount('1.234', 2)).toThrowError(/more decimal places/);
  });

  it('rejects malformed numeric input', () => {
    expect(() => parseAndValidateAmount('not-a-number', 9)).toThrowError(/Failed to parse amount/);
  });

  it('rejects negative amount strings', () => {
    expect(() => parseAndValidateAmount('-1', 9)).toThrowError(/Failed to parse amount/);
  });
});

describe('input-validation: validateTransactionData', () => {
  it('accepts valid non-zero hex payloads', () => {
    expect(() => validateTransactionData('0xdeadbeef')).not.toThrowError();
    expect(() => validateTransactionData('deadbeef')).not.toThrowError();
  });

  it('rejects odd-length hex payloads', () => {
    expect(() => validateTransactionData('0xabc')).toThrowError(/must have an even length/);
  });

  it('rejects non-hex characters', () => {
    expect(() => validateTransactionData('0xzz')).toThrowError(/must be hex-encoded/);
  });

  it('rejects all-zero payloads', () => {
    expect(() => validateTransactionData('0x0000')).toThrowError(/cannot be entirely zeroed/);
  });

  it('rejects overly long data', () => {
    const tooLong = '0x' + 'aa'.repeat((MAX_TX_DATA_LENGTH / 2) + 1);
    expect(() => validateTransactionData(tooLong)).toThrowError(/too large/);
  });
});

describe('input-validation: validateKeetaAddress', () => {
  it('accepts a well-formed Keeta address', () => {
    expect(() => validateKeetaAddress(FUNDED_KEETA_ADDRESS)).not.toThrowError();
  });

  it('rejects invalid prefixes', () => {
    expect(() => validateKeetaAddress(`foo_${FUNDED_KEETA_ADDRESS.slice('keeta_'.length)}`)).toThrowError(
      /Invalid address format/,
    );
  });

  it('rejects invalid encoding characters', () => {
    expect(() => validateKeetaAddress('keeta_@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@')).toThrowError(
      /Invalid address encoding/,
    );
  });

  it('rejects addresses that are too short', () => {
    expect(() => validateKeetaAddress('keeta_a2')).toThrowError(/Address too short/);
  });
});

describe('input-validation: validateNonce', () => {
  it('accepts decimal and hex nonces within bounds', () => {
    expect(() => validateNonce('0')).not.toThrowError();
    expect(() => validateNonce('42')).not.toThrowError();
    expect(() => validateNonce('0x10')).not.toThrowError();
  });

  it('rejects malformed or negative nonces', () => {
    expect(() => validateNonce('not-a-number')).toThrowError(/Invalid nonce format|non-negative number/);
    expect(() => validateNonce('-1')).toThrowError(/non-negative number/);
  });

  it('rejects nonces above the maximum safe value', () => {
    const aboveMax = String(Number.MAX_SAFE_INTEGER + 1);
    expect(() => validateNonce(aboveMax)).toThrowError(/Nonce exceeds maximum safe value/);
  });
});

describe('input-validation: validateSignMessage', () => {
  it('rejects non-string messages', () => {
    // Force a non-string at runtime via type cast
    expect(() => validateSignMessage(123 as unknown as string)).toThrowError(/Message must be a string/);
  });

  it('rejects empty messages', () => {
    expect(() => validateSignMessage('')).toThrowError(/Message cannot be empty/);
  });

  it('rejects overly long messages', () => {
    const tooLong = 'x'.repeat(MAX_MESSAGE_LENGTH + 1);
    expect(() => validateSignMessage(tooLong)).toThrowError(/Message too long/);
  });

  it('returns phishing warnings for suspicious messages', () => {
    const warning = validateSignMessage('Please sign in to verify your wallet');
    expect(warning).toMatch(/WARNING:/);
  });

  it('returns null for benign messages when phishing checks are disabled', () => {
    const result = validateSignMessage('Hello Keeta', false);
    expect(result).toBeNull();
  });
});
