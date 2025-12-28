import { Context, Data, Effect, Layer } from 'effect';
import type { PendingDappRequest } from '../types/dapp-requests';
import { dappRequestStore } from './dapp-request-store';

export class DappRequestStoreError extends Data.TaggedError('DappRequestStoreError')<{
	operation: string;
	cause?: unknown;
}> {}

export interface DappRequestStoreService {
	initialize: () => Effect.Effect<void, DappRequestStoreError>;
	addRequest: (request: PendingDappRequest) => Effect.Effect<void, DappRequestStoreError>;
	getRequest: (id: string) => Effect.Effect<PendingDappRequest | null, DappRequestStoreError>;
	getAllRequests: () => Effect.Effect<PendingDappRequest[], DappRequestStoreError>;
	removeRequest: (id: string) => Effect.Effect<void, DappRequestStoreError>;
	clearAll: () => Effect.Effect<void, DappRequestStoreError>;
}

export const DappRequestStoreServiceTag = Context.GenericTag<DappRequestStoreService>('DappRequestStoreService');

const effectify = <A>(operation: string, action: () => Promise<A>): Effect.Effect<A, DappRequestStoreError> =>
	Effect.tryPromise({
		try: action,
		catch: (cause) => new DappRequestStoreError({ operation, cause })
	});

export const dappRequestStoreServiceLive: DappRequestStoreService = {
	initialize: () => effectify('initialize', () => dappRequestStore.initialize()),
	addRequest: (request) => effectify('addRequest', () => dappRequestStore.addRequest(request)),
	getRequest: (id) => effectify('getRequest', () => dappRequestStore.getRequest(id)),
	getAllRequests: () => effectify('getAllRequests', () => dappRequestStore.getAllRequests()),
	removeRequest: (id) => effectify('removeRequest', () => dappRequestStore.removeRequest(id)),
	clearAll: () => effectify('clearAll', () => dappRequestStore.clearAll())
};

export const dappRequestStoreLayer = Layer.succeed(DappRequestStoreServiceTag, dappRequestStoreServiceLive);

export const provideDappRequestStore = <A>(
	effect: Effect.Effect<A, DappRequestStoreError, DappRequestStoreService>
): Effect.Effect<A, DappRequestStoreError> =>
	Effect.provide(effect, dappRequestStoreLayer);

export const initializeDappRequestStoreEffect = () =>
	DappRequestStoreServiceTag.pipe(Effect.flatMap((service) => service.initialize()));

export const addDappRequestEffect = (request: PendingDappRequest) =>
	DappRequestStoreServiceTag.pipe(Effect.flatMap((service) => service.addRequest(request)));

export const getDappRequestEffect = (id: string) =>
	DappRequestStoreServiceTag.pipe(Effect.flatMap((service) => service.getRequest(id)));

export const getAllDappRequestsEffect = () =>
	DappRequestStoreServiceTag.pipe(Effect.flatMap((service) => service.getAllRequests()));

export const removeDappRequestEffect = (id: string) =>
	DappRequestStoreServiceTag.pipe(Effect.flatMap((service) => service.removeRequest(id)));

export const clearAllDappRequestsEffect = () =>
	DappRequestStoreServiceTag.pipe(Effect.flatMap((service) => service.clearAll()));
