import { Data, Effect, ManagedRuntime } from 'effect';
import type { QueryFunctionContext, QueryKey } from '@tanstack/react-query';
import { secureLoggerLayer } from './secure-logger-effect';

export class EffectQueryError extends Data.TaggedError('EffectQueryError')<{
	operation?: string;
	message: string;
}> {}

export type EffectQueryOptions<E> = {
	operation?: string;
	mapError?: (error: E) => EffectQueryError;
};

const uiRuntime = ManagedRuntime.make(secureLoggerLayer);

const withDefectLogging = <A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A, E> =>
	effect.pipe(
		Effect.catchAllDefect((defect) =>
			Effect.logError('UiEffect.defect')
				.pipe(Effect.zipRight(Effect.die(defect)))
		)
	);

const defaultErrorMessage = 'Effect query failed';

const defaultErrorMapper = <E>(operation?: string) =>
	(_ignore: E) => new EffectQueryError({ operation, message: defaultErrorMessage });

export const runUiEffect = <A, E>(
	effect: Effect.Effect<A, E, never>,
	signal?: AbortSignal
): Promise<A> => uiRuntime.runPromise(withDefectLogging(effect), { signal });

export const effectQueryFn = <A, E, TQueryKey extends QueryKey = QueryKey>(
	makeEffect: (context: QueryFunctionContext<TQueryKey>) => Effect.Effect<A, E, never>,
	options: EffectQueryOptions<E> = {}
): ((context: QueryFunctionContext<TQueryKey>) => Promise<A>) => {
	const mapError = options.mapError ?? defaultErrorMapper(options.operation);
	return((context) => {
		const effect = makeEffect(context).pipe(Effect.mapError(mapError));
		return(runUiEffect(effect, context.signal));
	});
};
