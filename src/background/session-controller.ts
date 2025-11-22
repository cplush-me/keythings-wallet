import { hexStringToBytes, normaliseMnemonic } from '../lib/keeta-utils';
import {
  decryptSeed,
  migrateStoredSecret,
  secureStoreGet,
  secureStoreRemove,
  secureStoreSet,
} from '../lib/secure-store';
import type { NormalisedStoredSecret, StoredSecret } from '../lib/secure-store';
import { SESSION_STORAGE_KEY } from '../lib/session-keys';
import type { WalletMeta } from '../lib/wallet-store';
import { setActiveId } from '../lib/wallet-store';
import { getWalletSettings } from '../lib/settings';
import type {
  SessionControlRequest,
  SessionControlResponse,
  SessionData,
  SessionMismatchReason,
  SessionSecretsSnapshot,
  SessionStateSnapshot,
  SessionUnlockResult,
} from '../lib/session-types';
import type { SessionNetworkName } from '../lib/session-types';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { secureLogger } from '../lib/secure-logger';
import { safeParseJson } from '../lib/safe-json';
import { z } from 'zod';
import {
  clearUnlockedSeedCache,
  persistUnlockedSeedCache,
  restoreUnlockedSeedCache,
} from './unlocked-seed-cache';
import { walletProviderHandler } from './wallet-provider-handler';

declare const process: { env?: Record<string, string | undefined> };

const DEFAULT_LOCK_TIMEOUT_MINUTES = 5;
const MIN_LOCK_TIMEOUT_MINUTES = 1;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION = 60 * 60 * 1000;
const PROGRESSIVE_DELAYS_MS = [0, 1000, 2000, 4000, 8000] as const;

const WALLETS_KEY = 'keeta.wallets.v1';
const LEGACY_SESSION_SEED_KEY = 'keeta.session.seed';
const LOCK_EXPIRY_STORAGE_KEY = 'keeta.session.lock-expiry';
const LOCK_ALARM_NAME = 'keeta.session.auto-lock';

const SECURITY_EVENTS_KEY = 'keeta.security.events';
const MAX_SECURITY_EVENTS = 50;
const SECURITY_EVENT_LOG_VERSION = 1;
const SECURITY_EVENT_SECRET_VERSION = 1;
const MAX_SECURITY_EVENT_DETAIL_ENTRIES = 8;
const SECURITY_EVENT_DETAIL_KEY_MAX_LENGTH = 32;
const SECURITY_EVENT_HASH_PREFIX = 'sha256:';

const securityEventEncoder = new TextEncoder();
const securityEventDecoder = new TextDecoder();

const toBase64 = (view: Uint8Array) => btoa(String.fromCharCode(...view));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
const toHex = (view: Uint8Array) => view.reduce((acc, byte) => acc + byte.toString(16).padStart(2, '0'), '');

// See docs/security/security-event-logging.md for a contributor-facing
// description of the security event pipeline and its privacy constraints.
const SecurityEventInputSchema = z.object({
  event: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9:.-]*$/i),
  details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
});

const SanitizedDetailValueSchema = z.union([z.string().max(80), z.number(), z.boolean()]);
const SanitizedDetailsSchema = z.record(z.string(), SanitizedDetailValueSchema).optional();

const SanitizedSecurityEventSchema = z.object({
  event: z.string().min(1),
  timestamp: z.number().int(),
  details: SanitizedDetailsSchema,
});

type SanitizedSecurityEvent = z.infer<typeof SanitizedSecurityEventSchema>;

const SecurityEventLogSchema = z.object({
  version: z.literal(SECURITY_EVENT_LOG_VERSION),
  events: z.array(SanitizedSecurityEventSchema).max(MAX_SECURITY_EVENTS),
});

type SecurityEventLog = z.infer<typeof SecurityEventLogSchema>;

const createSecurityEventSecret = (log: SecurityEventLog): StoredSecret => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = securityEventEncoder.encode(JSON.stringify(log));

  return {
    version: SECURITY_EVENT_SECRET_VERSION,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    dataB64: toBase64(payload),
  } satisfies StoredSecret;
};

const parseSecurityEventSecret = (
  secret: NormalisedStoredSecret,
): SecurityEventLog | null => {
  const payloadBytes = fromBase64(secret.dataB64);
  const decoded = securityEventDecoder.decode(payloadBytes);
  const parsed = safeParseJson(decoded, SecurityEventLogSchema, 'SessionController.parseSecurityEventLog');
  if (!parsed.success) {
    return null;
  }

  return parsed.data;
};

const normaliseDetailKey = (key: string): string | null => {
  const trimmed = key.trim().toLowerCase();
  if (trimmed.length === 0) {
    return null;
  }

  const sanitized = trimmed.replace(/[^a-z0-9:.-]/g, '-').replace(/-+/g, '-');
  const clipped = sanitized.slice(0, SECURITY_EVENT_DETAIL_KEY_MAX_LENGTH).replace(/^-+/, '').replace(/-+$/, '');
  return clipped.length > 0 ? clipped : null;
};

const hashDetailString = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', securityEventEncoder.encode(value));
  return `${SECURITY_EVENT_HASH_PREFIX}${toHex(new Uint8Array(digest))}`;
};

const sanitizeEventDetails = async (
  details?: Record<string, unknown>,
): Promise<Record<string, string | number | boolean> | undefined> => {
  if (!details) {
    return undefined;
  }

  const sanitized: Record<string, string | number | boolean> = {};
  let processed = 0;

  for (const [rawKey, rawValue] of Object.entries(details)) {
    if (processed >= MAX_SECURITY_EVENT_DETAIL_ENTRIES) {
      break;
    }

    if (typeof rawKey !== 'string') {
      continue;
    }

    const key = normaliseDetailKey(rawKey);
    if (!key) {
      continue;
    }

    if (typeof rawValue === 'string') {
      const trimmed = rawValue.trim();
      if (trimmed.length === 0) {
        continue;
      }
      sanitized[key] = await hashDetailString(trimmed);
    } else if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
      sanitized[key] = Number(rawValue);
    } else if (typeof rawValue === 'boolean') {
      sanitized[key] = rawValue;
    } else {
      continue;
    }

    processed += 1;
  }

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
};

const loadSecurityEventLog = async (): Promise<SecurityEventLog> => {
  const stored = await secureStoreGet(SECURITY_EVENTS_KEY);
  if (!stored) {
    return { version: SECURITY_EVENT_LOG_VERSION, events: [] } satisfies SecurityEventLog;
  }

  const payload = parseSecurityEventSecret(stored);
  if (!payload) {
    await secureStoreRemove(SECURITY_EVENTS_KEY);
    return { version: SECURITY_EVENT_LOG_VERSION, events: [] } satisfies SecurityEventLog;
  }

  return payload;
};

const saveSecurityEventLog = async (log: SecurityEventLog): Promise<void> => {
  const boundedEvents = log.events.slice(0, MAX_SECURITY_EVENTS);
  const payload: SecurityEventLog = { version: SECURITY_EVENT_LOG_VERSION, events: boundedEvents };
  await secureStoreSet(SECURITY_EVENTS_KEY, createSecurityEventSecret(payload));
};

const removePlainSecurityEventLog = async (): Promise<void> => {
  try {
    await chrome.storage.local.remove([SECURITY_EVENTS_KEY]);
  } catch (error) {
    secureLogger.warn('[KeetaWallet] Failed to clear legacy security events log:', error);
  }
};

const recordSecurityEvent = async (
  event: string,
  details?: Record<string, unknown>,
): Promise<void> => {
  const validation = SecurityEventInputSchema.safeParse({ event, details });
  if (!validation.success) {
    secureLogger.warn('[KeetaWallet] Dropped invalid security event payload', {
      issues: validation.error.issues,
    });
    return;
  }

  try {
    const sanitizedDetails = await sanitizeEventDetails(validation.data.details);
    const log = await loadSecurityEventLog();
    const entry: SanitizedSecurityEvent = {
      event: validation.data.event,
      timestamp: Date.now(),
      details: sanitizedDetails,
    };

    const events = [entry, ...log.events];
    if (events.length > MAX_SECURITY_EVENTS) {
      events.length = MAX_SECURITY_EVENTS;
    }

    await saveSecurityEventLog({ version: SECURITY_EVENT_LOG_VERSION, events });
    await removePlainSecurityEventLog();
  } catch (error) {
    secureLogger.warn('[KeetaWallet] Failed to record security event:', error);
  }
};

type SessionStoragePayload = Partial<Record<typeof SESSION_STORAGE_KEY, unknown>>;
type WalletsStoragePayload = Partial<Record<typeof WALLETS_KEY, unknown>>;

type UnlockSuccessPayload = { seed: Uint8Array; mnemonic?: string | null };

type SessionPersistenceShape = SessionData & { nextAttemptAllowedAt?: number | null };
type SessionLockExpiryPayload = Partial<Record<typeof LOCK_EXPIRY_STORAGE_KEY, unknown>>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isWalletMeta = (value: unknown): value is WalletMeta =>
  isRecord(value) &&
  typeof value.id === 'string' &&
  typeof value.name === 'string' &&
  typeof value.address === 'string' &&
  value.address.trim().length > 0;

const resolveNetwork = (value: unknown): SessionNetworkName =>
  value === 'main' ? 'main' : 'test';

const migrateSessionPayload = (raw: unknown): { session: SessionData | null; mutated: boolean } => {
  if (!isRecord(raw)) {
    return { session: null, mutated: false };
  }

  const accountRecord = isRecord(raw.account) ? raw.account : {};
  const publicKeyString = normalizeAccountPublicKey(accountRecord.publicKeyString) ?? '';
  if (publicKeyString.length === 0) {
    return { session: null, mutated: true };
  }

  const network = resolveNetwork(raw.network);
  const failedAttempts = typeof raw.failedAttempts === 'number' ? raw.failedAttempts : 0;
  const lockoutUntil = typeof raw.lockoutUntil === 'number' ? raw.lockoutUntil : null;
  const isLocked = Boolean(raw.isLocked);

  const nextAttemptAllowedAt = typeof raw.nextAttemptAllowedAt === 'number'
    ? raw.nextAttemptAllowedAt
    : null;

  const walletIdRaw = typeof raw.walletId === 'string' ? raw.walletId.trim() : null;

  const session: SessionData = {
    account: { publicKeyString },
    network,
    isLocked,
    failedAttempts,
    lockoutUntil,
    nextAttemptAllowedAt: nextAttemptAllowedAt ?? undefined,
    walletId: walletIdRaw && walletIdRaw.length > 0 ? walletIdRaw : null,
  };

  return { session, mutated: false };
};

const cloneSession = (session: SessionData | null): SessionData | null =>
  session ? ({ ...session, account: { ...session.account } }) : null;

const isTrustedSender = (sender: chrome.runtime.MessageSender): boolean => {
  if (!sender) {
    return false;
  }

  if (!sender.id || sender.id !== chrome.runtime.id) {
    return false;
  }

  if (sender.url) {
    try {
      const url = new URL(sender.url);
      if (url.protocol !== 'chrome-extension:' || url.host !== chrome.runtime.id) {
        return false;
      }
    } catch {
      return false;
    }
  }

  if (sender.origin) {
    try {
      const origin = new URL(sender.origin);
      if (origin.protocol !== 'chrome-extension:' || origin.host !== chrome.runtime.id) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return true;
};

class UnlockSessionPersistenceError extends Error {
  constructor(public readonly cause: unknown) {
    super('Failed to persist unlocked session state');
    this.name = 'UnlockSessionPersistenceError';
  }
}

class SessionController {
  private sessionData: SessionData | null = null;
  private unlockedSeed: Uint8Array | null = null;
  private sessionMnemonic: string | null = null;
  private lockTimeoutMs: number = DEFAULT_LOCK_TIMEOUT_MINUTES * 60 * 1000;
  private lockExpiryTimestamp: number | null = null;
  private timeoutId: ReturnType<typeof setTimeout> | null = null;
  private initialised: Promise<void>;

  constructor() {
    this.initialised = this.initialize();
  }

  private async initialize(): Promise<void> {
    await this.purgeLegacySessionSeed();
    await this.loadSettings();
    await this.loadSession();
  }

  private getSessionStorageArea(): typeof chrome.storage.local | null {
    const storage = chrome.storage as unknown as { session?: typeof chrome.storage.local };
    return storage.session ?? null;
  }

  private async purgeLegacySessionSeed(): Promise<void> {
    try {
      const sessionArea = this.getSessionStorageArea();
      await sessionArea?.remove?.([LEGACY_SESSION_SEED_KEY]);
    } catch {
      const env = typeof process !== 'undefined' ? process.env?.NODE_ENV : undefined;
      if (env !== 'production') {
        // Silently ignore legacy session cleanup errors in non-production builds
      }
    }
  }

  private replaceUnlockedSeed(seed: Uint8Array | null): void {
    if (this.unlockedSeed) {
      this.unlockedSeed.fill(0);
    }
    this.unlockedSeed = seed ? new Uint8Array(seed) : null;
  }

  private async setUnlockedSeed(seed: Uint8Array | null): Promise<void> {
    this.replaceUnlockedSeed(seed);
    try {
      if (seed && seed.length > 0) {
        await persistUnlockedSeedCache(seed, this.lockExpiryTimestamp ?? null);
      } else {
        await clearUnlockedSeedCache();
      }
    } catch (error) {
      secureLogger.warn('[KeetaWallet] Failed to update unlocked seed session cache:', error);
    }
  }

  private async restoreUnlockedSeedFromSessionStorage(): Promise<Uint8Array | null> {
    try {
      const restored = await restoreUnlockedSeedCache();
      if (!restored) {
        return null;
      }

      if (restored.expiresAt !== null && this.lockExpiryTimestamp === null) {
        this.lockExpiryTimestamp = restored.expiresAt;
      }

      return restored.seed;
    } catch (error) {
      secureLogger.warn('[KeetaWallet] Failed to restore unlocked seed from session storage:', error);
      return null;
    }
  }

  private async loadSettings(): Promise<void> {
    try {
      const settings = await getWalletSettings();
      this.setLockTimeoutMinutes(settings.autoLockMinutes, false);
    } catch (error) {
      secureLogger.warn('[KeetaWallet] Failed to load wallet settings for session controller:', error);
      this.setLockTimeoutMinutes(DEFAULT_LOCK_TIMEOUT_MINUTES, false);
    }
  }

  private async loadSession(): Promise<void> {
    try {
      const result = await chrome.storage.local.get<SessionStoragePayload & SessionLockExpiryPayload>([
        SESSION_STORAGE_KEY,
        LOCK_EXPIRY_STORAGE_KEY,
      ]);
      const storedSession = result[SESSION_STORAGE_KEY];
      const rawExpiry = result[LOCK_EXPIRY_STORAGE_KEY];

      let persistedExpiry: number | null = null;
      if (typeof rawExpiry === 'number' && Number.isFinite(rawExpiry) && rawExpiry > 0) {
        persistedExpiry = rawExpiry;
      } else if (rawExpiry !== undefined) {
        try {
          await chrome.storage.local.remove([LOCK_EXPIRY_STORAGE_KEY]);
        } catch (error) {
          secureLogger.warn('[KeetaWallet] Failed to clear invalid lock expiry timestamp:', error);
        }
      }

      this.lockExpiryTimestamp = persistedExpiry;

      if (!storedSession) {
        this.sessionData = null;
        this.sessionMnemonic = null;
        await this.setUnlockedSeed(null);
        await this.clearScheduledLock();
        return;
      }

      const { session } = migrateSessionPayload(storedSession);
      this.sessionData = session;

      if (!session) {
        await this.setUnlockedSeed(null);
        this.sessionMnemonic = null;
        await this.clearScheduledLock();
        return;
      }

      if (session.isLocked) {
        await this.setUnlockedSeed(null);
        this.sessionMnemonic = null;
        await this.clearScheduledLock();
        return;
      }

      const restoredSeed = await this.restoreUnlockedSeedFromSessionStorage();

      if (restoredSeed) {
        try {
          await this.setUnlockedSeed(restoredSeed);
        } finally {
          restoredSeed.fill(0);
        }
        this.sessionMnemonic = null;

        if (persistedExpiry && persistedExpiry <= Date.now()) {
          await this.applyLockSession();
          return;
        }

        await this.scheduleLockTimeout(persistedExpiry ?? undefined);
        return;
      }

      this.sessionData = {
        account: { ...session.account },
        network: session.network,
        isLocked: true,
        failedAttempts: 0,
        lockoutUntil: null,
        nextAttemptAllowedAt: undefined,
        walletId: session.walletId ?? null,
      } satisfies SessionData;

      this.sessionMnemonic = null;
      await this.setUnlockedSeed(null);
      await this.clearScheduledLock();
      await this.saveSessionToStorage();
      await this.notifyLockStateChange(true);
    } catch (error) {
      secureLogger.warn('[KeetaWallet] Failed to load session from storage:', error);
      this.sessionData = null;
      this.sessionMnemonic = null;
      this.lockExpiryTimestamp = null;
      await this.setUnlockedSeed(null);
      await this.clearScheduledLock();
    }
  }

  private async saveSessionToStorage(): Promise<void> {
    if (!this.sessionData) {
      await chrome.storage.local.remove([SESSION_STORAGE_KEY]);
      return;
    }

    const payload: SessionPersistenceShape = {
      ...this.sessionData,
      nextAttemptAllowedAt: this.sessionData.nextAttemptAllowedAt ?? null,
    };

    await chrome.storage.local.set({ [SESSION_STORAGE_KEY]: payload });
  }

  private getStateSnapshot(): SessionStateSnapshot {
    const sessionCopy = cloneSession(this.sessionData);
    const isUnlockedSession = Boolean(sessionCopy && !sessionCopy.isLocked);

    return {
      session: sessionCopy,
      lockTimeoutMs: this.lockTimeoutMs,
      hasMnemonic: isUnlockedSession && typeof this.sessionMnemonic === 'string' && this.sessionMnemonic.length > 0,
      hasUnlockedSeed: isUnlockedSession && this.unlockedSeed !== null && this.unlockedSeed.length > 0,
    };
  }

  private getSecretsSnapshot(): SessionSecretsSnapshot {
    const isUnlockedSession = Boolean(this.sessionData && !this.sessionData.isLocked);

    const mnemonic = isUnlockedSession ? this.sessionMnemonic ?? null : null;
    const unlockedSeed = isUnlockedSession && this.unlockedSeed
      ? Array.from(this.unlockedSeed)
      : null;

    return {
      mnemonic,
      unlockedSeed,
    };
  }

  private clearLockTimeout(): void {
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
  }

  private async clearScheduledLock(): Promise<void> {
    this.clearLockTimeout();
    this.lockExpiryTimestamp = null;

    if (chrome.alarms?.clear) {
      try {
        await chrome.alarms.clear(LOCK_ALARM_NAME);
      } catch (error) {
        secureLogger.warn('[KeetaWallet] Failed to clear scheduled lock alarm:', error);
      }
    }

    try {
      await chrome.storage.local.remove([LOCK_EXPIRY_STORAGE_KEY]);
    } catch (error) {
      secureLogger.warn('[KeetaWallet] Failed to clear persisted lock expiry timestamp:', error);
    }
  }

  private async notifyLockStateChange(isLocked: boolean): Promise<void> {
    try {
      await walletProviderHandler.broadcastLockChange(isLocked);
    } catch (error) {
      secureLogger.warn('[KeetaWallet] Failed to broadcast lock state change:', error);
    }
  }

  private async applyLockSession(notify: boolean = true): Promise<void> {
    if (this.sessionData) {
      this.sessionData.isLocked = true;
      this.sessionData.failedAttempts = 0;
      this.sessionData.lockoutUntil = null;
      this.sessionData.nextAttemptAllowedAt = undefined;

      try {
        await this.saveSessionToStorage();
      } catch (error) {
        secureLogger.warn('[KeetaWallet] Failed to persist locked session state:', error);
      }

      if (notify) {
        await this.notifyLockStateChange(true);
      }
    }

    this.sessionMnemonic = null;
    await this.setUnlockedSeed(null);
    await this.clearScheduledLock();
  }

  private async scheduleLockTimeout(lockAtOverride?: number): Promise<void> {
    this.clearLockTimeout();

    if (!this.sessionData || this.sessionData.isLocked) {
      await this.clearScheduledLock();
      return;
    }

    const now = Date.now();
    let lockAt = typeof lockAtOverride === 'number' && Number.isFinite(lockAtOverride) ? lockAtOverride : null;

    if (!lockAt || lockAt <= now) {
      lockAt = now + this.lockTimeoutMs;
    }

    if (lockAt <= now) {
      await this.applyLockSession();
      return;
    }

    this.lockExpiryTimestamp = lockAt;

    const delay = Math.min(lockAt - now, 0x7fffffff);
    this.timeoutId = setTimeout(() => {
      this.timeoutId = null;
      void this.lockSession();
    }, delay);

    if (chrome.alarms?.clear) {
      try {
        await chrome.alarms.clear(LOCK_ALARM_NAME);
      } catch (error) {
        secureLogger.warn('[KeetaWallet] Failed to clear existing lock alarm:', error);
      }
    }

    if (chrome.alarms?.create) {
      try {
        chrome.alarms.create(LOCK_ALARM_NAME, { when: lockAt });
      } catch (error) {
        secureLogger.warn('[KeetaWallet] Failed to create lock alarm:', error);
      }
    }

    try {
      await chrome.storage.local.set({ [LOCK_EXPIRY_STORAGE_KEY]: lockAt });
    } catch (error) {
      secureLogger.warn('[KeetaWallet] Failed to persist lock expiry timestamp:', error);
    }
  }

  private async enforceLockExpiryIfNeeded(): Promise<void> {
    if (!this.sessionData || this.sessionData.isLocked) {
      return;
    }

    const lockAt = this.lockExpiryTimestamp;
    if (typeof lockAt !== 'number') {
      return;
    }

    if (Date.now() >= lockAt) {
      await this.applyLockSession();
    }
  }

  private isLockedOut(): boolean {
    if (!this.sessionData || !this.sessionData.lockoutUntil) {
      return false;
    }
    return Date.now() < this.sessionData.lockoutUntil;
  }

  private getRemainingLockoutTime(): number {
    if (!this.sessionData || !this.sessionData.lockoutUntil) {
      return 0;
    }
    return Math.max(0, this.sessionData.lockoutUntil - Date.now());
  }

  private async rollbackUnlockState(
    previousSession: SessionData | null,
    previousMnemonic: string | null,
    previousUnlockedSeed: Uint8Array | null,
  ): Promise<void> {
    this.clearLockTimeout();
    this.sessionData = cloneSession(previousSession);
    this.sessionMnemonic = previousMnemonic ?? null;

    if (previousUnlockedSeed && previousUnlockedSeed.length > 0) {
      try {
        await this.setUnlockedSeed(previousUnlockedSeed);
      } finally {
        previousUnlockedSeed.fill(0);
      }
    } else {
      await this.setUnlockedSeed(null);
    }

    if (this.sessionData && !this.sessionData.isLocked) {
      await this.scheduleLockTimeout();
    }
  }

  private async applyUnlockSuccess(payload: UnlockSuccessPayload, walletId: string | null): Promise<void> {
    const { seed, mnemonic } = payload;
    await this.setUnlockedSeed(seed);
    seed.fill(0);
    this.sessionMnemonic = mnemonic ? normaliseMnemonic(mnemonic) : null;
    if (this.sessionData) {
      this.sessionData.isLocked = false;
      this.sessionData.failedAttempts = 0;
      this.sessionData.lockoutUntil = null;
      this.sessionData.nextAttemptAllowedAt = undefined;
      this.sessionData.walletId = walletId;
    }
    await this.scheduleLockTimeout();
  }

  private async getWalletMetadataForSession(): Promise<WalletMeta | null> {
    const sessionData = this.sessionData;
    if (!sessionData) {
      return null;
    }

    const result = await chrome.storage.local.get<WalletsStoragePayload>([WALLETS_KEY]);
    const rawWallets = result[WALLETS_KEY];
    const wallets: WalletMeta[] = Array.isArray(rawWallets) ? rawWallets.filter(isWalletMeta) : [];

    const sessionAddress = sessionData.account.publicKeyString.trim();
    if (!sessionAddress) {
      return null;
    }

    const normalisedSessionAddress = sessionAddress.toLowerCase();
    const matchingWallets = wallets.filter(
      (wallet) => wallet.address.trim().toLowerCase() === normalisedSessionAddress,
    );

    if (matchingWallets.length === 0) {
      return null;
    }

    if (matchingWallets.length > 1) {
      if (sessionData.walletId) {
        const exactMatch = matchingWallets.find((wallet) => wallet.id === sessionData.walletId);
        if (exactMatch) {
          return exactMatch;
        }
      }
    }

    return matchingWallets[0]!;
  }

  async ensureInitialised(): Promise<void> {
    await this.initialised;
  }

  async getState(): Promise<SessionStateSnapshot> {
    await this.ensureInitialised();
    await this.enforceLockExpiryIfNeeded();
    return this.getStateSnapshot();
  }

  async exportSecretsForSender(sender: chrome.runtime.MessageSender): Promise<{ state: SessionStateSnapshot; secrets: SessionSecretsSnapshot } | null> {
    await this.ensureInitialised();
    await this.enforceLockExpiryIfNeeded();

    if (!sender.url) {
      return null;
    }

    try {
      const parsed = new URL(sender.url);
      if (parsed.protocol !== 'chrome-extension:' || parsed.host !== chrome.runtime.id) {
        return null;
      }
    } catch {
      return null;
    }

    const state = this.getStateSnapshot();
    if (!state.hasMnemonic && !state.hasUnlockedSeed) {
      return { state, secrets: { mnemonic: null, unlockedSeed: null } };
    }

    const secrets = this.getSecretsSnapshot();
    return { state, secrets };
  }

  async saveSession(
    publicKey: string,
    network: SessionNetworkName,
    seedHex: string | null,
    mnemonic?: string | null,
    walletId?: string | null,
  ): Promise<SessionStateSnapshot> {
    await this.ensureInitialised();
    const trimmedKey = normalizeAccountPublicKey(publicKey);
    if (!trimmedKey) {
      throw new Error('Invalid account public key');
    }

    this.sessionData = {
      account: { publicKeyString: trimmedKey },
      network,
      isLocked: false,
      failedAttempts: 0,
      lockoutUntil: null,
      nextAttemptAllowedAt: undefined,
      walletId: typeof walletId === 'string' && walletId.trim().length > 0 ? walletId.trim() : null,
    } satisfies SessionData;

    if (seedHex) {
      try {
        const tmpSeed = hexStringToBytes(seedHex);
        await this.setUnlockedSeed(tmpSeed);
        tmpSeed.fill(0);
      } catch (error) {
        secureLogger.warn('[KeetaWallet] Failed to cache unlocked seed:', error);
        await this.setUnlockedSeed(null);
      }
    } else {
      await this.setUnlockedSeed(null);
    }

    this.sessionMnemonic = mnemonic ? normaliseMnemonic(mnemonic) : null;
    await this.scheduleLockTimeout();
    await this.saveSessionToStorage();
    return this.getStateSnapshot();
  }

  async lockSession(): Promise<SessionStateSnapshot> {
    await this.ensureInitialised();
    await this.applyLockSession();
    return this.getStateSnapshot();
  }

  async unlockSession(password: string): Promise<{ state: SessionStateSnapshot; result: SessionUnlockResult }> {
    await this.ensureInitialised();
    if (!this.sessionData) {
      return {
        state: this.getStateSnapshot(),
        result: { success: false, error: 'No session found' },
      };
    }

    const now = Date.now();
    if (this.sessionData.nextAttemptAllowedAt && now < this.sessionData.nextAttemptAllowedAt) {
      const delayRemaining = this.sessionData.nextAttemptAllowedAt - now;
      const secondsRemaining = Math.ceil(delayRemaining / 1000);
      return {
        state: this.getStateSnapshot(),
        result: {
          success: false,
          error: `Please wait ${secondsRemaining} second${secondsRemaining !== 1 ? 's' : ''} before trying again.`,
        },
      };
    }

    if (this.isLockedOut()) {
      const remainingTime = this.getRemainingLockoutTime();
      const minutes = Math.ceil(remainingTime / (60 * 1000));
      return {
        state: this.getStateSnapshot(),
        result: {
          success: false,
          error: `Too many failed attempts. Try again in ${minutes} minute${minutes !== 1 ? 's' : ''}.`,
        },
      };
    }

    const wallet = await this.getWalletMetadataForSession();
    if (!wallet) {
      return {
        state: this.getStateSnapshot(),
        result: {
          success: false,
          error: 'We could not verify the wallet for this session. Please close the popup and try again.',
        },
      };
    }

    const encryptedSeed = await secureStoreGet(wallet.id);

    if (!encryptedSeed) {
      return {
        state: this.getStateSnapshot(),
        result: { success: false, error: 'Wallet data not found' },
      };
    }

    const previousSessionSnapshot = cloneSession(this.sessionData);
    const previousMnemonic = this.sessionMnemonic;
    let previousUnlockedSeed: Uint8Array | null = this.unlockedSeed ? new Uint8Array(this.unlockedSeed) : null;

    try {
      const decrypted = await decryptSeed(encryptedSeed, password);
      await migrateStoredSecret(wallet.id, password, decrypted);

      try {
        await this.applyUnlockSuccess({ seed: decrypted.seed, mnemonic: decrypted.mnemonic ?? null }, wallet.id);
      } finally {
        decrypted.seed.fill(0);
      }

      try {
        await this.saveSessionToStorage();
      } catch (saveError) {
        await this.rollbackUnlockState(previousSessionSnapshot, previousMnemonic, previousUnlockedSeed);
        previousUnlockedSeed = null;
        throw new UnlockSessionPersistenceError(saveError);
      }

      // Notify dApps that wallet is now unlocked
      await this.notifyLockStateChange(false);

      try {
        await setActiveId(wallet.id);
      } catch (error) {
        secureLogger.warn('[KeetaWallet] Failed to update active wallet id during unlock:', error);
      }
      return {
        state: this.getStateSnapshot(),
        result: { success: true, error: '' },
      };
    } catch (error) {
      if (error instanceof UnlockSessionPersistenceError) {
        secureLogger.warn(
          '[KeetaWallet] Failed to persist unlocked session state:',
          error.cause ?? error,
        );
        return {
          state: this.getStateSnapshot(),
          result: { success: false, error: 'Unable to unlock wallet. Please try again.' },
        };
      }

      const currentAttempts = (this.sessionData.failedAttempts || 0) + 1;
      this.sessionData.failedAttempts = currentAttempts;

      if (currentAttempts >= MAX_FAILED_ATTEMPTS) {
        this.sessionData.lockoutUntil = Date.now() + LOCKOUT_DURATION;
        this.sessionData.nextAttemptAllowedAt = undefined;
        await this.saveSessionToStorage();
        return {
          state: this.getStateSnapshot(),
          result: { success: false, error: 'Too many failed attempts. Wallet locked for 1 hour.' },
        };
      }

      const delayIndex = Math.min(currentAttempts - 1, PROGRESSIVE_DELAYS_MS.length - 1);
      const delay = PROGRESSIVE_DELAYS_MS[delayIndex];
      if (delay > 0) {
        this.sessionData.nextAttemptAllowedAt = Date.now() + delay;
      } else {
        this.sessionData.nextAttemptAllowedAt = undefined;
      }

      await this.saveSessionToStorage();
      const remaining = MAX_FAILED_ATTEMPTS - currentAttempts;
      const seconds = delay > 0 ? Math.ceil(delay / 1000) : 0;
      const errorMessage =
        delay > 0
          ? `Incorrect password. Wait ${seconds}s before trying again.`
          : 'Incorrect password';

      return {
        state: this.getStateSnapshot(),
        result: { success: false, error: errorMessage, remainingAttempts: remaining },
      };
    } finally {
      if (previousUnlockedSeed) {
        previousUnlockedSeed.fill(0);
      }
    }
  }

  async clearSession(): Promise<SessionStateSnapshot> {
    await this.ensureInitialised();
    this.sessionData = null;
    this.sessionMnemonic = null;
    await this.clearScheduledLock();
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    await chrome.storage.local.remove([SESSION_STORAGE_KEY]);
    await this.setUnlockedSeed(null);
    return this.getStateSnapshot();
  }

  async touchSession(): Promise<SessionStateSnapshot> {
    await this.ensureInitialised();
    await this.enforceLockExpiryIfNeeded();
    if (!this.sessionData || this.sessionData.isLocked) {
      return this.getStateSnapshot();
    }

    await this.scheduleLockTimeout();
    return this.getStateSnapshot();
  }

  setLockTimeoutMinutes(minutes: number, persist: boolean = true): void {
    const clampedMinutes = Number.isFinite(minutes)
      ? Math.max(MIN_LOCK_TIMEOUT_MINUTES, Math.floor(minutes))
      : DEFAULT_LOCK_TIMEOUT_MINUTES;
    this.lockTimeoutMs = clampedMinutes * 60 * 1000;

    if (this.sessionData && !this.sessionData.isLocked) {
      if (persist) {
        void this.saveSessionToStorage();
      }
      void this.scheduleLockTimeout();
    }
  }

  async applyLockTimeoutSetting(minutes: number): Promise<SessionStateSnapshot> {
    await this.ensureInitialised();
    await this.enforceLockExpiryIfNeeded();
    this.setLockTimeoutMinutes(minutes);
    return this.getStateSnapshot();
  }

  async handleLockAlarm(alarm: chrome.alarms.Alarm): Promise<void> {
    if (!alarm || alarm.name !== LOCK_ALARM_NAME) {
      return;
    }

    await this.ensureInitialised();

    if (!this.sessionData || this.sessionData.isLocked) {
      await this.clearScheduledLock();
      return;
    }

    const lockAt = this.lockExpiryTimestamp;
    if (typeof lockAt !== 'number') {
      await this.applyLockSession();
      return;
    }

    if (Date.now() >= lockAt) {
      await this.applyLockSession();
      return;
    }

    await this.scheduleLockTimeout(lockAt);
  }

  async recordMismatch(reason: SessionMismatchReason): Promise<SessionStateSnapshot> {
    await this.ensureInitialised();
    if (reason === 'account-mismatch') {
      await recordSecurityEvent('session-account-mismatch');
    } else if (reason === 'seed-mismatch') {
      await recordSecurityEvent('session-seed-mismatch');
    }
    return this.lockSession();
  }

  getUnlockedSeedSnapshot(): Uint8Array | null {
    const secrets = this.getSecretsSnapshot();
    if (!secrets.unlockedSeed) {
      return null;
    }
    return new Uint8Array(secrets.unlockedSeed);
  }

  getSecretsForInternalUse(): SessionSecretsSnapshot {
    return this.getSecretsSnapshot();
  }
}

const sessionController = new SessionController();

const isSessionControlRequest = (message: unknown): message is SessionControlRequest => {
  if (!message || typeof message !== 'object') {
    return false;
  }
  const candidate = message as { type?: unknown };
  return (
    candidate.type === 'keeta:session:get-state' ||
    candidate.type === 'keeta:session:get-secrets' ||
    candidate.type === 'keeta:session:save' ||
    candidate.type === 'keeta:session:lock' ||
    candidate.type === 'keeta:session:unlock' ||
    candidate.type === 'keeta:session:clear' ||
    candidate.type === 'keeta:session:touch' ||
    candidate.type === 'keeta:session:set-lock-timeout' ||
    candidate.type === 'keeta:session:record-mismatch' ||
    candidate.type === 'keeta:session:record-event'
  );
};

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (!isSessionControlRequest(message)) {
    return undefined;
  }

  if (!isTrustedSender(sender)) {
    sendResponse({ ok: false, error: 'unauthorised-sender' });
    return false;
  }

  const handle = async (): Promise<void> => {
    try {
      switch (message.type) {
        case 'keeta:session:get-state': {
          const state = await sessionController.getState();
          sendResponse({ ok: true, kind: 'state', state } satisfies SessionControlResponse);
          break;
        }
        case 'keeta:session:get-secrets': {
          const result = await sessionController.exportSecretsForSender(sender);
          if (!result) {
            sendResponse({ ok: false, error: 'unauthorised-secrets-request' });
            break;
          }
          sendResponse({ ok: true, kind: 'secrets', state: result.state, secrets: result.secrets } satisfies SessionControlResponse);
          break;
        }
        case 'keeta:session:save': {
          const state = await sessionController.saveSession(
            message.payload.publicKey,
            message.payload.network,
            message.payload.seedHex,
            message.payload.mnemonic,
            message.payload.walletId,
          );
          sendResponse({ ok: true, kind: 'state', state } satisfies SessionControlResponse);
          break;
        }
        case 'keeta:session:lock': {
          const state = await sessionController.lockSession();
          sendResponse({ ok: true, kind: 'state', state } satisfies SessionControlResponse);
          break;
        }
        case 'keeta:session:unlock': {
          const { state, result } = await sessionController.unlockSession(message.password);
          sendResponse({ ok: true, kind: 'unlock', state, unlock: result } satisfies SessionControlResponse);
          break;
        }
        case 'keeta:session:clear': {
          const state = await sessionController.clearSession();
          sendResponse({ ok: true, kind: 'state', state } satisfies SessionControlResponse);
          break;
        }
        case 'keeta:session:touch': {
          const state = await sessionController.touchSession();
          sendResponse({ ok: true, kind: 'state', state } satisfies SessionControlResponse);
          break;
        }
        case 'keeta:session:set-lock-timeout': {
          const state = await sessionController.applyLockTimeoutSetting(message.minutes);
          sendResponse({ ok: true, kind: 'state', state } satisfies SessionControlResponse);
          break;
        }
        case 'keeta:session:record-mismatch': {
          const state = await sessionController.recordMismatch(message.reason);
          sendResponse({ ok: true, kind: 'state', state } satisfies SessionControlResponse);
          break;
        }
        case 'keeta:session:record-event': {
          await recordSecurityEvent(message.event, message.details);
          const state = await sessionController.getState();
          sendResponse({ ok: true, kind: 'state', state } satisfies SessionControlResponse);
          break;
        }
        default: {
          sendResponse({ ok: false, error: 'unsupported-session-command' });
        }
      }
    } catch (error) {
      secureLogger.warn('[KeetaWallet] Session controller command failed:', error);
      sendResponse({ ok: false, error: error instanceof Error ? error.message : 'session-command-failed' });
    }
  };

  // Execute the async handler and ensure response is sent
  handle().catch((error) => {
    secureLogger.error('Session controller async handler failed:', error);
    sendResponse({ ok: false, error: 'session-command-failed' });
  });

  return true;
});

if (typeof chrome !== 'undefined' && chrome.alarms?.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (!alarm || alarm.name !== LOCK_ALARM_NAME) {
      return;
    }

    sessionController
      .handleLockAlarm(alarm)
      .catch((error) => {
        secureLogger.warn('[KeetaWallet] Failed to handle lock alarm:', error);
      });
  });
}

export { sessionController };
export const getUnlockedSeedSnapshot = (): Uint8Array | null => sessionController.getUnlockedSeedSnapshot();
export const getSessionSecretsSnapshot = (): SessionSecretsSnapshot => sessionController.getSecretsForInternalUse();
export const recordSessionMismatch = async (reason: SessionMismatchReason): Promise<void> => {
  await sessionController.recordMismatch(reason);
};
