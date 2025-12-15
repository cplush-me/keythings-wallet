import type { ZodType } from 'zod';
import {
	safeParseJson as safeParseJsonCore,
	safeParseJsonSimple as safeParseJsonSimpleCore,
	type SafeJsonParseResult as SafeJsonParseResultCore
} from '@keetanetwork/wallet-core';

export type SafeJsonParseSuccess<T> = {
	success: true;
	data: T;
};

export type SafeJsonParseFailure = {
	success: false;
	error: Error;
};

export type SafeJsonParseResult<T> = SafeJsonParseResultCore<T>;

export function safeParseJson<T>(
	raw: string,
	schema: ZodType<T>,
	context: string
): SafeJsonParseResult<T> {
	return(safeParseJsonCore(raw, schema, context));
}

export function safeParseJsonSimple(raw: string): unknown {
	return(safeParseJsonSimpleCore(raw));
}
