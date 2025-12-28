import { Data, Effect } from 'effect';
import type { SafeParseSchema } from './safe-json';
import { safeParseJson } from './safe-json';

export class SafeParseError extends Data.TaggedError('SafeParseError')<{
	context: string;
	error: unknown;
}> {}

export class SafeParseJsonError extends Data.TaggedError('SafeParseJsonError')<{
	context: string;
	error: unknown;
}> {}

export const safeParseEffect = <T>(
	schema: SafeParseSchema<T>,
	value: unknown,
	context: string
): Effect.Effect<T, SafeParseError> => {
	const parsed = schema.safeParse(value);
	if (parsed.success) {
		return (Effect.succeed(parsed.data));
	}

	return (Effect.fail(new SafeParseError({ context, error: parsed.error })));
};

export const safeParseJsonEffect = <T>(
	raw: string,
	schema: SafeParseSchema<T>,
	context: string,
	options: { suppressLog?: boolean } = {}
): Effect.Effect<T, SafeParseJsonError> => {
	const parsed = safeParseJson(raw, schema, context, options);
	if (parsed.success) {
		return (Effect.succeed(parsed.data));
	}

	return (Effect.fail(new SafeParseJsonError({ context, error: parsed.error })));
};
