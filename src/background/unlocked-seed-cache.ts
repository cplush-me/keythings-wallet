import { secureStoreGet, secureStoreRemove, secureStoreSet } from '../lib/secure-store';
import type { NormalisedStoredSecret, StoredSecret } from '../lib/secure-store';
import { UNLOCKED_SEED_SESSION_KEY } from '../lib/session-keys';
import { safeParseJson } from '../lib/safe-json';
import { secureLogger } from '../lib/secure-logger';
import { z } from 'zod';

const SESSION_WRAP_KEY_ID = 'keeta.session.wrap-key';
const SESSION_WRAP_KEY_SECRET_VERSION = 1;
const UNLOCKED_SEED_ENVELOPE_VERSION = 1;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toBase64 = (data: Uint8Array) => btoa(String.fromCharCode(...data));
const fromBase64 = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

const toCryptoBuffer = (view: Uint8Array): ArrayBuffer => {
  if (view.buffer instanceof ArrayBuffer && view.byteOffset === 0 && view.byteLength === view.buffer.byteLength) {
    return(view.buffer);
  }

  return(view.slice().buffer);
};

const WrapKeySchema = z.object({
  keyB64: z.string().min(1),
  createdAt: z.number().int()
});

type WrapKeyPayload = z.infer<typeof WrapKeySchema>;

const SeedEnvelopeSchema = z.object({
  version: z.literal(UNLOCKED_SEED_ENVELOPE_VERSION),
  keyId: z.literal(SESSION_WRAP_KEY_ID),
  ivB64: z.string().min(1),
  ciphertextB64: z.string().min(1),
  createdAt: z.number().int(),
  expiresAt: z.number().int().nullable()
});

type SeedEnvelope = z.infer<typeof SeedEnvelopeSchema>;

const LegacySeedArraySchema = z.array(z.number().int().min(0).max(255));

type StorageArea = chrome.storage.StorageArea;

const normaliseSessionArea = (): StorageArea | null => {
  const storage = chrome.storage as unknown as { session?: StorageArea };
  return(storage.session ?? null);
};

const getFallbackStorageArea = (): StorageArea => chrome.storage.local;

const createStoredSecretFromPayload = (payload: unknown): StoredSecret => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = encoder.encode(JSON.stringify(payload));

  return({
    version: SESSION_WRAP_KEY_SECRET_VERSION,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    dataB64: toBase64(bytes)
  } satisfies StoredSecret);
};

const decodeStoredSecretPayload = <T>(secret: NormalisedStoredSecret, schema: z.ZodType<T>, context: string): T | null => {
  const rawBytes = fromBase64(secret.dataB64);
  const decoded = decoder.decode(rawBytes);
  const parsed = safeParseJson(decoded, schema, context);
  if (!parsed.success) {
    return(null);
  }

  return(parsed.data);
};

const storeWrapKey = async (keyBytes: Uint8Array): Promise<void> => {
  const payload: WrapKeyPayload = {
    keyB64: toBase64(keyBytes),
    createdAt: Date.now()
  };

  await secureStoreSet(SESSION_WRAP_KEY_ID, createStoredSecretFromPayload(payload));
};

const getWrapKey = async (): Promise<CryptoKey | null> => {
  const stored = await secureStoreGet(SESSION_WRAP_KEY_ID);
  if (!stored) {
    return(null);
  }

  const payload = decodeStoredSecretPayload(stored, WrapKeySchema, 'UnlockedSeedCache.getWrapKey');
  if (!payload) {
    await secureStoreRemove(SESSION_WRAP_KEY_ID);
    return(null);
  }

  const keyBytes = fromBase64(payload.keyB64);
  try {
    return(await crypto.subtle.importKey('raw', toCryptoBuffer(keyBytes), 'AES-GCM', false, ['encrypt', 'decrypt']));
  } catch (error) {
    secureLogger.warn('[KeetaWallet] Failed to import session wrap key:', error);
    await secureStoreRemove(SESSION_WRAP_KEY_ID);
    return(null);
  } finally {
    keyBytes.fill(0);
  }
};

const clearWrapKey = async (): Promise<void> => {
  await secureStoreRemove(SESSION_WRAP_KEY_ID);
};

export const clearUnlockedSeedCache = async (): Promise<void> => {
  const sessionArea = normaliseSessionArea();
  const fallbackArea = getFallbackStorageArea();

  try {
    await sessionArea?.remove?.([UNLOCKED_SEED_SESSION_KEY]);
  } catch (error) {
    secureLogger.warn('[KeetaWallet] Failed to clear unlocked seed envelope from session storage:', error);
  }

  try {
    await fallbackArea.remove([UNLOCKED_SEED_SESSION_KEY]);
  } catch (error) {
    secureLogger.warn('[KeetaWallet] Failed to clear unlocked seed envelope from local storage:', error);
  }

  try {
    await clearWrapKey();
  } catch (error) {
    secureLogger.warn('[KeetaWallet] Failed to clear session wrap key:', error);
  }
};

const writeEnvelopeToStorage = async (envelope: SeedEnvelope): Promise<void> => {
  const sessionArea = normaliseSessionArea();

  if (sessionArea) {
    try {
      await sessionArea.set({ [UNLOCKED_SEED_SESSION_KEY]: envelope });
      return;
    } catch (error) {
      secureLogger.warn('[KeetaWallet] Failed to persist unlocked seed envelope in session storage:', error);
    }
  }

  try {
    await getFallbackStorageArea().set({ [UNLOCKED_SEED_SESSION_KEY]: envelope });
  } catch (error) {
    secureLogger.warn('[KeetaWallet] Failed to persist unlocked seed envelope in local storage:', error);
    throw(error instanceof Error ? error : new Error('Failed to persist unlocked seed envelope'));
  }
};

const clearInvalidEnvelope = async (
  area: StorageArea,
  label: 'session' | 'local'
): Promise<void> => {
  try {
    await area.remove([UNLOCKED_SEED_SESSION_KEY]);
  } catch (error) {
    secureLogger.warn(`[KeetaWallet] Failed to clear invalid unlocked seed envelope from ${label} storage:`, error);
  }
};

const readEnvelopeFromArea = async (
  area: StorageArea,
  label: 'session' | 'local'
): Promise<SeedEnvelope | null> => {
  try {
    const result = await area.get<{ [UNLOCKED_SEED_SESSION_KEY]?: unknown }>([UNLOCKED_SEED_SESSION_KEY]);
    const candidate = result[UNLOCKED_SEED_SESSION_KEY];

    if (candidate === undefined) {
      return(null);
    }

    if (Array.isArray(candidate)) {
      const legacy = LegacySeedArraySchema.safeParse(candidate);
      if (legacy.success) {
        await clearInvalidEnvelope(area, label);
      }
      return(null);
    }

    const parsed = SeedEnvelopeSchema.safeParse(candidate);
    if (!parsed.success) {
      await clearInvalidEnvelope(area, label);
      return(null);
    }

    return(parsed.data);
  } catch (error) {
    secureLogger.warn(`[KeetaWallet] Failed to read unlocked seed envelope from ${label} storage:`, error);
    return(null);
  }
};

const readEnvelopeFromStorage = async (): Promise<SeedEnvelope | null> => {
  const sessionArea = normaliseSessionArea();
  if (sessionArea) {
    const sessionEnvelope = await readEnvelopeFromArea(sessionArea, 'session');
    if (sessionEnvelope) {
      return(sessionEnvelope);
    }
  }

  return(await readEnvelopeFromArea(getFallbackStorageArea(), 'local'));
};

export const persistUnlockedSeedCache = async (
  seed: Uint8Array,
  expiresAt: number | null,
  allowPersistence: boolean
): Promise<void> => {
  await clearUnlockedSeedCache();

  if (!allowPersistence) {
    secureLogger.debug('[KeetaWallet] Skipped persisting unlocked seed - persistence disabled');
    return;
  }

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
    throw(error);
  } finally {
    wrapKeyBytes.fill(0);
  }
};

export const restoreUnlockedSeedCache = async (
  allowPersistence: boolean
): Promise<{ seed: Uint8Array; expiresAt: number | null } | null> => {
  if (!allowPersistence) {
    await clearUnlockedSeedCache();
    return(null);
  }

  const envelope = await readEnvelopeFromStorage();
  if (!envelope) {
    return(null);
  }

  const wrapKey = await getWrapKey();
  if (!wrapKey) {
    return(null);
  }

  const iv = fromBase64(envelope.ivB64);
  const ciphertext = fromBase64(envelope.ciphertextB64);

  try {
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, wrapKey, ciphertext);
    const seed = new Uint8Array(plaintext);
    return({ seed, expiresAt: envelope.expiresAt });
  } catch (error) {
    secureLogger.warn('[KeetaWallet] Failed to decrypt unlocked seed envelope:', error);
    return(null);
  }
};
