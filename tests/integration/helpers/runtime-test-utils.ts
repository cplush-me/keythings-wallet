import { vi } from 'vitest';
import { Schema, Either } from 'effect';

export const deleteChromeGlobal = () => {
	Reflect.deleteProperty(globalThis, 'chrome');
};

export type QueuedRuntimeResponse =
	| { [key: string]: unknown }
	| ((callback: (response?: unknown) => void) => void);

export const createChromeRuntimeHarness = () => {
	const queuedResponses: QueuedRuntimeResponse[] = [];
	const sentMessages: unknown[] = [];

	const sendMessage = vi.fn(
		(message: unknown, callback?: (response?: unknown) => void) => {
			sentMessages.push(message);
			const next = queuedResponses.shift();

			if (callback) {
				const isCallbackFn = (v: unknown): v is (cb: (response?: unknown) => void) => void =>
					typeof v === 'function';

				if (isCallbackFn(next)) {
					next(callback);
					return;
				}
				callback(next);
			}
		}
	);

	const install = () => {
		const mockRuntime = {
			sendMessage,
			lastError: undefined
		};

		vi.stubGlobal('chrome', {
			runtime: mockRuntime
		});
	};

	const teardown = () => {
		deleteChromeGlobal();
		vi.restoreAllMocks();
	};

	const queueResponse = (response: QueuedRuntimeResponse) => {
		queuedResponses.push(response);
	};

	const queueRuntimeError = (message: string) => {
		queueResponse((callback: (response?: unknown) => void) => {
			// We need to access the global chrome object that we stubbed
			const chromeGlobal: unknown = Reflect.get(globalThis, 'chrome');
			const isChromeWithLastError = (v: unknown): v is { runtime: { lastError?: { message: string }}} =>
				typeof v === 'object' && v !== null && 'runtime' in v;

			if (isChromeWithLastError(chromeGlobal)) {
				chromeGlobal.runtime.lastError = { message };
				callback(undefined);
				Reflect.deleteProperty(chromeGlobal.runtime, 'lastError');
			}
		});
	};

	return ({
		install,
		teardown,
		sendMessage,
		queueResponse,
		queueRuntimeError,
		sentMessages
	});
};

const JsonRpcSuccessSchema = Schema.Struct({
	jsonrpc: Schema.Literal('2.0'),
	id: Schema.Number,
	result: Schema.Unknown.pipe(Schema.filter((u) => u !== undefined))
});

const JsonRpcErrorSchema = Schema.Struct({
	jsonrpc: Schema.Literal('2.0'),
	id: Schema.Number,
	error: Schema.Struct({
		code: Schema.Number,
		message: Schema.String,
		data: Schema.optional(Schema.Unknown)
	})
});


export type JsonRpcResponse =
	| Schema.Schema.Type<typeof JsonRpcSuccessSchema>
	| Schema.Schema.Type<typeof JsonRpcErrorSchema>;

export const parseJsonRpcResponse = (response: unknown): JsonRpcResponse => {
	const success = Schema.decodeUnknownEither(JsonRpcSuccessSchema)(response);
	if (Either.isRight(success)) {
		return (success.right);
	}

	const failure = Schema.decodeUnknownEither(JsonRpcErrorSchema)(response);
	if (Either.isRight(failure)) {
		return (failure.right);
	}

	throw (new Error('Invalid JSON-RPC response: missing result and error properties'));
};
