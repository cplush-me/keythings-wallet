import type { HistoryEntryDB } from '~/lib/db';
import type { HistoryRecord } from '~/lib/keeta-sdk-service';

export function createOptimisticHistoryEntry(
	network: 'test' | 'main',
	accountAddress: string,
	transactionHash: string,
	recordData: Partial<HistoryRecord> & { type: number },
	tokenAddress?: string
): HistoryEntryDB {
	const timestamp = Date.now();

	const fullRecord: HistoryRecord = {
		hash: transactionHash,
		timestamp,
		...recordData
	} as HistoryRecord;

	return ({
		network,
		accountAddress,
		tokenAddress,
		timestamp,
		data: fullRecord,
		fingerprint: transactionHash
	});
}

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
