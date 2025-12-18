import { secureLogger } from './secure-logger';

export type SafeParseSchema<T> = {
	safeParse: (value: unknown) =>
		| { success: true; data: T }
		| { success: false; error: unknown };
};

type ParseSuccess<T> = {
	success: true;
	data: T;
};

type ParseFailure = {
	success: false;
	error: Error;
};

export type SafeJsonParseResult<T> = ParseSuccess<T> | ParseFailure;

const safeParseJsonCore = <T>(
	raw: string,
	schema: SafeParseSchema<T>,
	context: string
): SafeJsonParseResult<T> => {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Invalid JSON payload';
		return ({ success: false, error: new Error(`${context}: failed to parse JSON: ${message}`) });
	}

	const validation = schema.safeParse(parsed);
	if (!validation.success) {
		const candidate = validation as { error?: unknown };
		const validationMessage =
			candidate.error instanceof Error
				? candidate.error.message
				: 'failed to validate parsed JSON';
		return ({ success: false, error: new Error(`${context}: ${validationMessage}`) });
	}

	return ({ success: true, data: validation.data });
};

const safeParseJsonSimpleCore = (raw: string): unknown => {
	try {
		return (JSON.parse(raw));
	} catch {
		return (null);
	}
};

const safeSerializeCore = (obj: unknown): unknown => {
	try {
		return (JSON.parse(JSON.stringify(obj)));
	} catch {
		return (null);
	}
};

export function safeParseJson<T>(
	raw: string,
	schema: SafeParseSchema<T>,
	context: string,
	options: { suppressLog?: boolean } = {}
): SafeJsonParseResult<T> {
	const parsed = safeParseJsonCore(raw, schema, context);
	if (!parsed.success) {
		if (!options.suppressLog) {
			secureLogger.warn(
				`${context}: failed to parse JSON`,
				parsed.error instanceof Error ? parsed.error.message : String(parsed.error)
			);
		}
		return ({ success: false, error: parsed.error });
	}
	return ({ success: true, data: parsed.data });
}

/**
 * Simple safe JSON parsing without Zod validation.
 * Use this for basic JSON parsing when you don't need schema validation.
 *
 * @param raw - The JSON string to parse
 * @returns The parsed object or null if parsing fails
 */
export function safeParseJsonSimple(raw: string): unknown {
	const parsed = safeParseJsonSimpleCore(raw);
	if (parsed === null) {
		secureLogger.warn('safeParseJsonSimple: failed to parse JSON');
	}
	return (parsed);
}

/**
 * Safely serialize an object to ensure it's JSON-serializable.
 * This is useful for removing non-serializable objects (like SDK instances)
 * and ensuring data can be sent across message boundaries.
 *
 * @param obj - The object to serialize
 * @param context - Context for logging
 * @returns The serialized object or null if serialization fails
 */
export function safeSerialize(obj: unknown, context: string): unknown {
	const serialized = safeSerializeCore(obj);
	if (serialized === null) {
		secureLogger.error(`${context}: Failed to serialize object`);
	}
	return (serialized);
}
