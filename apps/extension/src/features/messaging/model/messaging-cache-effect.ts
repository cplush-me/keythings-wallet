import { Context, Data, Effect, Layer } from 'effect';
import type { ConversationCacheDB, MessageCacheDB } from '~/lib/db';
import {
	clearMessagingCache,
	enforceMessagingCacheRetention,
	safeParseConversationCacheEntries,
	safeParseMessageCacheEntries
} from './messaging-cache';

export class MessagingCacheError extends Data.TaggedError('MessagingCacheError')<{
	operation: string;
	cause?: unknown;
}> {}

export interface MessagingCacheService {
	enforceRetention: () => Effect.Effect<void, MessagingCacheError>;
	parseMessages: (values: unknown[]) => Effect.Effect<MessageCacheDB[], MessagingCacheError>;
	parseConversations: (values: unknown[]) => Effect.Effect<ConversationCacheDB[], MessagingCacheError>;
	clear: () => Effect.Effect<void, MessagingCacheError>;
}

export const MessagingCacheServiceTag = Context.GenericTag<MessagingCacheService>('MessagingCacheService');

const effectifyAsync = <A>(operation: string, action: () => Promise<A>): Effect.Effect<A, MessagingCacheError> =>
	Effect.tryPromise({
		try: action,
		catch: (cause) => new MessagingCacheError({ operation, cause })
	});

const effectifySync = <A>(operation: string, action: () => A): Effect.Effect<A, MessagingCacheError> =>
	Effect.try({
		try: action,
		catch: (cause) => new MessagingCacheError({ operation, cause })
	});

export const messagingCacheServiceLive: MessagingCacheService = {
	enforceRetention: () => effectifyAsync('enforceMessagingCacheRetention', () => enforceMessagingCacheRetention()),
	parseMessages: (values) => effectifySync('safeParseMessageCacheEntries', () => safeParseMessageCacheEntries(values)),
	parseConversations: (values) => effectifySync('safeParseConversationCacheEntries', () => safeParseConversationCacheEntries(values)),
	clear: () => effectifyAsync('clearMessagingCache', () => clearMessagingCache())
};

export const messagingCacheLayer = Layer.succeed(MessagingCacheServiceTag, messagingCacheServiceLive);

export const provideMessagingCache = <A>(
	effect: Effect.Effect<A, MessagingCacheError, MessagingCacheService>
): Effect.Effect<A, MessagingCacheError> =>
	Effect.provide(effect, messagingCacheLayer);

export const enforceMessagingCacheRetentionEffect = () =>
	MessagingCacheServiceTag.pipe(Effect.flatMap((service) => service.enforceRetention()));

export const safeParseMessageCacheEntriesEffect = (values: unknown[]) =>
	MessagingCacheServiceTag.pipe(Effect.flatMap((service) => service.parseMessages(values)));

export const safeParseConversationCacheEntriesEffect = (values: unknown[]) =>
	MessagingCacheServiceTag.pipe(Effect.flatMap((service) => service.parseConversations(values)));

export const clearMessagingCacheEffect = () =>
	MessagingCacheServiceTag.pipe(Effect.flatMap((service) => service.clear()));
