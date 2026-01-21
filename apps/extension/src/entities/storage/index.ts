
import { Schema } from 'effect';

export const StorageIdSchema = Schema.String;
export type StorageId = Schema.Schema.Type<typeof StorageIdSchema>;

export const StorageNameSchema = Schema.String.pipe(Schema.minLength(1), Schema.maxLength(100));
export type StorageName = Schema.Schema.Type<typeof StorageNameSchema>;

export const StorageSchema = Schema.Struct({
	id: StorageIdSchema,
	name: StorageNameSchema,
	ownerId: Schema.String,
	metadata: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
	createdAt: Schema.Number,
	updatedAt: Schema.Number,
	isPublic: Schema.Boolean
});
export type Storage = Schema.Schema.Type<typeof StorageSchema>;

export const StorageAccountSchema = Schema.Struct({
	storageId: StorageIdSchema,
	accountId: Schema.String,
	role: Schema.Union(
		Schema.Literal('owner'),
		Schema.Literal('admin'),
		Schema.Literal('approved'),
		Schema.Literal('blocked')
	),
	permissions: Schema.Array(Schema.String),
	addedAt: Schema.Number
});
export type StorageAccount = Schema.Schema.Type<typeof StorageAccountSchema>;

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

