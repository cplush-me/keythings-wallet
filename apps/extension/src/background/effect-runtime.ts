import { Effect, ManagedRuntime } from 'effect';
import { secureLoggerLayer } from '../lib/secure-logger-effect';

export const backgroundLoggerLayer = secureLoggerLayer;
export const backgroundRuntime = ManagedRuntime.make(backgroundLoggerLayer);

const withDefectLogging = <A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A, E> =>
	effect.pipe(
		Effect.catchAllDefect((defect) =>
			Effect.logError('BackgroundEffect.defect').pipe(
				Effect.zipRight(Effect.die(defect))
			)
		)
	);

export const runBackgroundEffect = <A, E>(effect: Effect.Effect<A, E>): Promise<A> =>
	backgroundRuntime.runPromise(withDefectLogging(effect));
