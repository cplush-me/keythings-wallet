import {
	runSecureStoreEffect,
	secureStoreGetEffect,
	secureStoreRemoveEffect,
	secureStoreSetEffect,
	type NormalisedStoredSecret,
	type StoredSecret
} from '../lib/secure-store';
import { UNLOCKED_SEED_SESSION_KEY } from '../lib/session-keys';
import { safeParseJson } from '../lib/safe-json';
import { secureLogger } from '../lib/secure-logger';
import { Schema, Either } from 'effect';

const SESSION_WRAP_KEY_ID = 'keeta.session.wrap-key';
const SESSION_WRAP_KEY_SECRET_VERSION = 1;
const UNLOCKED_SEED_ENVELOPE_VERSION = 1;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toBase64 = (data: Uint8Array) => btoa(String.fromCharCode(...data));
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const toCryptoBuffer = (view: Uint8Array): ArrayBuffer => {
	if (view.buffer instanceof ArrayBuffer && view.byteOffset === 0 && view.byteLength === view.buffer.byteLength) {
		return (view.buffer);
	}

	return (view.slice().buffer);
};

const WrapKeySchema = Schema.Struct({
	keyB64: Schema.String.pipe(Schema.minLength(1)),
	createdAt: Schema.Number.pipe(Schema.int())
});

type WrapKeyPayload = Schema.Schema.Type<typeof WrapKeySchema>;

const SeedEnvelopeSchema = Schema.Struct({
	version: Schema.Literal(UNLOCKED_SEED_ENVELOPE_VERSION),
	keyId: Schema.Literal(SESSION_WRAP_KEY_ID),
	ivB64: Schema.String.pipe(Schema.minLength(1)),
	ciphertextB64: Schema.String.pipe(Schema.minLength(1)),
	createdAt: Schema.Number.pipe(Schema.int()),
	expiresAt: Schema.NullOr(Schema.Number.pipe(Schema.int()))
});

type SeedEnvelope = Schema.Schema.Type<typeof SeedEnvelopeSchema>;

const LegacySeedArraySchema = Schema.Array(Schema.Number.pipe(Schema.int(), Schema.between(0, 255)));

type StorageArea = chrome.storage.StorageArea;

type ChromeStorageWithSession = typeof chrome.storage & { session?: StorageArea };

const normaliseSessionArea = (): StorageArea | null => {
	const storage: ChromeStorageWithSession = chrome.storage;
	return (storage.session ?? null);
};

const createStoredSecretFromPayload = (payload: unknown): StoredSecret => {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const bytes = encoder.encode(JSON.stringify(payload));

	return ({
		version: SESSION_WRAP_KEY_SECRET_VERSION,
		saltB64: toBase64(salt),
		ivB64: toBase64(iv),
		dataB64: toBase64(bytes)
	} satisfies StoredSecret);
};

const decodeStoredSecretPayload = <A, I>(secret: NormalisedStoredSecret, schema: Schema.Schema<A, I>, context: string): A | null => {
	const rawBytes = fromBase64(secret.dataB64);
	const decoded = decoder.decode(rawBytes);
	const result = safeParseJson(decoded, schema, context);
	if (Either.isLeft(result)) {
		return (null);
	}

	return (result.right);
};

const storeWrapKey = async (keyBytes: Uint8Array): Promise<void> => {
	const payload: WrapKeyPayload = {
		keyB64: toBase64(keyBytes),
		createdAt: Date.now()
	};

	await runSecureStoreEffect(secureStoreSetEffect(SESSION_WRAP_KEY_ID, createStoredSecretFromPayload(payload)));
};

const getWrapKey = async (): Promise<CryptoKey | null> => {
	const stored = await runSecureStoreEffect(secureStoreGetEffect(SESSION_WRAP_KEY_ID));
	if (!stored) {
		return (null);
	}

	const payload = decodeStoredSecretPayload(stored, WrapKeySchema, 'UnlockedSeedCache.getWrapKey');
	if (!payload) {
		await runSecureStoreEffect(secureStoreRemoveEffect(SESSION_WRAP_KEY_ID));
		return (null);
	}

	const keyBytes = fromBase64(payload.keyB64);
	try {
		return (await crypto.subtle.importKey('raw', toCryptoBuffer(keyBytes), 'AES-GCM', false, ['encrypt', 'decrypt']));
	} catch {
		secureLogger.warn('[KeetaWallet] Failed to import session wrap key');
		await runSecureStoreEffect(secureStoreRemoveEffect(SESSION_WRAP_KEY_ID));
		return (null);
	} finally {
		keyBytes.fill(0);
	}
};

const clearWrapKey = async (): Promise<void> => {
	await runSecureStoreEffect(secureStoreRemoveEffect(SESSION_WRAP_KEY_ID));
};

export const clearUnlockedSeedCache = async (): Promise<void> => {
	const sessionArea = normaliseSessionArea();

	try {
		await sessionArea?.remove?.([UNLOCKED_SEED_SESSION_KEY]);
	} catch {
		secureLogger.warn('[KeetaWallet] Failed to clear unlocked seed envelope from session storage');
	}

	try {
		await chrome.storage.local.remove([UNLOCKED_SEED_SESSION_KEY]);
	} catch {
		secureLogger.warn('[KeetaWallet] Failed to clear unlocked seed envelope from local storage');
	}

	try {
		await clearWrapKey();
	} catch {
		secureLogger.warn('[KeetaWallet] Failed to clear session wrap key');
	}
};

const writeEnvelopeToStorage = async (envelope: SeedEnvelope): Promise<void> => {
	const sessionArea = normaliseSessionArea();
	if (!sessionArea) {
		throw (new Error('Session storage unavailable'));
	}

	try {
		await sessionArea.set({ [UNLOCKED_SEED_SESSION_KEY]: envelope });
	} catch (error) {
		secureLogger.warn('[KeetaWallet] Failed to persist unlocked seed envelope in session storage');
		throw (error instanceof Error ? error : new Error('Failed to persist unlocked seed envelope'));
	}
};

const clearInvalidEnvelope = async (
	area: StorageArea,
	label: 'session'
): Promise<void> => {
	try {
		await area.remove([UNLOCKED_SEED_SESSION_KEY]);
	} catch {
		secureLogger.warn(`[KeetaWallet] Failed to clear invalid unlocked seed envelope from ${label} storage`);
	}
};

const readEnvelopeFromArea = async (
	area: StorageArea,
	label: 'session'
): Promise<SeedEnvelope | null> => {
	try {
		const result = await area.get<{ [UNLOCKED_SEED_SESSION_KEY]?: unknown }>([UNLOCKED_SEED_SESSION_KEY]);
		const candidate = result[UNLOCKED_SEED_SESSION_KEY];

		if (candidate === undefined) {
			return (null);
		}

		if (Array.isArray(candidate)) {
			const legacyResult = Schema.decodeUnknownEither(LegacySeedArraySchema)(candidate);
			if (Either.isRight(legacyResult)) {
				await clearInvalidEnvelope(area, label);
			}
			return (null);
		}

		const envelopeResult = Schema.decodeUnknownEither(SeedEnvelopeSchema)(candidate);
		if (Either.isLeft(envelopeResult)) {
			await clearInvalidEnvelope(area, label);
			return (null);
		}

		return (envelopeResult.right);
	} catch {
		secureLogger.warn(`[KeetaWallet] Failed to read unlocked seed envelope from ${label} storage`);
		return (null);
	}
};

const readEnvelopeFromStorage = async (): Promise<SeedEnvelope | null> => {
	const sessionArea = normaliseSessionArea();
	if (!sessionArea) {
		return (null);
	}

	return (await readEnvelopeFromArea(sessionArea, 'session'));
};

export const persistUnlockedSeedCache = async (
	seed: Uint8Array,
	expiresAt: number | null
): Promise<void> => {
	await clearUnlockedSeedCache();

	const wrapKeyBytes = crypto.getRandomValues(new Uint8Array(32));
	try {
		await storeWrapKey(wrapKeyBytes);

		const wrapKey = await crypto.subtle.importKey('raw', toCryptoBuffer(wrapKeyBytes), 'AES-GCM', false, [
			'encrypt',
			'decrypt'
		]);
		const iv = crypto.getRandomValues(new Uint8Array(12));
		const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, toCryptoBuffer(seed));
		const envelope: SeedEnvelope = {
			version: UNLOCKED_SEED_ENVELOPE_VERSION,
			keyId: SESSION_WRAP_KEY_ID,
			ivB64: toBase64(iv),
			ciphertextB64: toBase64(new Uint8Array(ciphertext)),
			createdAt: Date.now(),
			expiresAt: expiresAt ?? null
		};

		await writeEnvelopeToStorage(envelope);
	} catch (error) {
		await clearWrapKey();
		throw (error);
	} finally {
		wrapKeyBytes.fill(0);
	}
};

export const restoreUnlockedSeedCache = async (): Promise<{ seed: Uint8Array; expiresAt: number | null } | null> => {
	const envelope = await readEnvelopeFromStorage();
	if (!envelope) {
		return (null);
	}

	const wrapKey = await getWrapKey();
	if (!wrapKey) {
		return (null);
	}

	const iv = fromBase64(envelope.ivB64);
	const ciphertext = fromBase64(envelope.ciphertextB64);

	try {
		const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, wrapKey, ciphertext);
		const seed = new Uint8Array(plaintext);
		return ({ seed, expiresAt: envelope.expiresAt });
	} catch {
		secureLogger.warn('[KeetaWallet] Failed to decrypt unlocked seed envelope');
		return (null);
	}
};
