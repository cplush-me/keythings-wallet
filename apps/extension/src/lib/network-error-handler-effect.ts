/* eslint-disable @typescript-eslint/no-deprecated */
import { Duration, Effect, Schedule } from 'effect';
import { NetworkErrorHandler } from './network-error-handler';

type RetryOptions = {
	maxRetries?: number;
	baseDelayMs?: number;
	maxDelayMs?: number;
};

const DEFAULT_RETRY_OPTIONS: Required<RetryOptions> = {
	maxRetries: 3,
	baseDelayMs: 1000,
	maxDelayMs: 10000
};

const getErrorMessage = (error: unknown): string => {
	if (error instanceof Error) {
		return (error.message);
	}
	if (typeof error === 'string') {
		return (error);
	}
	if (error && typeof error === 'object') {
		const m: unknown = Reflect.get(error, 'message');
		if (typeof m === 'string') {
			return (m);
		}
	}
	return (String(error));
};

const isRetryableError = (error: unknown): boolean =>
	NetworkErrorHandler.isRetryableError(getErrorMessage(error));

export const buildNetworkRetrySchedule = (options: RetryOptions = {}) => {
	const maxRetries = options.maxRetries ?? DEFAULT_RETRY_OPTIONS.maxRetries;
	const baseDelayMs = options.baseDelayMs ?? DEFAULT_RETRY_OPTIONS.baseDelayMs;
	const maxDelayMs = options.maxDelayMs ?? DEFAULT_RETRY_OPTIONS.maxDelayMs;

	const backoff = Schedule.exponential(baseDelayMs).pipe(
		Schedule.modifyDelay((_out, duration) =>
			Duration.millis(Math.min(Duration.toMillis(duration), maxDelayMs))
		)
	);

	return (backoff.pipe(
		Schedule.intersect(Schedule.recurs(maxRetries)),
		Schedule.intersect(Schedule.recurWhile((error: unknown) => isRetryableError(error)))
	));
};

export const retryNetworkEffect = <A, E, R>(
	effect: Effect.Effect<A, E, R>,
	options: RetryOptions = {}
): Effect.Effect<A, E, R> =>
	Effect.retry(effect, buildNetworkRetrySchedule(options));

export const retryNetworkOperationEffect = <A>(
	operation: () => Promise<A>,
	options: RetryOptions = {}
): Effect.Effect<A, unknown> =>
	retryNetworkEffect(
		Effect.tryPromise({
			try: operation,
			catch: (error) => error
		}),
		options
	);

