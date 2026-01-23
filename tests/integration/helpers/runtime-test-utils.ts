import { vi } from 'vitest';
import { z } from 'zod';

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

const JsonRpcSuccessSchema = z.object({
	jsonrpc: z.literal('2.0'),
	id: z.number(),
	result: z.unknown()
});

const JsonRpcErrorSchema = z.object({
	jsonrpc: z.literal('2.0'),
	id: z.number(),
	error: z.object({
		code: z.number(),
		message: z.string(),
		data: z.unknown().optional()
	})
});


export type JsonRpcResponse =
	| z.infer<typeof JsonRpcSuccessSchema>
	| z.infer<typeof JsonRpcErrorSchema>;

export const parseJsonRpcResponse = (response: unknown): JsonRpcResponse => {
	const success = JsonRpcSuccessSchema.safeParse(response);
	if (success.success && Object.prototype.hasOwnProperty.call(success.data, 'result')) {
		return(success.data);
	}

	const failure = JsonRpcErrorSchema.safeParse(response);
	if (failure.success && Object.prototype.hasOwnProperty.call(failure.data, 'error')) {
		return(failure.data);
	}

	throw(new Error('Invalid JSON-RPC response: missing result and error properties'));
};
