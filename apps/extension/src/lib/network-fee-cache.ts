import { db, type NetworkFeeQuoteDB } from './db';
import type { BuilderNetworkFeeSummary } from '~/types/dapp-requests';
import { secureLogger } from './secure-logger';
import { z } from '~/lib/zod-config';

const NETWORK_FEE_TTL_MS = 5 * 60 * 1000; // 5 minutes

type NetworkKey = 'test' | 'main';

const memoryCache = new Map<NetworkKey, NetworkFeeQuoteDB>();

const NetworkFeeQuoteSchema = z.object({
	network: z.enum(['test', 'main']),
	amount: z.string(),
	formatted: z.string(),
	token: z.string().nullable(),
	decimalPlaces: z.number(),
	fieldType: z.literal('decimalPlaces').default('decimalPlaces'),
	ticker: z.string(),
	updatedAt: z.number()
});

const isExpired = (entry: Pick<NetworkFeeQuoteDB, 'updatedAt'>): boolean =>
	Date.now() - entry.updatedAt > NETWORK_FEE_TTL_MS;

const toSummary = (entry: NetworkFeeQuoteDB): BuilderNetworkFeeSummary => ({
	amount: entry.amount,
	formatted: entry.formatted,
	token: entry.token,
	decimalPlaces: entry.decimalPlaces,
	fieldType: entry.fieldType,
	ticker: entry.ticker
});

const canBroadcast = (): boolean =>
	typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function';

const broadcast = (type: 'NETWORK_FEE_UPDATED' | 'NETWORK_FEE_INVALIDATED', network: NetworkKey): void => {
	if (!canBroadcast()) {
		return;
	}
	try {
		void chrome.runtime.sendMessage({ type, payload: { network }});
	} catch (error) {
		secureLogger.debug('networkFeeCache.broadcastFailed', error);
	}
};

export async function getCachedNetworkFee(
	network: NetworkKey
): Promise<BuilderNetworkFeeSummary | null> {
	const memoryEntry = memoryCache.get(network);
	if (memoryEntry) {
		if (isExpired(memoryEntry)) {
			memoryCache.delete(network);
		} else {
			return(toSummary(memoryEntry));
		}
	}

	try {
		const entry = await db.networkFees.get(network);
		if (!entry) {
			return(null);
		}

		const parsed = NetworkFeeQuoteSchema.safeParse(entry);
		if (!parsed.success) {
			secureLogger.warn('networkFeeCache.invalidEntry', { error: parsed.error });
			await db.networkFees.delete(network);
			return(null);
		}

		if (isExpired(parsed.data)) {
			await db.networkFees.delete(network);
			return(null);
		}

		memoryCache.set(network, parsed.data);
		return(toSummary(parsed.data));
	} catch (error) {
		secureLogger.warn('networkFeeCache.readFailed', error);
		return(null);
	}
}

export async function setCachedNetworkFee(
	network: NetworkKey,
	summary: BuilderNetworkFeeSummary
): Promise<void> {
	const record: NetworkFeeQuoteDB = {
		...summary,
		network,
		updatedAt: Date.now()
	};

	memoryCache.set(network, record);

	try {
		await db.networkFees.put(record);
	} catch (error) {
		secureLogger.warn('networkFeeCache.writeFailed', error);
	}

	broadcast('NETWORK_FEE_UPDATED', network);
}

export async function invalidateCachedNetworkFee(network: NetworkKey): Promise<void> {
	memoryCache.delete(network);
	try {
		await db.networkFees.delete(network);
	} catch (error) {
		secureLogger.warn('networkFeeCache.invalidateFailed', error);
	}

	broadcast('NETWORK_FEE_INVALIDATED', network);
}
