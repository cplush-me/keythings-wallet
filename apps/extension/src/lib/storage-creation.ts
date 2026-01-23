import type * as KeetaNet from '~/lib/platform/keetanet-client';
import {
	createStorageAccount as createStorageAccountCore,
	estimateStorageCreationFee as estimateStorageCreationFeeCore
} from '~/features/storage/model/storage-creation';

export interface CreateStorageAccountParams {
	client: KeetaNet.UserClient;
	name: string;
	description: string;
	metadata: string;
	permissions: string[];
}

/**
 * Legacy wrapper for creating a storage account
 * Delegates to the migrated feature model
 */
export async function createStorageAccount(params: CreateStorageAccountParams): Promise<string> {
	return (await createStorageAccountCore(params.client, {
		name: params.name,
		description: params.description,
		metadata: params.metadata,
		permissions: params.permissions
	}));
}

/**
 * Legacy wrapper for estimating storage creation fee
 * Delegates to the migrated feature model
 */
export async function estimateCreateStorageFee(params: CreateStorageAccountParams): Promise<string> {
	return (await estimateStorageCreationFeeCore(params.client, {
		name: params.name,
		description: params.description,
		metadata: params.metadata,
		permissions: params.permissions
	}));
}
