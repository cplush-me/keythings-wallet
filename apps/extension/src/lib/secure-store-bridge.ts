import type { DecryptedSecret, NormalisedStoredSecret, StoredSecret } from './secure-store';

export const SECURE_STORE_MESSAGE = 'keeta:secure-store:request';

export type SecureStoreOperation = 'secureStoreGet' | 'secureStoreSet' | 'secureStoreRemove' | 'encryptSeed' | 'decryptSeed' | 'migrateStoredSecret';

export const SECURE_STORE_OPERATIONS: readonly SecureStoreOperation[] = [
	'secureStoreGet',
	'secureStoreSet',
	'secureStoreRemove',
	'encryptSeed',
	'decryptSeed',
	'migrateStoredSecret'
];

export type SecureStoreOperationMap = {
	secureStoreGet: {
		payload: { key: string };
		result: NormalisedStoredSecret | null;
	};
	secureStoreSet: {
		payload: { key: string; secret: StoredSecret };
		result: null;
	};
	secureStoreRemove: {
		payload: { key: string };
		result: null;
	};
	encryptSeed: {
		payload: { seed: Uint8Array; password: string; mnemonic?: string };
		result: StoredSecret;
	};
	decryptSeed: {
		payload: { secret: NormalisedStoredSecret; password: string };
		result: DecryptedSecret;
	};
	migrateStoredSecret: {
		payload: { key: string; password: string; secret: DecryptedSecret };
		result: null;
	};
};

export type OperationPayload<T extends SecureStoreOperation> = SecureStoreOperationMap[T]['payload'];

export type OperationResult<T extends SecureStoreOperation> = SecureStoreOperationMap[T]['result'];

export type SecureStoreRequest<T extends SecureStoreOperation = SecureStoreOperation> = {
	type: typeof SECURE_STORE_MESSAGE;
	requestId: string;
	operation: T;
	payload: OperationPayload<T>;
};

export type SecureStoreResponse<T extends SecureStoreOperation = SecureStoreOperation> =
	| { requestId: string; ok: true; result: OperationResult<T> }
	| { requestId: string; ok: false; error?: string };

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isSecureStoreOperation = (value: unknown): value is SecureStoreOperation =>
	typeof value === 'string' && SECURE_STORE_OPERATIONS.some((operation) => operation === value);

export const isSecureStoreRequest = (value: unknown): value is SecureStoreRequest => {
	if (!isRecord(value)) {
		return (false);
	}

	if (value.type !== SECURE_STORE_MESSAGE) {
		return (false);
	}

	if (typeof value.requestId !== 'string') {
		return (false);
	}

	if (!isSecureStoreOperation(value.operation)) {
		return (false);
	}

	return ('payload' in value);
};

export type { DecryptedSecret, NormalisedStoredSecret, StoredSecret };
