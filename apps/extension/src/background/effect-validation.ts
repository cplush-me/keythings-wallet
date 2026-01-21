import { Schema, Either, Data, Effect } from 'effect';
import { safeParseJson } from '../lib/safe-json';

type ValidationErrorKind = 'schema' | 'json';

export class BackgroundValidationError extends Data.TaggedError('BackgroundValidationError')<{
	context: string;
	kind: ValidationErrorKind;
	message: string;
	issues?: unknown;
}> { }

export const effectSafeParse = <A, I>(
	schema: Schema.Schema<A, I>,
	value: unknown,
	context: string
): Effect.Effect<A, BackgroundValidationError> => {
	const result = Schema.decodeUnknownEither(schema)(value);
	if (Either.isRight(result)) {
		return (Effect.succeed(result.right));
	}

	return (Effect.fail(new BackgroundValidationError({
		context,
		kind: 'schema',
		message: 'Validation failed',
		issues: result.left
	})));
};

export const effectSafeParseJson = <T>(
	raw: string,
	schema: Schema.Schema<T>,
	context: string,
	options: { suppressLog?: boolean } = {}
): Effect.Effect<T, BackgroundValidationError> => {
	const parsed = safeParseJson(raw, schema, context, {
		suppressLog: options.suppressLog ?? true
	});

	if (Either.isLeft(parsed)) {
		return (Effect.fail(new BackgroundValidationError({
			context,
			kind: 'json',
			message: 'Invalid JSON payload'
		})));
	}

	return (Effect.succeed(parsed.right));
};
