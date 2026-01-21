import { Schema } from 'effect';

export type StorageAccessMode = 'public' | 'private';

export interface StorageAccessInfo {
	mode: StorageAccessMode;
	description: string;
}

export const StorageAccountSchema = Schema.Struct({
	address: Schema.String,
	name: Schema.String,
	description: Schema.String,
	metadata: Schema.optional(Schema.String),
	permissions: Schema.optional(Schema.Array(Schema.String)),
	createdAt: Schema.optional(Schema.Number)
});

export type StorageAccount = Schema.Schema.Type<typeof StorageAccountSchema>;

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
