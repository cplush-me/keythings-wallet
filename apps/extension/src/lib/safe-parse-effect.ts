import { Data, Effect, Schema, Either } from 'effect';
import { safeParseJson } from './safe-json';

export class SafeParseError extends Data.TaggedError('SafeParseError')<{
	context: string;
	error: unknown;
}> { }

export class SafeParseJsonError extends Data.TaggedError('SafeParseJsonError')<{
	context: string;
	error: unknown;
}> { }

export const safeParseEffect = <A, I>(
	schema: Schema.Schema<A, I>,
	value: unknown,
	context: string
): Effect.Effect<A, SafeParseError> => {
	const result = Schema.validateEither(schema)(value);
	if (Either.isRight(result)) {
		return (Effect.succeed(result.right));
	}

	return (Effect.fail(new SafeParseError({ context, error: result.left })));
};

export const safeParseSchemaEffect = <A, I>(
	schema: Schema.Schema<A, I>,
	value: unknown,
	context: string
): Effect.Effect<A, SafeParseError> => {
	const result = Schema.validateEither(schema)(value);
	if (Either.isRight(result)) {
		return (Effect.succeed(result.right));
	}

	return (Effect.fail(new SafeParseError({ context, error: result.left })));
};



export const safeParseJsonEffect = <A, I>(
	raw: string,
	schema: Schema.Schema<A, I>,
	context: string,
	options: { suppressLog?: boolean } = {}
): Effect.Effect<A, SafeParseJsonError> => {
	const result = safeParseJson(raw, schema, context, options);
	if (Either.isRight(result)) {
		return (Effect.succeed(result.right));
	}

	return (Effect.fail(new SafeParseJsonError({ context, error: result.left })));
};
