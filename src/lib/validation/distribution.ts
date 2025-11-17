import { z } from 'zod';
import { parseDecimalStringToBigInt } from '../keeta-amount-utils';
import type { TokenFieldType } from '../token-service';

const ADDRESS_PATTERN = /^[A-Za-z0-9:_-]+$/;

export type AddressValidator = (value: string) => void;

export interface DistributionSchemaConfig {
  decimals: number;
  fieldType: TokenFieldType;
  maxAmount?: bigint;
  formatMaxAmount?: (value: bigint) => string;
  maxAmountMessage?: (formatted: string) => string;
  addressValidator?: AddressValidator;
}

export interface DistributionSubmissionConfig {
  maxAmount?: bigint;
  formatMaxAmount?: (value: bigint) => string;
  maxAmountMessage?: (formatted: string) => string;
  addressValidator?: AddressValidator;
}

export const createDistributionFormSchema = (config: DistributionSchemaConfig) =>
  z
    .object({
      recipient: z
        .string()
        .min(1, 'Recipient address is required')
        .max(128, 'Recipient address is too long')
        .transform((value) => value.trim())
        .refine((value) => ADDRESS_PATTERN.test(value), 'Recipient address contains invalid characters')
        .superRefine((value, ctx) => {
          if (!config.addressValidator) {
            return;
          }

          try {
            config.addressValidator(value);
          } catch {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'Enter a valid Keeta address.',
            });
          }
        }),
      amount: z
        .string()
        .min(1, 'Amount is required')
        .max(64, 'Amount is too long')
        .transform((value) => value.replace(/,/g, '').trim())
        .refine((value) => /^\d+(?:\.\d+)?$/.test(value), 'Enter a valid amount.')
        .transform((value) => parseDecimalStringToBigInt(value, config.decimals, config.fieldType)),
    })
    .superRefine((data, ctx) => {
      if (data.amount <= 0n) {
        ctx.addIssue({
          path: ['amount'],
          code: z.ZodIssueCode.custom,
          message: 'Amount must be greater than 0',
        });
      }

      if (config.maxAmount !== undefined && data.amount > config.maxAmount) {
        const formatted = config.formatMaxAmount
          ? config.formatMaxAmount(config.maxAmount)
          : config.maxAmount.toString();
        const message = config.maxAmountMessage
          ? config.maxAmountMessage(formatted)
          : `Amount cannot exceed ${formatted}`;

        ctx.addIssue({
          path: ['amount'],
          code: z.ZodIssueCode.custom,
          message,
        });
      }
    })
    .transform((data) => ({
      recipient: data.recipient,
      amount: data.amount,
    }));

export const createDistributionSubmissionSchema = (config: DistributionSubmissionConfig = {}) =>
  z
    .object({
      recipient: z
        .string()
        .min(1, 'Recipient address is required')
        .max(128, 'Recipient address is too long')
        .transform((value) => value.trim())
        .refine((value) => ADDRESS_PATTERN.test(value), 'Recipient address contains invalid characters')
        .superRefine((value, ctx) => {
          if (!config.addressValidator) {
            return;
          }

          try {
            config.addressValidator(value);
          } catch {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'Enter a valid Keeta address.',
            });
          }
        }),
      amount: z
        .bigint()
        .refine((value) => value > 0n, 'Amount must be greater than 0')
        .superRefine((value, ctx) => {
          if (config.maxAmount !== undefined && value > config.maxAmount) {
            const formatted = config.formatMaxAmount
              ? config.formatMaxAmount(config.maxAmount)
              : config.maxAmount.toString();
            const message = config.maxAmountMessage
              ? config.maxAmountMessage(formatted)
              : `Amount cannot exceed ${formatted}`;

            ctx.addIssue({
              path: ['amount'],
              code: z.ZodIssueCode.custom,
              message,
            });
          }
        }),
    })
    .transform((data) => ({
      recipient: data.recipient,
      amount: data.amount,
    }));
