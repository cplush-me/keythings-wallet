import { Schema } from 'effect';
import { parseDecimalStringToBigInt } from '../keeta-amount-utils';
import type { TokenFieldType } from '../token-service';

const ADDRESS_PATTERN = /^[A-Za-z0-9:_-]+$/;

export type AddressValidator = (value: string) => void;

export interface DistributionSchemaConfig {
	decimalPlaces: number;
	fieldType: TokenFieldType;
	maxAmount?: bigint;
	formatMaxAmount?: (value: bigint) => string;
	maxAmountMessage?: (formatted: string) => string;
	addressValidator?: AddressValidator;
}

export interface DistributionSubmissionConfig {
	decimalPlaces?: number;
	maxAmount?: bigint;
	formatMaxAmount?: (value: bigint) => string;
	maxAmountMessage?: (formatted: string) => string;
	addressValidator?: AddressValidator;
}

export const createDistributionFormSchema = (config: DistributionSchemaConfig) =>
	Schema.transform(
		Schema.Struct({
			recipient: Schema.transform(
				Schema.String.pipe(
					Schema.filter((val: string) => {
						const trimmed = val.trim();
						if (trimmed.length === 0) {return ('Recipient address is required');}
						if (trimmed.length > 128) {return ('Recipient address is too long');}
						if (!ADDRESS_PATTERN.test(trimmed)) {return ('Recipient address contains invalid characters');}
						if (config.addressValidator) {
							try {
								config.addressValidator(trimmed);
							} catch {
								return ('Enter a valid Keeta address.');
							}
						}
						return (undefined);
					})
				),
				Schema.String,
				{
					decode: (s: string) => s.trim(),
					encode: (s: string) => s
				}
			),
			amount: Schema.String.pipe(
				Schema.filter((val: string) => {
					const trimmed = val.replace(/,/g, '').trim();
					if (trimmed.length === 0) {return ('Amount is required');}
					if (trimmed.length > 64) {return ('Amount is too long');}
					if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {return ('Enter a valid amount.');}
					return (undefined);
				})
			)
		}),
		Schema.Struct({
			recipient: Schema.String,
			amount: Schema.BigInt
		}),
		{
			decode: (data: { readonly recipient: string; readonly amount: string }) => {
				const amountBigInt = parseDecimalStringToBigInt(
					data.amount.replace(/,/g, '').trim(),
					config.decimalPlaces
				);
				return ({
					recipient: data.recipient,
					amount: amountBigInt.toString()
				});
			},
			encode: (_toI: { readonly recipient: string; readonly amount: string }, data: { readonly recipient: string; readonly amount: bigint }) => ({
				recipient: data.recipient,
				amount: data.amount.toString()
			}),
			strict: false
		}
	).pipe(
		Schema.filter((data: { readonly recipient: string; readonly amount: bigint }) => {
			if (data.amount <= 0n) {return ('Amount must be greater than 0');}
			if (config.maxAmount !== undefined && data.amount > config.maxAmount) {
				const formatted = config.formatMaxAmount
					? config.formatMaxAmount(config.maxAmount)
					: config.maxAmount.toString();
				return (config.maxAmountMessage
					? config.maxAmountMessage(formatted)
					: `Amount cannot exceed ${formatted}`);
			}
			return (undefined);
		})
	);

export const createDistributionSubmissionSchema = (config: DistributionSubmissionConfig = {}) =>
	Schema.transform(
		Schema.Struct({
			recipient: Schema.transform(
				Schema.String.pipe(
					Schema.filter((val: string) => {
						const trimmed = val.trim();
						if (trimmed.length === 0) {return ('Recipient address is required');}
						if (trimmed.length > 128) {return ('Recipient address is too long');}
						if (!ADDRESS_PATTERN.test(trimmed)) {return ('Recipient address contains invalid characters');}
						if (config.addressValidator) {
							try {
								config.addressValidator(trimmed);
							} catch {
								return ('Enter a valid Keeta address.');
							}
						}
						return (undefined);
					})
				),
				Schema.String,
				{
					decode: (s: string) => s.trim(),
					encode: (s: string) => s
				}
			),
			amount: Schema.Union(
				Schema.BigInt,
				Schema.String.pipe(
					Schema.filter((val: string) => {
						const trimmed = val.replace(/,/g, '').trim();
						if (trimmed.length === 0) {return ('Amount is required');}
						if (trimmed.length > 64) {return ('Amount is too long');}
						if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {return ('Enter a valid amount.');}
						return (undefined);
					})
				)
			)
		}),
		Schema.Struct({
			recipient: Schema.String,
			amount: Schema.BigInt
		}),
		{
			decode: (data: { readonly recipient: string; readonly amount: bigint | string }) => {
				let amountBigInt: bigint;
				if (typeof data.amount === 'bigint') {
					amountBigInt = data.amount;
				} else {
					const decimals = config.decimalPlaces ?? 0;
					amountBigInt = parseDecimalStringToBigInt(
						data.amount.replace(/,/g, '').trim(),
						decimals
					);
				}
				return ({
					recipient: data.recipient,
					amount: amountBigInt.toString()
				});
			},
			encode: (_toI: { readonly recipient: string; readonly amount: string }, data: { readonly recipient: string; readonly amount: bigint }) => ({
				recipient: data.recipient,
				amount: data.amount
			}),
			strict: false
		}
	).pipe(
		Schema.filter((data: { readonly recipient: string; readonly amount: bigint }) => {
			if (data.amount <= 0n) {return ('Amount must be greater than 0');}
			if (config.maxAmount !== undefined && data.amount > config.maxAmount) {
				const formatted = config.formatMaxAmount
					? config.formatMaxAmount(config.maxAmount)
					: config.maxAmount.toString();
				return (config.maxAmountMessage
					? config.maxAmountMessage(formatted)
					: `Amount cannot exceed ${formatted}`);
			}
			return (undefined);
		})
	);
