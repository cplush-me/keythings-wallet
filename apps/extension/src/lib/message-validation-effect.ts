import { Effect, Data } from 'effect';
import type * as z from 'zod';

export const MAX_MESSAGE_SIZE = 1024 * 1024;
export const MAX_CONVERSATION_SIZE = 1024 * 1024 * 10;
export const MAX_PARAMS_SIZE = 100_000;

class MessageValidationError extends Data.TaggedError('MessageValidationError') {
	constructor(
		public readonly context: string,
		public readonly message: string
	) {
		super();
	}
}

const validateMessageSize = <T>(data: T, maxSize: number, context: string): Effect.Effect<T, MessageValidationError> => {
	const serialized = JSON.stringify(data);
	if (serialized.length > maxSize) {
		return (Effect.fail(new MessageValidationError(context, `message exceeds maximum size of ${maxSize} bytes`)));
	}
	return (Effect.succeed(data));
};

export const validateIncomingMessage = (
	message: unknown,
	context: string = 'IncomingMessage'
): Effect.Effect<unknown, MessageValidationError> => {
	if (message === null || message === undefined) {
		return (Effect.fail(new MessageValidationError(context, 'message is null or undefined')));
	}

	if (typeof message !== 'object') {
		return (Effect.fail(new MessageValidationError(context, 'message must be an object')));
	}

	if (Array.isArray(message)) {
		return (Effect.fail(new MessageValidationError(context, 'message cannot be an array')));
	}

	return (validateMessageSize(message, MAX_MESSAGE_SIZE, context));
};

export const validateMessageParams = (
	params: unknown,
	context: string = 'MessageParams'
): Effect.Effect<unknown, MessageValidationError> => {
	if (params === null || params === undefined) {
		return (Effect.succeed(params));
	}

	if (typeof params !== 'object') {
		return (Effect.fail(new MessageValidationError(context, 'params must be an object if present')));
	}

	return (validateMessageSize(params, MAX_PARAMS_SIZE, context));
};

export const safeParseWithValidation = <T>(
	schema: z.ZodType<T>,
	raw: unknown,
	context: string
): Effect.Effect<T, MessageValidationError> =>
	Effect.gen(function* () {
		const validated = yield* validateIncomingMessage(raw, context);
		const parsed = schema.safeParse(validated);
		if (!parsed.success) {
			const error = parsed.error;
			let errorMessage = 'validation failed';
			if (error && typeof error === 'object' && 'issues' in error) {
				// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
				const zodError = error as { issues: { message: string }[] };
				const messages: string[] = [];
				for (const issue of zodError.issues) {
					if (issue && typeof issue === 'object') {
						// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
						const msg = (issue as { message?: unknown }).message;
						if (typeof msg === 'string') {
							messages.push(msg);
						}
					}
				}
				if (messages.length > 0) {
					errorMessage = `validation failed - ${messages.join(', ')}`;
				}
			}
			return (yield* Effect.fail(new MessageValidationError(context, errorMessage)));
		}
		return (parsed.data);
	});

export const validateSenderOrigin = (sender: chrome.runtime.MessageSender): Effect.Effect<chrome.runtime.MessageSender, MessageValidationError> =>
	Effect.gen(function* () {
		if (!sender.id) {
			return (yield* Effect.fail(new MessageValidationError('SenderOrigin', 'Message sender missing extension ID')));
		}

		if (sender.id !== chrome.runtime.id) {
			return (yield* Effect.fail(new MessageValidationError('SenderOrigin', 'Message sender has invalid extension ID')));
		}

		const extensionOrigin = chrome.runtime.getURL('').replace(/\/$/, '');

		if (extensionOrigin && sender.origin && sender.origin !== extensionOrigin) {
			if (sender.tab?.id === undefined) {
				return (yield* Effect.fail(new MessageValidationError('SenderOrigin', 'Message sender has invalid origin')));
			}
		}

		return (sender);
	});

export const validateFrame = (sender: chrome.runtime.MessageSender): Effect.Effect<void, MessageValidationError> =>
	Effect.gen(function* () {
		if (sender.tab?.id !== undefined && sender.frameId !== undefined && sender.frameId !== 0) {
			return (yield* Effect.fail(new MessageValidationError('FrameValidation', 'Messages from subframes are not allowed')));
		}
	});

export type { MessageValidationError };
