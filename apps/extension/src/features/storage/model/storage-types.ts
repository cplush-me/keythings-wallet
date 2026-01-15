import { z } from 'zod';

export type StorageAccessMode = 'public' | 'private';

export interface StorageAccessInfo {
	mode: StorageAccessMode;
	description: string;
}

export const StorageAccountSchema = z.object({
	address: z.string(),
	name: z.string(),
	description: z.string(),
	metadata: z.string().optional(),
	permissions: z.array(z.string()).optional(),
	createdAt: z.number().optional()
});

export type StorageAccount = z.infer<typeof StorageAccountSchema>;

export type StorageCreateParams = {
	name: string;
	description: string;
	metadata: string;
	permissions: string[];
};

export type StorageListFilter = {
	network?: 'test' | 'main';
	searchTerm?: string;
};
