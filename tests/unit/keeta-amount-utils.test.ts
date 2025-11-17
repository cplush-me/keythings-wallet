import { describe, expect, it } from 'vitest';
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
  it('prefers decimalPlaces metadata over decimals and formats amounts correctly', () => {
    const metadata = encodeMetadata({ decimalPlaces: 4, decimals: 9, name: 'Test Token' });
    const { decimals, fieldType } = extractDecimalsAndFieldTypeFromMetadata(metadata);

    expect(decimals).toBe(4);
    expect(fieldType).toBe('decimalPlaces');

    const formatted = formatTokenAmount(123456789n, decimals, fieldType);
    expect(formatted).toBe('12345.6789');
  });

  it('falls back to decimals metadata when decimalPlaces is missing', () => {
    const metadata = encodeMetadata({ decimals: 6, name: 'Test Token' });
    const { decimals, fieldType } = extractDecimalsAndFieldTypeFromMetadata(metadata);

    expect(decimals).toBe(6);
    expect(fieldType).toBe('decimals');

    const formatted = formatTokenAmountWithCommas(1000n, decimals, fieldType);
    expect(formatted).toBe('1,000');
  });

  it('parses decimal strings into bigint amounts respecting metadata', () => {
    const decimalsMetadata = encodeMetadata({ decimals: 2 });
    const decimalPlacesMetadata = encodeMetadata({ decimalPlaces: 3, displayName: 'Credits' });

    const decimalsAmount = parseDecimalStringToBigInt('123.45', 2, 'decimals');
    expect(decimalsAmount).toBe(12345n);

    const decimalPlacesAmount = parseDecimalStringToBigInt('42.9876', 3, 'decimalPlaces');
    expect(decimalPlacesAmount).toBe(42987n);

    expect(getTokenDisplayName(decimalPlacesMetadata)).toBe('Credits');
    expect(getTokenDisplayName(decimalsMetadata)).toBe('');
  });
});
