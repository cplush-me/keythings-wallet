import { dappRequestStore } from '../lib/dapp-request-store';
import {
	addDappRequestEffect,
	getAllDappRequestsEffect,
	initializeDappRequestStoreEffect,
	provideDappRequestStore,
	removeDappRequestEffect
} from '../lib/dapp-request-store-effect';
import { secureLogger } from '../lib/secure-logger';
import type { PendingDappRequest } from '../types/dapp-requests';
import { runBackgroundEffect } from './effect-runtime';

type PendingDappRequestMap = { [key: string]: PendingDappRequest };

export const initializePendingDappRequestStore = (): void => {
	const store = dappRequestStore as unknown as { initialize?: () => Promise<void> } | undefined;
	if (store && typeof store.initialize === 'function') {
		void runBackgroundEffect(provideDappRequestStore(initializeDappRequestStoreEffect())).catch((error: unknown) => {
			secureLogger.error('Failed to initialize dapp request store:', error);
		});
		return;
	}

	// In test environments or unusual contexts, the store may be stubbed or unavailable.
	// Log a warning instead of throwing so origin allowlist and other tests can run.
	secureLogger.warn('Dapp request store is not available; pending dapp request persistence is disabled in this context');
};

const getPendingDappRequestsMap = async (): Promise<PendingDappRequestMap> => {
	try {
		const requests = await runBackgroundEffect(
			provideDappRequestStore(getAllDappRequestsEffect())
		);
		return (Object.fromEntries(requests.map((request) => [request.id, request])));
	} catch {
		secureLogger.warn('Failed to read pending dapp requests');
		return ({});
	}
};

export const listPendingDappRequests = async (): Promise<PendingDappRequest[]> => {
	const requests = await getPendingDappRequestsMap();
	const sorted = Object.values(requests).sort((a, b) => a.createdAt - b.createdAt);
	return (sorted);
};

export const getPendingDappRequest = async (requestId: string): Promise<PendingDappRequest | null> => {
	const requests = await getPendingDappRequestsMap();
	return (requests[requestId] ?? null);
};

export const persistPendingDappRequest = async (request: PendingDappRequest): Promise<void> => {
	await runBackgroundEffect(
		provideDappRequestStore(addDappRequestEffect(request))
	);
};

export const removePendingDappRequest = async (requestId: string): Promise<void> => {
	await runBackgroundEffect(
		provideDappRequestStore(removeDappRequestEffect(requestId))
	);
};
