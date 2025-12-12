/**
 * Token Amount Parsing Utilities
 * Pure functions for converting display values to raw blockchain amounts
 */

const MAX_DECIMAL_PLACES = 100;
const DECIMAL_SEGMENT_PATTERN = /^\d*$/;

/**
 * Normalizes a decimal input string into its components
 * @internal
 */
function normalizeDecimalInput(
	decimalString: string
): { sign: 1n | -1n; integerPart: string; fractionalPart: string } | null {
	if (!decimalString) {
		return (null);
	}

	const trimmed = decimalString.trim();
	if (!trimmed) {
		return (null);
	}

	const cleanString = trimmed.replace(/,/g, '');
	const firstChar = cleanString[0];
	const hasExplicitSign = firstChar === '-' || firstChar === '+';
	const sign: 1n | -1n = firstChar === '-' ? -1n : 1n;
	const unsigned = hasExplicitSign ? cleanString.slice(1) : cleanString;

	if (!unsigned) {
		return (null);
	}

	const dotCount = (unsigned.match(/\./g) ?? []).length;
	if (dotCount > 1) {
		throw (new Error('Invalid decimal amount: multiple decimal points'));
	}

	const [rawIntegerPart = '', rawFractionalPart = ''] = unsigned.split('.', 2);

	if (
		!DECIMAL_SEGMENT_PATTERN.test(rawIntegerPart) ||
		!DECIMAL_SEGMENT_PATTERN.test(rawFractionalPart) ||
		(rawIntegerPart === '' && rawFractionalPart === '')
	) {
		throw (new Error('Invalid decimal amount: invalid characters'));
	}

	const integerPart = rawIntegerPart === '' ? '0' : rawIntegerPart;
	const fractionalPart = rawFractionalPart;

	return ({
		sign,
		integerPart,
		fractionalPart
	});
}

/**
 * Parse decimal string to BigInt using proper token decimal places
 * Multiplies by 10^decimalPlaces to convert from display value to raw blockchain amount
 *
 * @param decimalString - User input string (e.g., "1.5", "100", "-0.001")
 * @param decimalPlaces - Token decimal places from metadata
 * @returns Raw BigInt amount for blockchain operations
 * @throws Error if input exceeds token precision or is invalid
 *
 * @example
 * parseDecimalStringToBigInt("1.5", 9) // 1500000000n
 * parseDecimalStringToBigInt("100", 9) // 100000000000n
 */
export function parseDecimalStringToBigInt(
	decimalString: string,
	decimalPlaces: number = 0
): bigint {
	const safeDecimalPlaces = Math.min(Math.max(0, decimalPlaces), MAX_DECIMAL_PLACES);

	const normalized = normalizeDecimalInput(decimalString);

	if (!normalized) {
		return (0n);
	}

	const { sign, integerPart, fractionalPart } = normalized;

	const overflow = fractionalPart.slice(safeDecimalPlaces);
	const hasPrecisionOverflow = overflow.replace(/0+$/u, '').length > 0;
	if (hasPrecisionOverflow) {
		throw (new Error('Input exceeds token precision'));
	}

	const multiplier = 10n ** BigInt(safeDecimalPlaces);
	const truncatedFraction = fractionalPart.slice(0, safeDecimalPlaces);
	const paddedFraction = truncatedFraction.padEnd(safeDecimalPlaces, '0');
	const fractionalValue = safeDecimalPlaces === 0 || paddedFraction === '' ? 0n : BigInt(paddedFraction);

	return (sign * (BigInt(integerPart) * multiplier + fractionalValue));
}

/**
 * Convert a bigint token amount to a number for calculations
 *
 * @param rawAmount - Raw BigInt amount from blockchain
 * @param decimalPlaces - Token decimal places
 * @returns Numeric representation (may lose precision for very large values)
 */
export function tokenAmountToNumber(
	rawAmount: bigint,
	decimalPlaces: number = 0
): number {
	const safeDecimalPlaces = Math.min(Math.max(0, decimalPlaces), MAX_DECIMAL_PLACES);
	const divisor = 10n ** BigInt(safeDecimalPlaces);
	const quotient = Number(rawAmount / divisor);
	const remainder = Number(rawAmount % divisor);
	return (quotient + (remainder / Math.pow(10, safeDecimalPlaces)));
}

/**
 * Calculate USD value for a token amount
 *
 * @param rawAmount - Raw BigInt amount from blockchain
 * @param price - Price per token in USD
 * @param decimalPlaces - Token decimal places
 * @returns USD value as number
 */
export function calculateUsdValue(
	rawAmount: bigint,
	price: number,
	decimalPlaces: number = 9
): number {
	const decimalAmount = tokenAmountToNumber(rawAmount, decimalPlaces);
	return (decimalAmount * price);
}

/**
 * Check if a string represents a valid decimal amount
 *
 * @param value - String to validate
 * @returns True if the string is a valid decimal amount
 */
export function isValidDecimalAmount(value: string): boolean {
	try {
		const normalized = normalizeDecimalInput(value);
		return (normalized !== null);
	} catch {
		return (false);
	}
}
