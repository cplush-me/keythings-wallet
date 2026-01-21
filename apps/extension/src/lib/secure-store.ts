import { argon2idAsync } from '@noble/hashes/argon2.js';
import { Schema, Either, Context, Data, Effect } from 'effect';
import { hexStringToBytes, normaliseMnemonic, normaliseSeedString, seedBytesToString } from './keeta-utils';
import { secureLogger } from './secure-logger';
import { safeParseJson } from './safe-json';

export type StoredSecret = {
	saltB64: string;
	ivB64: string;
	dataB64: string;
	version?: number;
};

export type NormalisedStoredSecret = StoredSecret & {
	/**
   * Legacy plaintext mnemonic retained only in memory so that we can migrate existing
   * installations away from insecure storage formats.
   */
	legacyMnemonic?: string;
};

type SecretPayloadV2 = {
	seedHex: string;
	mnemonic?: string;
	createdAt?: number;
};

type SecureStoreErrorKind = 'db' | 'crypto';

export class SecureStoreOperationError extends Data.TaggedError('SecureStoreOperationError')<{
	operation: string;
	kind: SecureStoreErrorKind;
	cause?: unknown;
}> { }

export type SecureStoreEffectError = SecureStoreOperationError;

export type DecryptedSecret = {
	seed: Uint8Array;
	seedHex: string;
	mnemonic?: string;
	/** Indicates whether the stored record needs to be rewritten without legacy fields. */
	needsMigration: boolean;
};

export const SECURE_STORE_SECRET_MISSING = 'secure-store:secret-missing';

export interface SecureStoreService {
	get: (key: string) => Effect.Effect<NormalisedStoredSecret | null, SecureStoreEffectError>;
	set: (key: string, secret: StoredSecret) => Effect.Effect<void, SecureStoreEffectError>;
	remove: (key: string) => Effect.Effect<void, SecureStoreEffectError>;
	encrypt: (seed: Uint8Array, password: string, mnemonic?: string) => Effect.Effect<StoredSecret, SecureStoreEffectError>;
	decrypt: (secret: NormalisedStoredSecret, password: string) => Effect.Effect<DecryptedSecret, SecureStoreEffectError>;
	migrate: (key: string, password: string, decrypted: DecryptedSecret) => Effect.Effect<void, SecureStoreEffectError>;
}

export const SecureStoreServiceTag = Context.GenericTag<SecureStoreService>('SecureStoreService');

// Type guard for checking if a value is a plain object (used for metadata parsing)
const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toCryptoBuffer = (view: Uint8Array): ArrayBuffer => {
	if (view.buffer instanceof ArrayBuffer && view.byteOffset === 0 && view.byteLength === view.buffer.byteLength) {
		return (view.buffer);
	}

	return (view.slice().buffer);
};

/**
 * Argon2id Key Derivation Parameters
 *
 * Configured for balanced security and responsiveness on extension unlock.
 * Mirrors the v0.4.0 baseline: 32 MiB, 2 iterations, single-threaded.
 */
type Argon2Params = {
	memoryKiB: number;
	iterations: number;
	parallelism: number;
	dkLen: number;
};

const ARGON2_PARAMS: Argon2Params = {
	/** Memory cost in kibibytes (32 MiB) */
	memoryKiB: 32768,
	/** Iteration count (time cost) */
	iterations: 2,
	parallelism: 1,
	dkLen: 32
};


const toBase64 = (data: Uint8Array) => btoa(String.fromCharCode(...data));
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const toTrimmedString = (value: unknown): string | null =>
	typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;

const normaliseStoredSecret = (candidate: unknown): NormalisedStoredSecret | null => {
	if (!isRecord(candidate)) {
		return (null);
	}

	const saltB64 = toTrimmedString(candidate.saltB64);
	const ivB64 = toTrimmedString(candidate.ivB64);
	const dataB64 = toTrimmedString(candidate.dataB64);

	if (!saltB64 || !ivB64 || !dataB64) {
		return (null);
	}

	const secret: NormalisedStoredSecret = {
		saltB64,
		ivB64,
		dataB64
	};

	if (typeof candidate.version === 'number' && Number.isFinite(candidate.version)) {
		secret.version = candidate.version;
	}

	if (typeof candidate.originalMnemonic === 'string') {
		const value = String(candidate.originalMnemonic).trim();
		if (value.length > 0) {
			secret.legacyMnemonic = value;
		}
	}

	return (secret);
};

const DB_NAME = 'keythings-secure-store';
const DB_VERSION = 1;
const SECRETS_STORE = 'secrets';
const KEYS_STORE = 'keys';
const MASTER_KEY_ID = 'master-key';
const STORAGE_KEY_PREFIX = 'keeta.secret.';

type MasterKeyRecord = {
	id: string;
	key: CryptoKey;
	createdAt: number;
};

type SecretRecord = {
	keyId: string;
	iv: ArrayBuffer;
	ciphertext: ArrayBuffer;
	createdAt: number;
	metadata?: {
		version?: number;
	};
};

let dbPromise: Promise<IDBDatabase> | null = null;

const openDatabase = (): Promise<IDBDatabase> => {
	if (dbPromise) {
		return (dbPromise);
	}

	dbPromise = new Promise((resolve, reject) => {
		const request: IDBOpenDBRequest = indexedDB.open(DB_NAME, DB_VERSION);

		request.onerror = () => {
			reject(request.error ?? new Error('Failed to open secure storage database'));
		};

		request.onsuccess = () => {
			resolve(request.result);
		};

		request.onupgradeneeded = () => {
			const db = request.result;
			if (!db.objectStoreNames.contains(SECRETS_STORE)) {
				db.createObjectStore(SECRETS_STORE, { keyPath: 'keyId' });
			}
			if (!db.objectStoreNames.contains(KEYS_STORE)) {
				db.createObjectStore(KEYS_STORE, { keyPath: 'id' });
			}
		};
	});

	return (dbPromise);
};

const runRequest = (request: IDBRequest<unknown>): Promise<unknown> =>
	new Promise((resolve, reject) => {
		request.onerror = () => reject(request.error ?? new Error('Secure storage request failed'));
		request.onsuccess = () => resolve(request.result);
	});

const MasterKeyRecordSchema = Schema.Struct({
	id: Schema.String,
	key: Schema.instanceOf(CryptoKey),
	createdAt: Schema.Number
});

const getMasterKey = async (): Promise<CryptoKey> => {
	const db = await openDatabase();

	const existingRaw = await runRequest(
		db.transaction(KEYS_STORE, 'readonly').objectStore(KEYS_STORE).get(MASTER_KEY_ID)
	);

	const existingResult = Schema.decodeUnknownEither(MasterKeyRecordSchema)(existingRaw);
	const existing = Either.isRight(existingResult) ? existingResult.right : null;

	if (existing?.key) {
		return (existing.key);
	}

	const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
		'encrypt',
		'decrypt'
	]);

	const tx = db.transaction(KEYS_STORE, 'readwrite');
	const store = tx.objectStore(KEYS_STORE);
	const record: MasterKeyRecord = {
		id: MASTER_KEY_ID,
		key,
		createdAt: Date.now()
	};
	store.put(record);
	await new Promise<void>((resolve, reject) => {
		tx.onerror = () => reject(tx.error ?? new Error('Failed to store master key'));
		tx.oncomplete = () => resolve();
	});

	return (key);
};

export const StoredSecretSchema = Schema.Struct({
	saltB64: Schema.String.pipe(Schema.minLength(1)),
	ivB64: Schema.String.pipe(Schema.minLength(1)),
	dataB64: Schema.String.pipe(Schema.minLength(1)),
	version: Schema.optional(Schema.Number.pipe(Schema.int()))
});

const serializeSecret = (secret: StoredSecret): Uint8Array => {
	const payload = JSON.stringify(secret);
	return (encoder.encode(payload));
};

const deserializeSecret = (data: Uint8Array): StoredSecret | null => {
	const decoded = decoder.decode(data);
	const result = safeParseJson(decoded, StoredSecretSchema, 'SecureStore.deserializeSecret');
	if (Either.isLeft(result)) {
		return (null);
	}

	return (result.right);
};

const SecretPayloadSchema = Schema.Struct({
	seedHex: Schema.String.pipe(Schema.minLength(1)),
	mnemonic: Schema.optional(Schema.String),
	createdAt: Schema.optional(Schema.Number.pipe(Schema.int()))
});

const legacyStorageAvailable = () => typeof chrome !== 'undefined' && !!chrome.storage?.local;

const getLegacySecret = async (key: string): Promise<StoredSecret | null> => {
	if (!legacyStorageAvailable()) {
		return (null);
	}

	return (await new Promise((resolve) => {
		chrome.storage.local.get(key, (items) => {
			const candidate = normaliseStoredSecret(items?.[key]);
			if (!candidate) {
				resolve(null);
				return;
			}

			resolve({
				saltB64: candidate.saltB64,
				ivB64: candidate.ivB64,
				dataB64: candidate.dataB64,
				version: candidate.version
			});
		});
	}));
};

const removeLegacySecret = async (key: string): Promise<void> => {
	if (!legacyStorageAvailable()) {
		return;
	}

	await new Promise<void>((resolve) => {
		chrome.storage.local.remove(key, () => resolve());
	});
};

const storeSecretRecord = async (record: SecretRecord): Promise<void> => {
	const db = await openDatabase();
	const tx = db.transaction(SECRETS_STORE, 'readwrite');
	tx.objectStore(SECRETS_STORE).put(record);
	await new Promise<void>((resolve, reject) => {
		tx.onerror = () => reject(tx.error ?? new Error('Failed to persist secure secret'));
		tx.oncomplete = () => resolve();
	});
};

const bufferSchema = Schema.instanceOf(ArrayBuffer);

const SecretRecordSchema = Schema.Struct({
	keyId: Schema.String,
	iv: bufferSchema,
	ciphertext: bufferSchema,
	createdAt: Schema.Number,
	metadata: Schema.optional(
		Schema.Struct({
			version: Schema.optional(Schema.Number)
		})
	)
});

const getSecretRecord = async (keyId: string): Promise<SecretRecord | undefined> => {
	const db = await openDatabase();
	const rawResult = await runRequest(
		db.transaction(SECRETS_STORE, 'readonly').objectStore(SECRETS_STORE).get(keyId)
	);

	const result = Schema.decodeUnknownEither(SecretRecordSchema)(rawResult);
	return (Either.isRight(result) ? result.right : undefined);
};

const deleteSecretRecord = async (keyId: string): Promise<void> => {
	const db = await openDatabase();
	const tx = db.transaction(SECRETS_STORE, 'readwrite');
	tx.objectStore(SECRETS_STORE).delete(keyId);
	await new Promise<void>((resolve, reject) => {
		tx.onerror = () => reject(tx.error ?? new Error('Failed to delete secure secret'));
		tx.oncomplete = () => resolve();
	});
};

async function deriveKey(password: string, salt: Uint8Array) {
	const enc = new TextEncoder();
	const pw = enc.encode(password);
	let keyBytes: Uint8Array | null = null;
	try {
		// Yield control before expensive Argon2id hashing to ensure UI remains responsive
		await new Promise(resolve => setTimeout(resolve, 0));

		keyBytes = await argon2idAsync(pw, salt, {
			m: ARGON2_PARAMS.memoryKiB,
			t: ARGON2_PARAMS.iterations,
			p: ARGON2_PARAMS.parallelism,
			dkLen: ARGON2_PARAMS.dkLen
		});

		// Yield control after hashing to ensure UI updates
		await new Promise(resolve => setTimeout(resolve, 0));

		// import as CryptoKey
		return (await crypto.subtle.importKey('raw', toCryptoBuffer(keyBytes), { name: 'AES-GCM', length: 256 }, false, [
			'encrypt',
			'decrypt'
		]));
	} finally {
		if (keyBytes) {
			keyBytes.fill(0);
		}
		pw.fill(0);
	}
}

async function secureStoreSetInternal(key: string, secret: StoredSecret) {
	const masterKey = await getMasterKey();
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const payload = serializeSecret(secret);
	const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toCryptoBuffer(iv) }, masterKey, toCryptoBuffer(payload));

	await storeSecretRecord({
		keyId: `${STORAGE_KEY_PREFIX}${key}`,
		iv: toCryptoBuffer(iv),
		ciphertext,
		createdAt: Date.now(),
		metadata: {
			version: secret.version
		}
	});

	await removeLegacySecret(`${STORAGE_KEY_PREFIX}${key}`);
}

async function encryptSeedInternal(seed: Uint8Array, password: string, mnemonic?: string): Promise<StoredSecret> {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const key = await deriveKey(password, salt);

	const payload: SecretPayloadV2 = {
		seedHex: seedBytesToString(seed),
		mnemonic: mnemonic ? normaliseMnemonic(mnemonic) : undefined,
		createdAt: Date.now()
	};
	const payloadBytes = encoder.encode(JSON.stringify(payload));
	const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: toCryptoBuffer(iv) }, key, toCryptoBuffer(payloadBytes));

	return ({
		version: 2,
		saltB64: toBase64(salt),
		ivB64: toBase64(iv),
		dataB64: toBase64(new Uint8Array(ct))
	});
}

async function decryptSeedInternal(
	stored: NormalisedStoredSecret,
	password: string
): Promise<DecryptedSecret> {
	const salt = fromBase64(stored.saltB64);
	const iv = fromBase64(stored.ivB64);
	const data = fromBase64(stored.dataB64);
	const key = await deriveKey(password, salt);
	const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: toCryptoBuffer(iv) }, key, toCryptoBuffer(data));
	const view = new Uint8Array(pt);

	const decoded = decoder.decode(view);
	const result = safeParseJson(decoded, SecretPayloadSchema, 'SecureStore.decryptSeed');
	if (Either.isRight(result)) {
		const payload = result.right;
		const normalisedSeed = normaliseSeedString(payload.seedHex);
		const seedBytes = hexStringToBytes(normalisedSeed);
		const mnemonic = payload.mnemonic ? normaliseMnemonic(payload.mnemonic) : undefined;
		view.fill(0);
		return ({
			seed: seedBytes,
			seedHex: normalisedSeed,
			mnemonic,
			needsMigration: Boolean(stored.legacyMnemonic)
		});
	}

	const seedCopy = new Uint8Array(view);
	const seedHex = seedBytesToString(seedCopy);
	view.fill(0);
	return ({
		seed: seedCopy,
		seedHex,
		mnemonic: stored.legacyMnemonic ? normaliseMnemonic(stored.legacyMnemonic) : undefined,
		needsMigration: true
	});
}

async function migrateStoredSecretInternal(
	key: string,
	password: string,
	decrypted: DecryptedSecret
): Promise<void> {
	if (!decrypted.needsMigration) {
		return;
	}

	const seedCopy = new Uint8Array(decrypted.seed);
	try {
		const updatedSecret = await encryptSeedInternal(seedCopy, password, decrypted.mnemonic);
		await secureStoreSetInternal(key, updatedSecret);
	} finally {
		seedCopy.fill(0);
	}
}

async function secureStoreGetInternal(key: string): Promise<NormalisedStoredSecret | null> {
	const record = await getSecretRecord(`${STORAGE_KEY_PREFIX}${key}`);
	if (!record) {
		const legacy = await getLegacySecret(`${STORAGE_KEY_PREFIX}${key}`);
		if (!legacy) {
			return (null);
		}

		await secureStoreSetInternal(key, legacy);
		return (normaliseStoredSecret(legacy));
	}

	const masterKey = await getMasterKey();
	try {
		const decrypted = await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: record.iv },
			masterKey,
			record.ciphertext
		);

		const stored = deserializeSecret(new Uint8Array(decrypted));
		if (!stored) {
			secureLogger.warn('Secure storage contained invalid secret payload');
			return (null);
		}

		return (normaliseStoredSecret(stored));
	} catch (error) {
		secureLogger.warn('Failed to decrypt secure storage payload:', error);
		return (null);
	}
}

async function secureStoreRemoveInternal(key: string) {
	await deleteSecretRecord(`${STORAGE_KEY_PREFIX}${key}`);
}

const effectify = <A>(
	operation: string,
	kind: SecureStoreErrorKind,
	action: () => Promise<A>
): Effect.Effect<A, SecureStoreEffectError> =>
	Effect.tryPromise({
		try: action,
		catch: (cause) => new SecureStoreOperationError({ operation, kind, cause })
	});

const secureStoreServiceLive: SecureStoreService = {
	get: (key) => effectify('secureStoreGet', 'db', () => secureStoreGetInternal(key)),
	set: (key, secret) => effectify('secureStoreSet', 'db', () => secureStoreSetInternal(key, secret)),
	remove: (key) => effectify('secureStoreRemove', 'db', () => secureStoreRemoveInternal(key)),
	encrypt: (seed, password, mnemonic) => effectify('encryptSeed', 'crypto', () => encryptSeedInternal(seed, password, mnemonic)),
	decrypt: (secret, password) => effectify('decryptSeed', 'crypto', () => decryptSeedInternal(secret, password)),
	migrate: (key, password, decrypted) => effectify('migrateStoredSecret', 'db', () => migrateStoredSecretInternal(key, password, decrypted))
};

export const provideSecureStore = <A>(
	effect: Effect.Effect<A, SecureStoreEffectError, SecureStoreService>
): Effect.Effect<A, SecureStoreEffectError> => Effect.provideService(effect, SecureStoreServiceTag, secureStoreServiceLive);

export const runSecureStoreEffect = <A>(
	effect: Effect.Effect<A, SecureStoreEffectError, SecureStoreService>
): Promise<A> => Effect.runPromise(provideSecureStore(effect));

export const secureStoreSetEffect = (key: string, secret: StoredSecret) =>
	SecureStoreServiceTag.pipe(Effect.flatMap((service) => service.set(key, secret)));

export const secureStoreSet = (key: string, secret: StoredSecret) =>
	runSecureStoreEffect(secureStoreSetEffect(key, secret));

export const encryptSeedEffect = (seed: Uint8Array, password: string, mnemonic?: string) =>
	SecureStoreServiceTag.pipe(Effect.flatMap((service) => service.encrypt(seed, password, mnemonic)));

export const encryptSeed = (seed: Uint8Array, password: string, mnemonic?: string): Promise<StoredSecret> =>
	runSecureStoreEffect(encryptSeedEffect(seed, password, mnemonic));

export const decryptSeedEffect = (stored: NormalisedStoredSecret, password: string) =>
	SecureStoreServiceTag.pipe(Effect.flatMap((service) => service.decrypt(stored, password)));

export const decryptSeed = (stored: NormalisedStoredSecret, password: string): Promise<DecryptedSecret> =>
	runSecureStoreEffect(decryptSeedEffect(stored, password));

export const migrateStoredSecretEffect = (key: string, password: string, decrypted: DecryptedSecret) =>
	SecureStoreServiceTag.pipe(Effect.flatMap((service) => service.migrate(key, password, decrypted)));

export const migrateStoredSecret = (key: string, password: string, decrypted: DecryptedSecret): Promise<void> =>
	runSecureStoreEffect(migrateStoredSecretEffect(key, password, decrypted));

export const secureStoreGetEffect = (key: string) =>
	SecureStoreServiceTag.pipe(Effect.flatMap((service) => service.get(key)));

export const secureStoreGet = (key: string): Promise<NormalisedStoredSecret | null> =>
	runSecureStoreEffect(secureStoreGetEffect(key));

export const secureStoreRemoveEffect = (key: string) =>
	SecureStoreServiceTag.pipe(Effect.flatMap((service) => service.remove(key)));

export const secureStoreRemove = (key: string): Promise<void> =>
	runSecureStoreEffect(secureStoreRemoveEffect(key));
