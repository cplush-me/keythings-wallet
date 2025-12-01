import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  extractDecimalsAndFieldTypeFromMetadata,
  formatTokenAmount,
  formatTokenAmountWithCommas,
  getTokenDisplayName,
  parseDecimalStringToBigInt,
} from '~/lib/keeta-amount-utils';

const encodeMetadata = (metadata: Record<string, unknown>) =>
  Buffer.from(JSON.stringify(metadata), 'utf8').toString('base64');

describe('keeta-amount-utils', () => {
  let warnSpy: { mockRestore: () => void } | null = null;

  beforeAll(() => {
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterAll(() => {
    warnSpy?.mockRestore();
  });

  it('extracts decimalPlaces from metadata and formats amounts correctly', () => {
    const metadata = encodeMetadata({ decimalPlaces: 4, name: 'Test Token' });
    const { decimalPlaces, fieldType } = extractDecimalsAndFieldTypeFromMetadata(metadata);

    expect(decimalPlaces).toBe(4);
    expect(fieldType).toBe('decimalPlaces');

    const formatted = formatTokenAmount(123456789n, decimalPlaces);
    expect(formatted).toBe('12345.6789');
  });

  it('returns zero decimalPlaces when metadata has no decimalPlaces field', () => {
    const metadata = encodeMetadata({ name: 'Test Token' });
    const { decimalPlaces, fieldType } = extractDecimalsAndFieldTypeFromMetadata(metadata);

    expect(decimalPlaces).toBe(0);
    expect(fieldType).toBe('decimalPlaces');

    const formatted = formatTokenAmountWithCommas(1000n, decimalPlaces);
    expect(formatted).toBe('1,000');
  });

  it('parses decimal strings into bigint amounts respecting metadata', () => {
    // V2 metadata format: uses 'name' field instead of 'displayName'
    const decimalPlacesMetadata = encodeMetadata({ decimalPlaces: 3, name: 'Credits' });

    const parsedAmount = parseDecimalStringToBigInt('123.45', 2);
    expect(parsedAmount).toBe(12345n);

    const decimalPlacesAmount = parseDecimalStringToBigInt('42.987', 3);
    expect(decimalPlacesAmount).toBe(42987n);

    expect(getTokenDisplayName(decimalPlacesMetadata)).toBe('Credits');
  });

  it('falls back gracefully when metadata cannot be decoded', () => {
    const { decimalPlaces, fieldType } = extractDecimalsAndFieldTypeFromMetadata('!!not-base64!!');
    expect(decimalPlaces).toBe(0);
    expect(fieldType).toBe('decimalPlaces');
  });

  it('rejects decimal strings that exceed token precision', () => {
    expect(() => parseDecimalStringToBigInt('1.234', 2)).toThrow('precision');
    expect(() => parseDecimalStringToBigInt('99.0001', 3)).toThrow('precision');
  });

  it('accepts locale-style grouping separators when parsing decimals', () => {
    const grouped = parseDecimalStringToBigInt('1,234,567.89', 2);
    expect(grouped).toBe(123456789n);
  });

  it('throws on malformed decimal input', () => {
    expect(() => parseDecimalStringToBigInt('12..34', 2)).toThrow('Invalid decimal amount');
    expect(() => parseDecimalStringToBigInt('abc', 2)).toThrow('Invalid decimal amount');
  });
});
