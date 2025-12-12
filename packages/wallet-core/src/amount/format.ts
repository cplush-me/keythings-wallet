/**
 * Token Amount Formatting Utilities
 * Pure functions for converting raw blockchain amounts to display values
 */

const MAX_DECIMAL_PLACES = 100;

/**
 * Format token amount for display with proper decimal handling
 * Divides by 10^decimalPlaces to convert from raw blockchain amount to display value
 *
 * @param rawAmount - Raw BigInt amount from blockchain
 * @param decimalPlaces - Decimal places from token metadata (0 if not available)
 * @returns Formatted string representation
 *
 * @example
 * formatTokenAmount(14896999999n, 9) // "14.896999999"
 * formatTokenAmount(1000000000n, 9) // "1"
 */
export function formatTokenAmount(
	rawAmount: bigint,
	decimalPlaces: number = 0
): string {
	const safeDecimalPlaces = Math.min(Math.max(0, decimalPlaces), MAX_DECIMAL_PLACES);
	const amount = BigInt(rawAmount);

	if (safeDecimalPlaces === 0) {
		return (amount.toString());
	}

	const divisor = 10n ** BigInt(safeDecimalPlaces);
	const quotient = amount / divisor;
	const remainder = amount % divisor;

	if (remainder === 0n) {
		return (quotient.toString());
	}

	const remainderStr = remainder.toString().padStart(safeDecimalPlaces, '0');
	const displayFractional = remainderStr.replace(/0+$/, '');
	return (`${quotient}.${displayFractional}`);
}

/**
 * Formats numbers with comma separators for better readability
 *
 * @param value - Number to format (bigint, number, or string)
 * @returns Formatted string with comma separators
 *
 * @example
 * formatNumberWithCommas(1000000) // "1,000,000"
 * formatNumberWithCommas("1234567.89") // "1,234,567.89"
 */
export function formatNumberWithCommas(value: bigint | number | string): string {
	let numStr: string;

	if (typeof value === 'bigint') {
		numStr = value.toString();
	} else if (typeof value === 'number') {
		numStr = value.toString();
	} else {
		numStr = value;
	}

	const [integerPart, decimalPart] = numStr.split('.');
	const formattedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

	return (decimalPart !== undefined ? `${formattedInteger}.${decimalPart}` : formattedInteger);
}

/**
 * Removes trailing zeros from the decimal portion of a formatted number string.
 * If the fractional part becomes empty after trimming, the decimal point is removed entirely.
 */
export function trimTrailingZeros(value: string): string {
	if (!value.includes('.')) {
		return (value);
	}

	const [integerPart, decimalPart] = value.split('.', 2);
	const trimmedDecimals = decimalPart.replace(/0+$/, '');

	if (trimmedDecimals.length === 0) {
		return (integerPart);
	}

	return (`${integerPart}.${trimmedDecimals}`);
}

/**
 * Format token amount with commas for better readability
 * Convenience function that combines formatTokenAmount + formatNumberWithCommas
 *
 * @param rawAmount - Raw BigInt amount from blockchain
 * @param decimalPlaces - Decimal places from token metadata
 * @returns Formatted string with commas and proper decimals
 */
export function formatTokenAmountWithCommas(
	rawAmount: bigint,
	decimalPlaces: number = 0
): string {
	const formatted = formatTokenAmount(rawAmount, decimalPlaces);
	const withCommas = formatNumberWithCommas(formatted);
	return (trimTrailingZeros(withCommas));
}

/**
 * Formats large numbers with scientific notation for compact display
 * Used for displaying very large numbers (>1T) in scientific notation
 *
 * @param value - Number to format
 * @returns Formatted string, potentially with scientific notation
 *
 * @example
 * formatLargeNumber(1500000000000n) // "1.5 x 10^12"
 * formatLargeNumber(1000000) // "1,000,000"
 */
export function formatLargeNumber(value: bigint | number | string): string {
	let num: number;

	if (typeof value === 'bigint') {
		if (value > Number.MAX_SAFE_INTEGER) {
			const numStr = value.toString();
			const length = numStr.length;
			const coefficient = parseFloat(numStr[0] + '.' + numStr.substring(1, 3));
			const exponent = length - 1;
			return (`${coefficient} x 10^${exponent}`);
		} else {
			num = Number(value);
		}
	} else if (typeof value === 'number') {
		num = value;
	} else {
		num = parseFloat(value);
	}

	if (num >= 1e12) {
		const exponent = Math.floor(Math.log10(num));
		const coefficient = num / Math.pow(10, exponent);
		const roundedCoefficient = Math.round(coefficient * 10) / 10;
		return (`${roundedCoefficient} x 10^${exponent}`);
	}

	return (formatNumberWithCommas(value));
}

/**
 * Shortens an address for display
 *
 * @param address - Full address string
 * @param prefixLength - Number of characters to show at start (default: 6)
 * @param suffixLength - Number of characters to show at end (default: 4)
 * @returns Shortened address like "0x1234...5678"
 */
export function shortenAddress(
	address: string,
	prefixLength: number = 6,
	suffixLength: number = 4
): string {
	if (address.length <= prefixLength + suffixLength + 3) {
		return (address);
	}

	return (`${address.slice(0, prefixLength)}...${address.slice(-suffixLength)}`);
}

/**
 * Format a currency value (USD, etc.)
 *
 * @param amount - Numeric amount
 * @param currency - Currency code (default: 'USD')
 * @param locale - Locale for formatting (default: 'en-US')
 * @returns Formatted currency string like "$1,234.56"
 */
export function formatCurrency(
	amount: number,
	currency: string = 'USD',
	locale: string = 'en-US'
): string {
	return (new Intl.NumberFormat(locale, {
		style: 'currency',
		currency,
		minimumFractionDigits: 2,
		maximumFractionDigits: 2
	}).format(amount));
}

/**
 * Format a percentage value
 *
 * @param value - Percentage as a number (e.g., 5.5 for 5.5%)
 * @param options - Formatting options
 * @returns Formatted percentage string like "+5.50%" or "-2.30%"
 */
export function formatPercentage(
	value: number,
	options: { signed?: boolean; decimals?: number } = {}
): string {
	const { signed = true, decimals = 2 } = options;
	const formatted = Math.abs(value).toFixed(decimals);
	const sign = value >= 0 ? '+' : '-';
	return (signed ? `${sign}${formatted}%` : `${formatted}%`);
}
