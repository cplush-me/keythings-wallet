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
    } as HistoryRecord;

    return {
        network,
        accountAddress,
        tokenAddress,
        timestamp,
        data: fullRecord,
        fingerprint: transactionHash // Crucial for deduplication when the real record arrives
    };
}

// Operation types (mapped from SDK/Core if possible, otherwise hardcoded)
// These should match what numericToCanonicalOperationType expects or what the UI handles.
// Based on typical Keeta SDK values (need to verify if these are stable):
export const OPERATION_TYPES = {
    SEND: 1,
    RECEIVE: 2, // Usually not generated locally as "Receive" but "Send" from other perspective
    TOKEN_CREATE: 3, // Example, need to verify
    MINT: 5,
    BURN: 6,
    DISTRIBUTE: 7, // Modify supply/balance
    // ... others
};

// We might need to fetch the actual types from the SDK if they are exported.
// For now, we will rely on the caller to provide the correct type or use a best-guess if we can import them.
