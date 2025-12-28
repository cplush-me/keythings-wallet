import { Context, Effect, Layer, Ref } from 'effect';
import { secureLogger } from './secure-logger';
import type { CircuitBreakerOptions, CircuitBreakerState } from './circuit-breaker';

const DEFAULT_CIRCUIT_BREAKER_OPTIONS: CircuitBreakerOptions = {
	failureThreshold: 5,
	recoveryTimeout: 30000,
	monitoringPeriod: 60000,
	halfOpenMaxCalls: 3
};

const createCircuitBreakerState = (): CircuitBreakerState => ({
	isOpen: false,
	failureCount: 0,
	lastFailureTime: 0,
	nextAttemptTime: 0
});

const resolveCircuitBreakerOptions = (options?: Partial<CircuitBreakerOptions>): CircuitBreakerOptions => ({
	...DEFAULT_CIRCUIT_BREAKER_OPTIONS,
	...options
});

export interface CircuitBreakerService {
	canExecute: () => Effect.Effect<boolean>;
	onSuccess: () => Effect.Effect<void>;
	onFailure: () => Effect.Effect<void>;
	getState: () => Effect.Effect<CircuitBreakerState>;
	reset: () => Effect.Effect<void>;
}

export const CircuitBreakerServiceTag = Context.GenericTag<CircuitBreakerService>('CircuitBreakerService');

export const makeCircuitBreakerService = (
	name: string,
	options: Partial<CircuitBreakerOptions> = {},
	now: () => number = Date.now
): Effect.Effect<CircuitBreakerService> =>
	Effect.gen(function* (_ignore) {
		const resolvedOptions = resolveCircuitBreakerOptions(options);
		const stateRef = yield* Ref.make<CircuitBreakerState>(createCircuitBreakerState());

		const canExecute = (): Effect.Effect<boolean> =>
			Ref.modify(stateRef, (state) => {
				const nowValue = now();
				if (!state.isOpen) {
					return ([{ allowed: true, didRecover: false }, state]);
				}

				if (nowValue >= state.nextAttemptTime) {
					return ([
						{ allowed: true, didRecover: true },
						{ ...state, isOpen: false, failureCount: 0 }
					]);
				}

				return ([{ allowed: false, didRecover: false }, state]);
			}).pipe(
				Effect.tap(({ didRecover }) =>
					didRecover
						? Effect.sync(() => { secureLogger.debug(`Circuit breaker ${name} attempting recovery`); })
						: Effect.succeed(undefined)),
				Effect.map(({ allowed }) => allowed)
			);

		const onSuccess = (): Effect.Effect<void> =>
			Ref.modify(stateRef, (state) => {
				if (state.isOpen) {
					return ([true, { ...state, isOpen: false, failureCount: 0 }]);
				}
				return ([false, state]);
			}).pipe(
				Effect.tap((didClose) =>
					didClose
						? Effect.sync(() => { secureLogger.debug(`Circuit breaker ${name} closed after success`); })
						: Effect.succeed(undefined)),
				Effect.asVoid
			);

		const onFailure = (): Effect.Effect<void> =>
			Ref.modify(stateRef, (state) => {
				const nowValue = now();
				const failureCount = state.failureCount + 1;
				const shouldOpen = failureCount >= resolvedOptions.failureThreshold;
				const nextState: CircuitBreakerState = {
					...state,
					failureCount,
					lastFailureTime: nowValue,
					isOpen: shouldOpen ? true : state.isOpen,
					nextAttemptTime: shouldOpen ? nowValue + resolvedOptions.recoveryTimeout : state.nextAttemptTime
				};
				return ([{ shouldOpen, failureCount }, nextState]);
			}).pipe(
				Effect.tap(({ shouldOpen, failureCount }) =>
					shouldOpen
						? Effect.sync(() => {
							secureLogger.warn(`Circuit breaker ${name} opened due to ${failureCount} failures`);
						})
						: Effect.succeed(undefined)),
				Effect.asVoid
			);

		const getState = (): Effect.Effect<CircuitBreakerState> =>
			Ref.get(stateRef).pipe(Effect.map((state) => ({ ...state })));

		const reset = (): Effect.Effect<void> =>
			Ref.set(stateRef, createCircuitBreakerState()).pipe(
				Effect.tap(() => Effect.sync(() => { secureLogger.debug(`Circuit breaker ${name} reset`); }))
			);

		return ({
			canExecute,
			onSuccess,
			onFailure,
			getState,
			reset
		});
	});

export const makeCircuitBreakerLayer = (
	name: string,
	options: Partial<CircuitBreakerOptions> = {},
	now: () => number = Date.now
) => Layer.effect(CircuitBreakerServiceTag, makeCircuitBreakerService(name, options, now));

export type RequestThrottlerStatus = {
	active: number;
	queued: number;
	maxConcurrent: number;
};

export interface RequestThrottlerService {
	execute: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
	getStatus: () => Effect.Effect<RequestThrottlerStatus>;
}

export const RequestThrottlerServiceTag = Context.GenericTag<RequestThrottlerService>('RequestThrottlerService');

export const makeRequestThrottlerService = (
	maxConcurrent: number = 3
): Effect.Effect<RequestThrottlerService> =>
	Effect.gen(function* (_ignore) {
		const semaphore = yield* Effect.makeSemaphore(maxConcurrent);
		const statusRef = yield* Ref.make<RequestThrottlerStatus>({
			active: 0,
			queued: 0,
			maxConcurrent
		});

		const acquire = Ref.update(statusRef, (state) => ({
			...state,
			queued: state.queued + 1
		})).pipe(
			Effect.zipRight(semaphore.take(1)),
			Effect.tap(() =>
				Ref.update(statusRef, (state) => ({
					...state,
					queued: Math.max(0, state.queued - 1),
					active: state.active + 1
				}))
			),
			Effect.asVoid
		);

		const release = semaphore.release(1).pipe(
			Effect.tap(() =>
				Ref.update(statusRef, (state) => ({
					...state,
					active: Math.max(0, state.active - 1)
				}))
			),
			Effect.asVoid
		);

		const execute = <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
			Effect.uninterruptibleMask((
				restore: <AX, EX, RX>(restoreEffect: Effect.Effect<AX, EX, RX>) => Effect.Effect<AX, EX, RX>
			) =>
				Effect.acquireUseRelease(
					acquire,
					() => restore(effect),
					(_ignoreResource, _ignoreExit) => release
				)
			);

		const getStatus = (): Effect.Effect<RequestThrottlerStatus> => Ref.get(statusRef);

		return ({
			execute,
			getStatus
		});
	});

export const makeRequestThrottlerLayer = (maxConcurrent: number = 3) =>
	Layer.effect(RequestThrottlerServiceTag, makeRequestThrottlerService(maxConcurrent));
