import { Context, Data, Effect, Layer } from 'effect';
import type { UserClient } from '~/lib/platform/keetanet-client';
import type { KeetaDatabase } from '~/lib/db';
import { MessagingService } from './messaging-service';

export class MessagingServiceError extends Data.TaggedError('MessagingServiceError')<{
	operation: string;
	cause?: unknown;
}> {}

export interface MessagingServiceEffect {
	syncMessages: (limit?: number) => Effect.Effect<void, MessagingServiceError>;
}

export const MessagingServiceTag = Context.GenericTag<MessagingServiceEffect>('MessagingService');

const effectify = <A>(operation: string, action: () => Promise<A>): Effect.Effect<A, MessagingServiceError> =>
	Effect.tryPromise({
		try: action,
		catch: (cause) => new MessagingServiceError({ operation, cause })
	});

const makeMessagingService = (
	client: UserClient,
	db: KeetaDatabase,
	ownerAddress: string,
	ownerSeed?: Uint8Array
): Effect.Effect<MessagingServiceEffect> =>
	Effect.sync(() => {
		const service = new MessagingService(client, db, ownerAddress, ownerSeed);
		return ({
			syncMessages: (limit) => effectify('syncMessages', () => service.syncMessages(limit))
		});
	});

export const makeMessagingServiceLayer = (
	client: UserClient,
	db: KeetaDatabase,
	ownerAddress: string,
	ownerSeed?: Uint8Array
) => Layer.effect(MessagingServiceTag, makeMessagingService(client, db, ownerAddress, ownerSeed));

export const syncMessagesEffect = (limit?: number) =>
	MessagingServiceTag.pipe(Effect.flatMap((service) => service.syncMessages(limit)));
