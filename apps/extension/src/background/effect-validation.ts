import { Data, Effect } from 'effect';
import { safeParseJson } from '../lib/safe-json';
import type { ZodIssue, ZodType } from 'zod';

type ValidationErrorKind = 'schema' | 'json';

export class BackgroundValidationError extends Data.TaggedError('BackgroundValidationError')<{
	context: string;
	kind: ValidationErrorKind;
	message: string;
	issues?: ZodIssue[];
}> {}

export const effectSafeParse = <T>(
	schema: ZodType<T>,
	value: unknown,
	context: string
): Effect.Effect<T, BackgroundValidationError> => {
	const parsed = schema.safeParse(value);
	if (parsed.success) {
		return (Effect.succeed(parsed.data));
	}

	return (Effect.fail(new BackgroundValidationError({
		context,
		kind: 'schema',
		message: parsed.error.message,
		issues: parsed.error.issues
	})));
};

export const effectSafeParseJson = <T>(
	raw: string,
	schema: ZodType<T>,
	context: string,
	options: { suppressLog?: boolean } = {}
): Effect.Effect<T, BackgroundValidationError> => {
	const parsed = safeParseJson(raw, schema, context, {
		suppressLog: options.suppressLog ?? true
	});

	if (!parsed.success) {
		return (Effect.fail(new BackgroundValidationError({
			context,
			kind: 'json',
			message: parsed.error.message
		})));
	}

	return (Effect.succeed(parsed.data));
};
