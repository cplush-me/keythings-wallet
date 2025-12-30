import type { HistoryEntryDB } from './db';
import type { HistoryRecord } from './keeta-sdk-service';

/**
 * Creates an optimistic HistoryEntryDB record.
 *
 * @param network The network ('test' or 'main')
 * @param accountAddress The account address (owner of the history)
 * @param transactionHash The transaction hash (used as fingerprint)
 * @param recordData The partial or full HistoryRecord data
 * @param tokenAddress Optional token address associated with the entry
 * @returns A HistoryEntryDB object ready for insertion
 */
export function createOptimisticHistoryEntry(
	network: 'test' | 'main',
	accountAddress: string,
	transactionHash: string,
	recordData: Partial<HistoryRecord> & { type: number },
	tokenAddress?: string
): HistoryEntryDB {
	const timestamp = Date.now();

	// Construct a minimal valid HistoryRecord
	// We cast to HistoryRecord because we might not have all fields,
	// but enough for the UI to render optimistically.
	const fullRecord: HistoryRecord = {
		hash: transactionHash,
		timestamp,
		...recordData
	};

	return ({
		network,
		accountAddress,
		tokenAddress,
		timestamp,
		data: fullRecord,
		fingerprint: transactionHash // Crucial for deduplication when the real record arrives
	});
}

// Operation types (mapped from SDK/Core if possible, otherwise hardcoded)
// These should match what numericToCanonicalOperationType expects or what the UI handles.
// Based on typical Keeta SDK values (need to verify if these are stable):
// Operation types (mapped from wallet-core)
export const OPERATION_TYPES = {
	SEND: 0,
	SET_REP: 1,
	SET_INFO: 2,
	MODIFY_PERMISSIONS: 3,
	CREATE_IDENTIFIER: 4,
	TOKEN_ADMIN_SUPPLY: 5,
	TOKEN_ADMIN_MODIFY_BALANCE: 6,
	RECEIVE: 7
};

// We might need to fetch the actual types from the SDK if they are exported.
// For now, we will rely on the caller to provide the correct type or use a best-guess if we can import them.
