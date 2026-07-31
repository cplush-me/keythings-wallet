import { Schema, Either } from 'effect';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { secureLogger } from '~/lib/secure-logger';

const CACHE_KEY_STORAGE_KEY = 'keeta.session.messaging-cache-key';
const CACHE_KEY_VERSION = 1;
const CACHE_KEY_BYTES = 32;
const CACHE_IV_BYTES = 12;
const CACHE_ENVELOPE_PREFIX = 'mcache_v1:';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const CacheKeyEnvelopeSchema = Schema.Struct({
	version: Schema.Literal(CACHE_KEY_VERSION),
	keyId: Schema.String.pipe(Schema.minLength(1)),
	keyB64: Schema.String.pipe(Schema.minLength(1)),
	createdAt: Schema.Number.pipe(Schema.int())
});

type CacheKeyEnvelope = Schema.Schema.Type<typeof CacheKeyEnvelopeSchema>;

type CacheKeyState = {
	key: CryptoKey;
	keyId: string;
	createdAt: number;
};

type StorageArea = chrome.storage.StorageArea;
type ChromeStorageWithSession = typeof chrome.storage & { session?: StorageArea };

const getSessionStorage = (): StorageArea | null => {
	const storage: ChromeStorageWithSession = chrome.storage;
	return (storage.session ?? null);
};

const toBase64 = (bytes: Uint8Array): string => {
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return (btoa(binary));
};

const fromBase64 = (base64: string): Uint8Array | null => {
	try {
		const binary = atob(base64);
		const bytes = new Uint8Array(binary.length);
		for (let i = 0; i < binary.length; i += 1) {
			bytes[i] = binary.charCodeAt(i);
		}
		return (bytes);
	} catch {
		return (null);
	}
};

const toBase64Url = (bytes: Uint8Array): string =>
	toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

const fromBase64Url = (value: string): Uint8Array | null => {
	let base64 = value.replace(/-/g, '+').replace(/_/g, '/');
	while (base64.length % 4) {
		base64 += '=';
	}
	return (fromBase64(base64));
};

const toCryptoBuffer = (view: Uint8Array): ArrayBuffer => {
	if (view.buffer instanceof ArrayBuffer && view.byteOffset === 0 && view.byteLength === view.buffer.byteLength) {
		return (view.buffer);
	}

	return (view.slice().buffer);
};

let cacheKeyState: CacheKeyState | null = null;

const importCacheKey = async (keyBytes: Uint8Array): Promise<CryptoKey> => (
	await crypto.subtle.importKey(
		'raw',
		toCryptoBuffer(keyBytes),
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	)
);

const readCacheKeyEnvelope = async (): Promise<CacheKeyEnvelope | null> => {
	const sessionArea = getSessionStorage();
	if (!sessionArea) {
		return (null);
	}

	try {
		const result = await sessionArea.get<{ [CACHE_KEY_STORAGE_KEY]?: unknown }>([CACHE_KEY_STORAGE_KEY]);
		const candidate = result[CACHE_KEY_STORAGE_KEY];
		if (candidate === undefined) {
			return (null);
		}

		const parsed = Schema.validateEither(CacheKeyEnvelopeSchema)(candidate);
		if (Either.isLeft(parsed)) {
			await sessionArea.remove([CACHE_KEY_STORAGE_KEY]);
			return (null);
		}

		return (parsed.right);
	} catch {
		secureLogger.warn('Messaging cache key: failed to read session storage');
		return (null);
	}
};

const persistCacheKeyEnvelope = async (envelope: CacheKeyEnvelope): Promise<void> => {
	const sessionArea = getSessionStorage();
	if (!sessionArea) {
		return;
	}

	try {
		await sessionArea.set({ [CACHE_KEY_STORAGE_KEY]: envelope });
	} catch {
		secureLogger.warn('Messaging cache key: failed to persist session key');
	}
};

const loadMessagingCacheKey = async (): Promise<CacheKeyState | null> => {
	if (cacheKeyState) {
		return (cacheKeyState);
	}

	const envelope = await readCacheKeyEnvelope();
	if (!envelope) {
		return (null);
	}

	const keyBytes = fromBase64Url(envelope.keyB64);
	if (keyBytes?.length !== CACHE_KEY_BYTES) {
		return (null);
	}

	try {
		const key = await importCacheKey(keyBytes);
		cacheKeyState = { key, keyId: envelope.keyId, createdAt: envelope.createdAt };
		return (cacheKeyState);
	} catch {
		secureLogger.warn('Messaging cache key: failed to import key');
		return (null);
	} finally {
		keyBytes.fill(0);
	}
};

const resolveMessagingCacheKey = async (): Promise<CacheKeyState | null> => {
	const existing = await loadMessagingCacheKey();
	if (existing) {
		return (existing);
	}

	const keyBytes = crypto.getRandomValues(new Uint8Array(CACHE_KEY_BYTES));
	const keyIdBytes = crypto.getRandomValues(new Uint8Array(8));
	const keyId = toBase64Url(keyIdBytes);

	try {
		const key = await importCacheKey(keyBytes);
		const envelope: CacheKeyEnvelope = {
			version: CACHE_KEY_VERSION,
			keyId,
			keyB64: toBase64Url(keyBytes),
			createdAt: Date.now()
		};
		cacheKeyState = { key, keyId, createdAt: envelope.createdAt };
		await persistCacheKeyEnvelope(envelope);
		return (cacheKeyState);
	} catch {
		secureLogger.warn('Messaging cache key: failed to generate key');
		return (null);
	} finally {
		keyBytes.fill(0);
		keyIdBytes.fill(0);
	}
};

const SEED_KEY_INFO = 'keeta.messaging-cache.key.v2';
const SEED_KEY_ID_INFO = 'keeta.messaging-cache.keyid.v2';
const SEED_KEY_ID_BYTES = 8;
const SEED_KEY_ID_PREFIX = 's2-';

/**
 * Derive the cache key deterministically from the wallet seed.
 *
 * The random key above lives in chrome.storage.session, which the browser
 * wipes on restart — and the sender's plaintext exists NOWHERE else: the
 * on-chain memo is ECIES to the recipient with an ephemeral key that is
 * zeroed after packing, so the sender cannot re-decrypt their own messages
 * from chain. A session-scoped key therefore made own chat history
 * self-destruct on every browser restart, rendering as raw v7m blobs.
 *
 * Deriving from the seed stores no key material at rest at all: it is
 * recomputed after unlock, the deterministic keyId matches rows written in
 * any earlier session, and a locked wallet keeps the cache as unreadable
 * as the funds. Domain-separated from every other seed use via the info
 * strings. The envelope is still mirrored to session storage so a service
 * worker restart mid-session finds it without waiting for the next unlock.
 */
export const initMessagingCacheKeyFromSeed = async (seed: Uint8Array): Promise<void> => {
	const keyBytes = hkdf(sha256, seed, undefined, encoder.encode(SEED_KEY_INFO), CACHE_KEY_BYTES);
	const keyIdBytes = hkdf(sha256, seed, undefined, encoder.encode(SEED_KEY_ID_INFO), SEED_KEY_ID_BYTES);
	const keyId = `${SEED_KEY_ID_PREFIX}${toBase64Url(keyIdBytes)}`;

	if (cacheKeyState?.keyId === keyId) {
		keyBytes.fill(0);
		keyIdBytes.fill(0);
		return;
	}

	try {
		const key = await importCacheKey(keyBytes);
		const envelope: CacheKeyEnvelope = {
			version: CACHE_KEY_VERSION,
			keyId,
			keyB64: toBase64Url(keyBytes),
			createdAt: Date.now()
		};
		cacheKeyState = { key, keyId, createdAt: envelope.createdAt };
		await persistCacheKeyEnvelope(envelope);
	} catch {
		secureLogger.warn('Messaging cache key: failed to derive seed key');
	} finally {
		keyBytes.fill(0);
		keyIdBytes.fill(0);
	}
};

/** Exposed for tests: the keyId the given seed derives to. */
export const messagingCacheKeyIdForSeed = (seed: Uint8Array): string => {
	const keyIdBytes = hkdf(sha256, seed, undefined, encoder.encode(SEED_KEY_ID_INFO), SEED_KEY_ID_BYTES);
	const keyId = `${SEED_KEY_ID_PREFIX}${toBase64Url(keyIdBytes)}`;
	keyIdBytes.fill(0);
	return (keyId);
};

export const clearMessagingCacheKey = async (): Promise<void> => {
	cacheKeyState = null;
	const sessionArea = getSessionStorage();
	if (!sessionArea) {
		return;
	}
	try {
		await sessionArea.remove([CACHE_KEY_STORAGE_KEY]);
	} catch {
		secureLogger.warn('Messaging cache key: failed to clear session key');
	}
};

export const isMessagingCacheEnvelope = (payload: string): boolean =>
	payload.startsWith(CACHE_ENVELOPE_PREFIX);

const encodeCacheEnvelope = (keyId: string, iv: Uint8Array, ciphertext: Uint8Array): string =>
	`${CACHE_ENVELOPE_PREFIX}${keyId}:${toBase64Url(iv)}:${toBase64Url(ciphertext)}`;

const decodeCacheEnvelope = (payload: string): { keyId: string; iv: Uint8Array; ciphertext: Uint8Array } | null => {
	if (!isMessagingCacheEnvelope(payload)) {
		return (null);
	}

	const trimmed = payload.slice(CACHE_ENVELOPE_PREFIX.length);
	const parts = trimmed.split(':');
	if (parts.length !== 3) {
		return (null);
	}

	const [keyId, ivB64, ciphertextB64] = parts;
	if (!keyId || !ivB64 || !ciphertextB64) {
		return (null);
	}

	const iv = fromBase64Url(ivB64);
	const ciphertext = fromBase64Url(ciphertextB64);
	if (!iv || !ciphertext || iv.length !== CACHE_IV_BYTES) {
		return (null);
	}

	return ({ keyId, iv, ciphertext });
};

const decryptMessagingCachePayload = async (payload: string): Promise<string | null> => {
	const envelope = decodeCacheEnvelope(payload);
	if (!envelope) {
		return (null);
	}

	const cacheKey = await loadMessagingCacheKey();
	if (cacheKey?.keyId !== envelope.keyId) {
		return (null);
	}

	try {
		const plaintext = await crypto.subtle.decrypt(
			{ name: 'AES-GCM', iv: envelope.iv },
			cacheKey.key,
			envelope.ciphertext
		);
		return (decoder.decode(plaintext));
	} catch {
		return (null);
	}
};

export const encryptMessagingCachePayload = async (plaintext: string): Promise<string | null> => {
	const cacheKey = await resolveMessagingCacheKey();
	if (!cacheKey) {
		return (null);
	}

	const iv = crypto.getRandomValues(new Uint8Array(CACHE_IV_BYTES));
	try {
		const ciphertext = await crypto.subtle.encrypt(
			{ name: 'AES-GCM', iv },
			cacheKey.key,
			encoder.encode(plaintext)
		);
		return (encodeCacheEnvelope(cacheKey.keyId, iv, new Uint8Array(ciphertext)));
	} catch {
		return (null);
	}
};

export const readMessagingCachePayload = async (
	payload: string
): Promise<{ plaintext: string | null; encrypted: string | null; status: 'encrypted' | 'legacy' | 'invalid' }> => {
	if (isMessagingCacheEnvelope(payload)) {
		const plaintext = await decryptMessagingCachePayload(payload);
		if (!plaintext) {
			return ({ plaintext: null, encrypted: null, status: 'invalid' });
		}
		return ({ plaintext, encrypted: payload, status: 'encrypted' });
	}

	const encrypted = await encryptMessagingCachePayload(payload);
	if (!encrypted) {
		return ({ plaintext: null, encrypted: null, status: 'invalid' });
	}
	return ({ plaintext: payload, encrypted, status: 'legacy' });
};
