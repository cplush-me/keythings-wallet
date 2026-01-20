import { Schema } from "effect";

export const MAX_SAFE_AMOUNT = BigInt('1000000000000000000');
export const MIN_SAFE_AMOUNT = BigInt('0');
export const VALID_ADDRESS_PREFIXES = ['keeta_', 'kta_'] as const;
export const MIN_ADDRESS_LENGTH = 50;
export const MAX_ADDRESS_LENGTH = 100;

export const KeetaAddress = Schema.String.pipe(
	Schema.minLength(1, { message: () => 'Address must be a non-empty string' }),
	Schema.filter((val) => {
		if (!VALID_ADDRESS_PREFIXES.some(prefix => val.startsWith(prefix))) {
			return (`Invalid address format. Expected prefix: ${VALID_ADDRESS_PREFIXES.join(' or ')}`);
		}
		const prefixIndex = val.indexOf('_');
		const addressBody = val.slice(prefixIndex + 1);

		if (!/^[a-z2-7]+$/.test(addressBody)) {
			return ('Invalid address encoding. Must be base32 (lowercase a-z, 2-7)');
		}
		if (addressBody.length < MIN_ADDRESS_LENGTH) {
			return (`Address too short. Minimum length: ${MIN_ADDRESS_LENGTH} characters`);
		}
		if (addressBody.length > MAX_ADDRESS_LENGTH) {
			return (`Address too long. Maximum length: ${MAX_ADDRESS_LENGTH} characters`);
		}
		return (undefined);
	})
);

export const SafeAmount = Schema.BigInt.pipe(
	Schema.greaterThanOrEqualToBigInt(MIN_SAFE_AMOUNT, { message: () => 'Amount cannot be negative' }),
	Schema.lessThanOrEqualToBigInt(MAX_SAFE_AMOUNT, { message: () => `Amount exceeds maximum safe value (${MAX_SAFE_AMOUNT.toString()})` })
);

export const MAX_DECIMAL_PRECISION = 30;
export const TRANSACTION_AMOUNT_DECIMALS = 9;

// Regular expressions for amount validation
const DECIMAL_AMOUNT_PATTERN = /^\d+(?:\.\d+)?$/;
const INTEGER_AMOUNT_PATTERN = /^\d+$/;
const HEX_AMOUNT_PATTERN = /^0x[0-9a-fA-F]+$/i;

/**
 * Validates a string representation of an amount.
 * Accepts hex, integer, or decimal strings.
 * Enforces safe bounds and decimal precision.
 * NOTE: Decimals are parsed with 9 places of precision (1.0 = 1,000,000,000 atomic units).
 */
export const AmountString = Schema.String.pipe(
	Schema.filter((value) => {
		const trimmed = value.trim();
		if (trimmed === '') {
			return ('Amount cannot be empty');
		}

		let parsedAmount: bigint | null = null;

		if (HEX_AMOUNT_PATTERN.test(trimmed)) {
			parsedAmount = BigInt(trimmed);
		} else if (DECIMAL_AMOUNT_PATTERN.test(trimmed)) {
			const [whole, fractional = ''] = trimmed.split('.');

			if (TRANSACTION_AMOUNT_DECIMALS > MAX_DECIMAL_PRECISION) {
				return (`Decimal precision exceeds supported maximum (${MAX_DECIMAL_PRECISION})`);
			}

			if (fractional.length > TRANSACTION_AMOUNT_DECIMALS) {
				return (`Amount has more decimal places (${fractional.length}) than supported (${TRANSACTION_AMOUNT_DECIMALS})`);
			}

			const decimalsBigInt = BigInt(TRANSACTION_AMOUNT_DECIMALS);
			const scale = 10n ** decimalsBigInt;
			const base = BigInt(whole) * scale;
			// Pad fractional part to precision
			const normalizedFractional = fractional.padEnd(TRANSACTION_AMOUNT_DECIMALS, '0');
			const fraction = normalizedFractional ? BigInt(normalizedFractional) : 0n;
			parsedAmount = base + fraction;
		} else if (INTEGER_AMOUNT_PATTERN.test(trimmed)) {
			parsedAmount = BigInt(trimmed);
		} else {
			return ('Invalid amount format');
		}

		if (parsedAmount < MIN_SAFE_AMOUNT) {
			return ('Amount cannot be negative');
		}

		if (parsedAmount > MAX_SAFE_AMOUNT) {
			return (`Amount exceeds maximum safe value (${MAX_SAFE_AMOUNT.toString()})`);
		}
		return (undefined);
	})
);

// EVM Address Validation Logic
import { keccak_256 } from '@noble/hashes/sha3.js';
import { bytesToHex } from '@noble/hashes/utils.js';

const EVM_ADDRESS_REGEX = /^0x[0-9a-fA-F]{40}$/;

const getEip55ChecksumAddress = (address: string): string => {
	const stripped = address.replace(/^0x/, '');
	const lower = stripped.toLowerCase();
	const hash = bytesToHex(keccak_256(new TextEncoder().encode(lower)));
	let out = '0x';

	for (let idx = 0; idx < lower.length; idx += 1) {
		const char = lower[idx] ?? '';
		if (char >= '0' && char <= '9') {
			out += char;
			continue;
		}
		const nibble = Number.parseInt(hash[idx] ?? '0', 16);
		out += nibble >= 8 ? char.toUpperCase() : char;
	}

	return (out);
};

const isValidEvmAddress = (value: string): boolean => {
	if (!EVM_ADDRESS_REGEX.test(value)) {
		return (false);
	}

	const stripped = value.slice(2);
	if (/^0{40}$/.test(stripped)) {
		return (false);
	}

	const lower = `0x${stripped.toLowerCase()}`;
	const upper = `0x${stripped.toUpperCase()}`;
	if (value === lower || value === upper) {
		return (true);
	}

	return (value === getEip55ChecksumAddress(value));
};

const trimSchema = Schema.transform(
	Schema.String,
	Schema.String,
	{
		decode: (s) => s.trim(),
		encode: (s) => s
	}
);

export const EvmAddress = trimSchema.pipe(
	Schema.filter((val) => {
		if (!isValidEvmAddress(val)) {
			return ('Enter a valid Base address.');
		}
		return (undefined);
	})
);
