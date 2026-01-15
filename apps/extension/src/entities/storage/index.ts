
import { z } from 'zod';

export const StorageIdSchema = z.string();
export type StorageId = z.infer<typeof StorageIdSchema>;

export const StorageNameSchema = z.string().min(1).max(100);
export type StorageName = z.infer<typeof StorageNameSchema>;

export const StorageSchema = z.object({
	id: StorageIdSchema,
	name: StorageNameSchema,
	ownerId: z.string(),
	metadata: z.record(z.string(), z.unknown()).optional(),
	createdAt: z.number(),
	updatedAt: z.number(),
	isPublic: z.boolean().default(false)
});
export type Storage = z.infer<typeof StorageSchema>;

export const StorageAccountSchema = z.object({
	storageId: StorageIdSchema,
	accountId: z.string(),
	role: z.enum(['owner', 'admin', 'approved', 'blocked']),
	permissions: z.array(z.string()),
	addedAt: z.number()
});
export type StorageAccount = z.infer<typeof StorageAccountSchema>;

export interface StorageState {
	storages: Storage[];
	accounts: StorageAccount[];
	selectedStorage: Storage | null;
}

export const STORAGE_INITIAL_STATE: StorageState = {
	storages: [],
	accounts: [],
	selectedStorage: null
};

