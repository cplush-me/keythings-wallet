/**
 * Safe JSON Utilities
 * Secure JSON parsing with validation
 */

export type SafeParseSchema<T> = {
	safeParse: (value: unknown) =>
		| { success: true; data: T }
		| { success: false; error: unknown };
};

export type SafeJsonParseSuccess<T> = {
	success: true;
	data: T;
};

export type SafeJsonParseFailure = {
	success: false;
	error: Error;
};

export type SafeJsonParseResult<T> = SafeJsonParseSuccess<T> | SafeJsonParseFailure;

/**
 * Safely parse JSON with Zod schema validation
 *
 * @param raw - Raw JSON string to parse
 * @param schema - Zod schema to validate against
 * @param context - Context string for error messages
 * @returns Parse result with success flag and data or error
 */
export function safeParseJson<T>(
	raw: string,
	schema: SafeParseSchema<T>,
	context: string
): SafeJsonParseResult<T> {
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
}

/**
 * Simple safe JSON parsing without schema validation
 *
 * @param raw - The JSON string to parse
 * @returns The parsed object or null if parsing fails
 */
export function safeParseJsonSimple(raw: string): unknown {
	try {
		return (JSON.parse(raw));
	} catch {
		return (null);
	}
}

/**
 * Safely serialize an object to ensure it's JSON-serializable
 * Useful for removing non-serializable objects and ensuring data
 * can be sent across message boundaries.
 *
 * @param obj - The object to serialize
 * @returns The serialized object or null if serialization fails
 */
export function safeSerialize(obj: unknown): unknown {
	try {
		return (JSON.parse(JSON.stringify(obj)));
	} catch {
		return (null);
	}
}
