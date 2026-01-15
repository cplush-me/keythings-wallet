/* eslint-disable @typescript-eslint/no-deprecated */
import type { z } from 'zod';

export const safeParseJson = <T>(json: string, schema: z.ZodSchema<T>): { success: true; data: T } | { success: false; error: unknown } => {
	try {
		const parsed: unknown = JSON.parse(json);
		const result = schema.safeParse(parsed);
		if (result.success) {
			return ({ success: true, data: result.data });
		}
		return ({ success: false, error: result.error });
	} catch (error) {
		return ({ success: false, error });
	}
};

export const delay = (ms: number): Promise<void> => {
	return (new Promise((resolve) => setTimeout(resolve, ms)));
};

export const noop = (): void => {};

export const clamp = (value: number, min: number, max: number): number => {
	return (Math.min(Math.max(value, min), max));
};

export const formatAddress = (address: string, chars = 4): string => {
	if (address.length <= chars * 2) {
		return (address);
	}
	return (`${address.slice(0, chars)}...${address.slice(-chars)}`);
};

export const copyToClipboard = async (text: string): Promise<boolean> => {
	try {
		await navigator.clipboard.writeText(text);
		return (true);
	} catch {
		return (false);
	}
};

export const isValidUrl = (url: string): boolean => {
	try {
		new URL(url);
		return (true);
	} catch {
		return (false);
	}
};
/* eslint-enable @typescript-eslint/no-deprecated */
