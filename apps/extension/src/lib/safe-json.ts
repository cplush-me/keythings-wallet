import { Schema, Either } from 'effect';
import { secureLogger } from './secure-logger';

const safeParseJsonCore = <A, I>(
	raw: string,
	schema: Schema.Schema<A, I>,
	context: string
): Either.Either<A, Error> => {
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Invalid JSON payload';
		return (Either.left(new Error(`${context}: failed to parse JSON: ${message}`)));
	}

	const validation = Schema.validateEither(schema)(parsed);
	if (Either.isLeft(validation)) {
		return (Either.left(new Error(`${context}: failed to validate parsed JSON`)));
	}

	return (Either.right(validation.right));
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

export function safeParseJson<A, I>(
	raw: string,
	schema: Schema.Schema<A, I>,
	context: string,
	options: { suppressLog?: boolean } = {}
): Either.Either<A, Error> {
	const result = safeParseJsonCore(raw, schema, context);
	if (Either.isLeft(result)) {
		if (!options.suppressLog) {
			secureLogger.warn(
				`${context}: failed to parse JSON`,
				result.left.message
			);
		}
	}
	return (result);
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
