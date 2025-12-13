import type { ZodType } from 'zod';

export type SafeJsonParseSuccess<T> = {
	success: true;
	data: T;
};

export type SafeJsonParseFailure = {
	success: false;
	error: Error;
};

export type SafeJsonParseResult<T> = SafeJsonParseSuccess<T> | SafeJsonParseFailure;

export function safeParseJson<T>(
	raw: string,
	schema: ZodType<T>,
	context: string
): SafeJsonParseResult<T> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (error) {
		const parseError = error as Error;
		return({ success: false, error: parseError });
	}

	const validation = schema.safeParse(parsed);
	if (!validation.success) {
		return({ success: false, error: new Error(`${context}: invalid JSON shape`) });
	}

	return({ success: true, data: validation.data });
}

export function safeParseJsonSimple(raw: string): unknown {
	try {
		return(JSON.parse(raw));
	} catch {
		return(null);
	}
}

