import { Effect } from 'effect';
import { secureLogger } from './secure-logger';

const IS_PRODUCTION = process.env.NODE_ENV === 'production';

export const withSpan = <A, E>(
	name: string,
	attributes?: { [key: string]: string | number | boolean }
): ((effect: Effect.Effect<A, E>) => Effect.Effect<A, E>) => {
	return ((effect) => {
		if (IS_PRODUCTION) {
			return (effect);
		}

		const startTime = Date.now();

		return (Effect.catchAllDefect(effect, (defect: unknown) => {
			const duration = Date.now() - startTime;
			const defectStr = defect instanceof Error ? defect.message : String(defect);
			secureLogger.debug(`[span] ${name} - ${duration}ms - DEFECT: ${defectStr}`, {
				span: name,
				duration,
				attributes,
				defect: defectStr
			});
			return (Effect.die(defect));
		}).pipe(
			Effect.map((value) => {
				const duration = Date.now() - startTime;
				secureLogger.debug(`[span] ${name} - ${duration}ms`, {
					span: name,
					duration,
					attributes
				});
				return (value);
			})
		));
	});
};

export const span = <A, E>(
	name: string,
	attributes?: { [key: string]: string | number | boolean }
): ((effect: Effect.Effect<A, E>) => Effect.Effect<A, E>) => {
	return (withSpan(name, attributes));
};

export const logEvent = (
	name: string,
	attributes?: { [key: string]: string | number | boolean }
): Effect.Effect<void> => {
	if (IS_PRODUCTION) {
		return (Effect.void);
	}

	return (Effect.sync(() => {
		secureLogger.debug(`[event] ${name}`, { event: name, ...attributes });
	}));
};

export const logError = (
	name: string,
	error: unknown,
	attributes?: { [key: string]: string | number | boolean }
): Effect.Effect<void> => {
	if (IS_PRODUCTION) {
		return (Effect.void);
	}

	return (Effect.sync(() => {
		secureLogger.debug(`[error] ${name}`, {
			span: name,
			error: error instanceof Error ? error.message : String(error),
			...attributes
		});
	}));
};

export const timed = <A, E>(
	name: string,
	attributes?: { [key: string]: string | number | boolean }
): ((effect: Effect.Effect<A, E>) => Effect.Effect<{ value: A; duration: number }, E>) => {
	return ((effect) => {
		if (IS_PRODUCTION) {
			return (Effect.map(effect, (value) => ({ value, duration: 0 })));
		}

		const startTime = Date.now();

		return (Effect.map(effect, (value) => {
			const duration = Date.now() - startTime;
			secureLogger.debug(`[timed] ${name} - ${duration}ms`, {
				operation: name,
				duration,
				...attributes
			});
			return ({ value, duration });
		}));
	});
};
