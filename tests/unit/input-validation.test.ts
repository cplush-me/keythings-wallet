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
	validateTransactionData
} from '~/lib/input-validation';

const FUNDED_KEETA_ADDRESS =
  'keeta_aabnbni4wzpbxcsbdwffi3bsbtso4dftgwhixafwkgcwigvs6cwwznrb3qnmqxa';

describe('input-validation: validateAmount', () => {
	it('accepts zero and positive amounts within bounds', () => {
		expect(() => validateAmount(MIN_SAFE_AMOUNT)).not.toThrow();
		expect(() => validateAmount(1n)).not.toThrow();
		expect(() => validateAmount(MAX_SAFE_AMOUNT)).not.toThrow();
	});

	it('rejects negative amounts', () => {
		expect(() => validateAmount(-1n)).toThrow(/Amount cannot be negative/);
	});

	it('rejects amounts above MAX_SAFE_AMOUNT', () => {
		const aboveMax = MAX_SAFE_AMOUNT + 1n;
		expect(() => validateAmount(aboveMax)).toThrow(/Amount exceeds maximum safe value/);
	});
});

describe('input-validation: parseAndValidateAmount', () => {
	it('parses decimal amounts with the configured precision', () => {
		const result = parseAndValidateAmount('1.23', 2);
		expect(result).toBe(123n);
	});

	it('rejects empty amount strings', () => {
		expect(() => parseAndValidateAmount('', 9)).toThrow(/Amount cannot be empty/);
	});

	it('rejects amounts with more fractional digits than supported decimals', () => {
		expect(() => parseAndValidateAmount('1.234', 2)).toThrow(/more decimal places/);
	});

	it('rejects malformed numeric input', () => {
		expect(() => parseAndValidateAmount('not-a-number', 9)).toThrow(/Failed to parse amount/);
	});

	it('rejects negative amount strings', () => {
		expect(() => parseAndValidateAmount('-1', 9)).toThrow(/Failed to parse amount/);
	});
});

describe('input-validation: validateTransactionData', () => {
	it('accepts valid non-zero hex payloads', () => {
		expect(() => validateTransactionData('0xdeadbeef')).not.toThrow();
		expect(() => validateTransactionData('deadbeef')).not.toThrow();
	});

	it('rejects odd-length hex payloads', () => {
		expect(() => validateTransactionData('0xabc')).toThrow(/must have an even length/);
	});

	it('rejects non-hex characters', () => {
		expect(() => validateTransactionData('0xzz')).toThrow(/must be hex-encoded/);
	});

	it('rejects all-zero payloads', () => {
		expect(() => validateTransactionData('0x0000')).toThrow(/cannot be entirely zeroed/);
	});

	it('rejects overly long data', () => {
		const tooLong = '0x' + 'aa'.repeat((MAX_TX_DATA_LENGTH / 2) + 1);
		expect(() => validateTransactionData(tooLong)).toThrow(/too large/);
	});
});

describe('input-validation: validateKeetaAddress', () => {
	it('accepts a well-formed Keeta address', () => {
		expect(() => validateKeetaAddress(FUNDED_KEETA_ADDRESS)).not.toThrow();
	});

	it('rejects invalid prefixes', () => {
		expect(() => validateKeetaAddress(`foo_${FUNDED_KEETA_ADDRESS.slice('keeta_'.length)}`)).toThrow(
			/Invalid address format/
		);
	});

	it('rejects invalid encoding characters', () => {
		expect(() => validateKeetaAddress('keeta_@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@')).toThrow(
			/Invalid address encoding/
		);
	});

	it('rejects addresses that are too short', () => {
		expect(() => validateKeetaAddress('keeta_a2')).toThrow(/Address too short/);
	});
});

describe('input-validation: validateNonce', () => {
	it('accepts decimal and hex nonces within bounds', () => {
		expect(() => validateNonce('0')).not.toThrow();
		expect(() => validateNonce('42')).not.toThrow();
		expect(() => validateNonce('0x10')).not.toThrow();
	});

	it('rejects malformed or negative nonces', () => {
		expect(() => validateNonce('not-a-number')).toThrow(/Invalid nonce format|non-negative number/);
		expect(() => validateNonce('-1')).toThrow(/non-negative number/);
	});

	it('rejects nonces above the maximum safe value', () => {
		const aboveMax = String(Number.MAX_SAFE_INTEGER + 1);
		expect(() => validateNonce(aboveMax)).toThrow(/Nonce exceeds maximum safe value/);
	});
});

describe('input-validation: validateSignMessage', () => {
	it('rejects non-string messages', () => {
		// Force a non-string at runtime via Reflect to avoid type assertion
		expect(() => {
			Reflect.apply(validateSignMessage, null, [123]);
		}).toThrow(/Message must be a string/);
	});

	it('rejects empty messages', () => {
		expect(() => validateSignMessage('')).toThrow(/Message cannot be empty/);
	});

	it('rejects overly long messages', () => {
		const tooLong = 'x'.repeat(MAX_MESSAGE_LENGTH + 1);
		expect(() => validateSignMessage(tooLong)).toThrow(/Message too long/);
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
