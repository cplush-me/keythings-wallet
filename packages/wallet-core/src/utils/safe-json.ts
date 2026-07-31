/**
 * Safe JSON Utilities
 * Secure JSON parsing with validation
 */

import { Schema, Either } from 'effect';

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

interface RecordWithIndex {
	[key: string]: unknown;
}

/**
 * Type guard to check if a schema has the safeParse method (Zod-style)
 */
const hasSafeParse = (schema: unknown): schema is SafeParseSchema<unknown> => {
	return (typeof schema === 'object' &&
		schema !== null &&
		'safeParse' in schema &&
		typeof (schema as RecordWithIndex).safeParse === 'function');
};

/**
 * Type guard to check if a value is an Effect Schema.
 *
 * Uses Effect's own guard. A hand-rolled check for a top-level `_tag === 'Schema'`
 * never matched: Schema.Struct exposes no `_tag` at all (it lives on `.ast`, and
 * holds the node kind such as 'TypeLiteral'), so every Effect Schema fell through
 * to the "unknown schema type" error below.
 */
const isEffectSchema = (schema: unknown): schema is Schema.Schema<unknown, unknown> => {
	return (Schema.isSchema(schema));
};

/**
 * Safely parse JSON with schema validation (supports both Zod and Effect Schema)
 *
 * @param raw - Raw JSON string to parse
 * @param schema - Schema to validate against (Zod or Effect)
 * @param context - Context string for error messages
 * @returns Parse result with success flag and data or error
 */
export function safeParseJson<T>(
	raw: string,
	schema: SafeParseSchema<T> | Schema.Schema<T, unknown>,
	context: string
): SafeJsonParseResult<T> {
	let parsed: unknown;
	try {

		parsed = JSON.parse(raw);
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Invalid JSON payload';
		return ({ success: false, error: new Error(`${context}: failed to parse JSON: ${message}`) });
	}

	if (hasSafeParse(schema)) {
		const validation = schema.safeParse(parsed);
		if (!validation.success) {
			const validationError = validation.error;
			const validationMessage =
				validationError instanceof Error
					? validationError.message
					: 'failed to validate parsed JSON';
			return ({ success: false, error: new Error(`${context}: ${validationMessage}`) });
		}

		return ({ success: true, data: validation.data });
	}

	if (isEffectSchema(schema)) {
		const validation = Schema.validateEither(schema)(parsed);
		if (Either.isLeft(validation)) {
			const validationError = validation.left;
			const validationMessage =
				validationError instanceof Error
					? validationError.message
					: 'failed to validate parsed JSON';
			return ({ success: false, error: new Error(`${context}: ${validationMessage}`) });
		}


		return ({ success: true, data: validation.right as T });
	}

	return ({ success: false, error: new Error(`${context}: unknown schema type`) });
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
