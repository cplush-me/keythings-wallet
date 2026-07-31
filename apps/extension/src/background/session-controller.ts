import { Effect, Exit, Scope } from 'effect';
import type { CloseableScope } from 'effect/Scope';
import { hexStringToBytes, normaliseMnemonic } from '../lib/keeta-utils';
import {
	decryptSeedEffect,
	migrateStoredSecretEffect,
	runSecureStoreEffect,
	secureStoreGetEffect
} from '../lib/secure-store';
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
	SessionUnlockResult
} from '../lib/session-types';
import type { SessionNetworkName } from '../lib/session-types';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { secureLogger } from '../lib/secure-logger';
import { runBackgroundEffect } from './effect-runtime';
import {
	clearUnlockedSeedCacheEffect,
	persistUnlockedSeedCacheEffect,
	provideUnlockedSeedCache,
	restoreUnlockedSeedCacheEffect
} from './unlocked-seed-cache-effect';
import { recordSecurityEvent } from './security-events';
import { walletProviderHandler } from './wallet-provider-handler';

declare const process: { env?: { [key: string]: string | undefined }};

const DEFAULT_LOCK_TIMEOUT_MINUTES = 5;
const MIN_LOCK_TIMEOUT_MINUTES = 1;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION = 60 * 60 * 1000;
const PROGRESSIVE_DELAYS_MS = [0, 1000, 2000, 4000, 8000] as const;

const WALLETS_KEY = 'keeta.wallets.v1';
const LEGACY_SESSION_SEED_KEY = 'keeta.session.seed';
const LOCK_EXPIRY_STORAGE_KEY = 'keeta.session.lock-expiry';
const LOCK_ALARM_NAME = 'keeta.session.auto-lock';

type UnlockSuccessPayload = { seed: Uint8Array; mnemonic?: string | null };

type SessionPersistenceShape = SessionData & { nextAttemptAllowedAt?: number | null };

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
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
		return ({ session: null, mutated: false });
	}

	const accountRecord = isRecord(raw.account) ? raw.account : {};
	const publicKeyString = normalizeAccountPublicKey(accountRecord.publicKeyString) ?? '';
	if (publicKeyString.length === 0) {
		return ({ session: null, mutated: true });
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
		walletId: walletIdRaw && walletIdRaw.length > 0 ? walletIdRaw : null
	};

	return ({ session, mutated: false });
};

const cloneSession = (session: SessionData | null): SessionData | null =>
	session ? ({ ...session, account: { ...session.account }}) : null;

const isTrustedSender = (sender: chrome.runtime.MessageSender): boolean => {
	if (!sender) {
		return (false);
	}

	if (!sender.id || sender.id !== chrome.runtime.id) {
		return (false);
	}

	// Deliberately NOT gated on sender.tab. The wallet's own approval and unlock
	// UI is opened with chrome.windows.create({type:'popup'}), and a page in such
	// a window reports a tab — so rejecting tab senders locks the extension out
	// of its own session messages. The chrome-extension:// origin check below is
	// the real guard: a content script carries its host page's origin and fails it.
	if (sender.url) {
		try {
			const url = new URL(sender.url);
			if (url.protocol !== 'chrome-extension:' || url.host !== chrome.runtime.id) {
				return (false);
			}
		} catch {
			return (false);
		}
	}

	if (sender.origin) {
		try {
			const origin = new URL(sender.origin);
			if (origin.protocol !== 'chrome-extension:' || origin.host !== chrome.runtime.id) {
				return (false);
			}
		} catch {
			return (false);
		}
	}

	// Fail closed: a sender carrying neither field proves nothing, and both
	// checks above are skipped for it.
	return (Boolean(sender.url ?? sender.origin));
};

class UnlockSessionPersistenceError extends Error {
	constructor(public readonly cause: unknown) {
		super('Failed to persist unlocked session state');
		this.name = 'UnlockSessionPersistenceError';
	}
}

const isStorageArea = (v: unknown): v is typeof chrome.storage.local => {
	return (typeof v === 'object' && v !== null && 'get' in v && 'set' in v && 'remove' in v);
};

class SessionController {
	private sessionData: SessionData | null = null;
	private unlockedSeed: Uint8Array | null = null;
	private sessionMnemonic: string | null = null;
	private lockTimeoutMs: number = DEFAULT_LOCK_TIMEOUT_MINUTES * 60 * 1000;
	private lockExpiryTimestamp: number | null = null;
	private timeoutId: ReturnType<typeof setTimeout> | null = null;
	private unlockScope: CloseableScope | null = null;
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
		const session: unknown = Reflect.get(chrome.storage, 'session');
		return (isStorageArea(session) ? session : null);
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

	private async openUnlockScope(): Promise<void> {
		if (this.unlockScope) {
			await this.closeUnlockScope(false);
		}

		try {
			const scope = await runBackgroundEffect(Scope.make());
			const finalizer = Effect.sync(() => {
				this.replaceUnlockedSeed(null);
				this.sessionMnemonic = null;
			}).pipe(
				Effect.zipRight(provideUnlockedSeedCache(clearUnlockedSeedCacheEffect())),
				Effect.catchAll((error) =>
					Effect.sync(() => {
						secureLogger.warn('[KeetaWallet] Failed to finalize unlocked seed scope:', error);
					})
				)
			);

			await runBackgroundEffect(Scope.addFinalizer(scope, finalizer));
			this.unlockScope = scope;
		} catch (error) {
			secureLogger.warn('[KeetaWallet] Failed to initialize unlocked seed scope:', error);
		}
	}

	private async closeUnlockScope(clearMemory: boolean = true): Promise<void> {
		if (clearMemory) {
			this.replaceUnlockedSeed(null);
			this.sessionMnemonic = null;
		}

		const scope = this.unlockScope;
		this.unlockScope = null;

		if (scope) {
			await runBackgroundEffect(Scope.close(scope, Exit.void)).catch((error: unknown) => {
				secureLogger.warn('[KeetaWallet] Failed to close unlocked seed scope:', error);
			});
			return;
		}

		await runBackgroundEffect(provideUnlockedSeedCache(clearUnlockedSeedCacheEffect())).catch((error: unknown) => {
			secureLogger.warn('[KeetaWallet] Failed to clear unlocked seed cache:', error);
		});
	}

	private async setUnlockedSeed(seed: Uint8Array | null): Promise<void> {
		if (seed && seed.length > 0) {
			await this.closeUnlockScope(true);
			this.replaceUnlockedSeed(seed);
			await this.openUnlockScope();
			try {
				// Always persist to session storage to survive Service Worker restarts.
				// chrome.storage.session is cleared on browser close, ensuring security.
				await runBackgroundEffect(
					provideUnlockedSeedCache(
						persistUnlockedSeedCacheEffect(seed, this.lockExpiryTimestamp ?? null)
					)
				);
			} catch (error) {
				secureLogger.warn('[KeetaWallet] Failed to update unlocked seed session cache:', error);
				await this.closeUnlockScope(true);
			}
			return;
		}

		await this.closeUnlockScope(true);
	}

	private async restoreUnlockedSeedFromSessionStorage(): Promise<Uint8Array | null> {
		try {
			const restored = await runBackgroundEffect(
				provideUnlockedSeedCache(restoreUnlockedSeedCacheEffect())
			);
			if (!restored) {
				return (null);
			}

			if (restored.expiresAt !== null && this.lockExpiryTimestamp === null) {
				this.lockExpiryTimestamp = restored.expiresAt;
			}

			return (restored.seed);
		} catch (error) {
			secureLogger.warn('[KeetaWallet] Failed to restore unlocked seed from session storage:', error);
			return (null);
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
			const result = await chrome.storage.local.get([
				SESSION_STORAGE_KEY,
				LOCK_EXPIRY_STORAGE_KEY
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
				walletId: session.walletId ?? null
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
			nextAttemptAllowedAt: this.sessionData.nextAttemptAllowedAt ?? null
		};

		await chrome.storage.local.set({ [SESSION_STORAGE_KEY]: payload });
	}

	private getStateSnapshot(): SessionStateSnapshot {
		const sessionCopy = cloneSession(this.sessionData);
		const isUnlockedSession = Boolean(sessionCopy && !sessionCopy.isLocked);

		return ({
			session: sessionCopy,
			lockTimeoutMs: this.lockTimeoutMs,
			hasMnemonic: isUnlockedSession && typeof this.sessionMnemonic === 'string' && this.sessionMnemonic.length > 0,
			hasUnlockedSeed: isUnlockedSession && this.unlockedSeed !== null && this.unlockedSeed.length > 0
		});
	}

	private getSecretsSnapshot(): SessionSecretsSnapshot {
		const isUnlockedSession = Boolean(this.sessionData && !this.sessionData.isLocked);

		const mnemonic = isUnlockedSession ? this.sessionMnemonic ?? null : null;
		const unlockedSeed = isUnlockedSession && this.unlockedSeed
			? Array.from(this.unlockedSeed)
			: null;

		return ({
			mnemonic,
			unlockedSeed
		});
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

		// This runs from async paths that can still be in flight after the
		// extension context is gone, so `chrome` may be undefined by the time
		// we resume. The in-memory state above is cleared regardless.
		if (typeof chrome === 'undefined') {
			return;
		}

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
			// Broadcast to extension views (popup, sidepanel)
			await chrome.runtime.sendMessage({
				type: 'keeta:session:lock-changed',
				isLocked
			}).catch(() => {
				// Ignore errors if no views are open
			});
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
		const delay = Math.max(0, Math.min(lockAt - now, 0x7fffffff));

		// In test environments, we avoid using real setTimeout to prevent hanging tests.
		// Testing of the lock behavior should rely on handleLockAlarm or fake timers.
		if (!(typeof process !== 'undefined' && process.env?.NODE_ENV === 'test')) {
			this.timeoutId = setTimeout(() => {
				this.timeoutId = null;
				void this.lockSession();
			}, delay);
		}

		if (chrome.alarms?.clear) {
			try {
				await chrome.alarms.clear(LOCK_ALARM_NAME);
			} catch (error) {
				secureLogger.warn('[KeetaWallet] Failed to clear existing lock alarm:', error);
			}
		}

		if (chrome.alarms?.create) {
			try {
				await chrome.alarms.create(LOCK_ALARM_NAME, { when: lockAt });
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
		const lockoutUntil = this.sessionData?.lockoutUntil;
		if (!lockoutUntil) {
			return (false);
		}
		return (Date.now() < lockoutUntil);
	}

	private getRemainingLockoutTime(): number {
		const lockoutUntil = this.sessionData?.lockoutUntil;
		if (!lockoutUntil) {
			return (0);
		}
		return (Math.max(0, lockoutUntil - Date.now()));
	}

	private async rollbackUnlockState(
		previousSession: SessionData | null,
		previousMnemonic: string | null,
		previousUnlockedSeed: Uint8Array | null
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
			return (null);
		}

		const result = await chrome.storage.local.get([WALLETS_KEY]);
		const rawWallets = result[WALLETS_KEY];
		const wallets: WalletMeta[] = Array.isArray(rawWallets) ? rawWallets.filter(isWalletMeta) : [];

		const sessionAddress = sessionData.account.publicKeyString.trim();
		if (!sessionAddress) {
			return (null);
		}

		const normalisedSessionAddress = sessionAddress.toLowerCase();
		const matchingWallets = wallets.filter(
			(wallet) => wallet.address.trim().toLowerCase() === normalisedSessionAddress
		);

		if (matchingWallets.length === 0) {
			return (null);
		}

		if (matchingWallets.length > 1) {
			if (sessionData.walletId) {
				const exactMatch = matchingWallets.find((wallet) => wallet.id === sessionData.walletId);
				if (exactMatch) {
					return (exactMatch);
				}
			}
		}

		return (matchingWallets[0]);
	}

	async ensureInitialised(): Promise<void> {
		await this.initialised;
	}

	async getState(): Promise<SessionStateSnapshot> {
		await this.ensureInitialised();
		await this.enforceLockExpiryIfNeeded();
		return (this.getStateSnapshot());
	}

	async exportSecretsForSender(sender: chrome.runtime.MessageSender): Promise<{ state: SessionStateSnapshot; secrets: SessionSecretsSnapshot } | null> {
		await this.ensureInitialised();
		await this.enforceLockExpiryIfNeeded();

		if (!sender.url) {
			return (null);
		}

		try {
			const parsed = new URL(sender.url);
			if (parsed.protocol !== 'chrome-extension:' || parsed.host !== chrome.runtime.id) {
				return (null);
			}
		} catch {
			return (null);
		}

		const state = this.getStateSnapshot();
		if (!state.hasMnemonic && !state.hasUnlockedSeed) {
			return ({ state, secrets: { mnemonic: null, unlockedSeed: null }});
		}

		const secrets = this.getSecretsSnapshot();
		return ({ state, secrets });
	}

	async saveSession(
		publicKey: string,
		network: SessionNetworkName,
		seedHex: string | null,
		mnemonic?: string | null,
		walletId?: string | null
	): Promise<SessionStateSnapshot> {
		await this.ensureInitialised();
		const trimmedKey = normalizeAccountPublicKey(publicKey);
		if (!trimmedKey) {
			throw (new Error('Invalid account public key'));
		}

		this.sessionData = {
			account: { publicKeyString: trimmedKey },
			network,
			isLocked: false,
			failedAttempts: 0,
			lockoutUntil: null,
			nextAttemptAllowedAt: undefined,
			walletId: typeof walletId === 'string' && walletId.trim().length > 0 ? walletId.trim() : null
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
		return (this.getStateSnapshot());
	}

	async lockSession(): Promise<SessionStateSnapshot> {
		await this.ensureInitialised();
		await this.applyLockSession();
		return (this.getStateSnapshot());
	}

	async unlockSession(password: string): Promise<{ state: SessionStateSnapshot; result: SessionUnlockResult }> {
		await this.ensureInitialised();
		if (!this.sessionData) {
			return ({
				state: this.getStateSnapshot(),
				result: { success: false, error: 'No session found' }
			});
		}

		const now = Date.now();
		if (this.sessionData.nextAttemptAllowedAt && now < this.sessionData.nextAttemptAllowedAt) {
			const delayRemaining = this.sessionData.nextAttemptAllowedAt - now;
			const secondsRemaining = Math.ceil(delayRemaining / 1000);
			return ({
				state: this.getStateSnapshot(),
				result: {
					success: false,
					error: `Please wait ${secondsRemaining} second${secondsRemaining !== 1 ? 's' : ''} before trying again.`
				}
			});
		}

		if (this.isLockedOut()) {
			const remainingTime = this.getRemainingLockoutTime();
			const minutes = Math.ceil(remainingTime / (60 * 1000));
			return ({
				state: this.getStateSnapshot(),
				result: {
					success: false,
					error: `Too many failed attempts. Try again in ${minutes} minute${minutes !== 1 ? 's' : ''}.`
				}
			});
		}

		const wallet = await this.getWalletMetadataForSession();
		if (!wallet) {
			return ({
				state: this.getStateSnapshot(),
				result: {
					success: false,
					error: 'We could not verify the wallet for this session. Please close the popup and try again.'
				}
			});
		}

		const encryptedSeed = await runSecureStoreEffect(secureStoreGetEffect(wallet.id));

		if (!encryptedSeed) {
			return ({
				state: this.getStateSnapshot(),
				result: { success: false, error: 'Wallet data not found' }
			});
		}

		const previousSessionSnapshot = cloneSession(this.sessionData);
		const previousMnemonic = this.sessionMnemonic;
		let previousUnlockedSeed: Uint8Array | null = this.unlockedSeed ? new Uint8Array(this.unlockedSeed) : null;

		try {
			const decrypted = await runSecureStoreEffect(decryptSeedEffect(encryptedSeed, password));
			await runSecureStoreEffect(migrateStoredSecretEffect(wallet.id, password, decrypted));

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
				throw (new UnlockSessionPersistenceError(saveError));
			}

			// Notify dApps that wallet is now unlocked
			await this.notifyLockStateChange(false);

			try {
				await setActiveId(wallet.id);
			} catch (error) {
				secureLogger.warn('[KeetaWallet] Failed to update active wallet id during unlock:', error);
			}
			return ({
				state: this.getStateSnapshot(),
				result: { success: true, error: '' }
			});
		} catch (error) {
			if (error instanceof UnlockSessionPersistenceError) {
				secureLogger.warn(
					'[KeetaWallet] Failed to persist unlocked session state:',
					error.cause ?? error
				);
				return ({
					state: this.getStateSnapshot(),
					result: { success: false, error: 'Unable to unlock wallet. Please try again.' }
				});
			}

			const currentAttempts = (this.sessionData.failedAttempts || 0) + 1;
			this.sessionData.failedAttempts = currentAttempts;

			if (currentAttempts >= MAX_FAILED_ATTEMPTS) {
				this.sessionData.lockoutUntil = Date.now() + LOCKOUT_DURATION;
				this.sessionData.nextAttemptAllowedAt = undefined;
				await this.saveSessionToStorage();
				return ({
					state: this.getStateSnapshot(),
					result: { success: false, error: 'Too many failed attempts. Wallet locked for 1 hour.' }
				});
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

			return ({
				state: this.getStateSnapshot(),
				result: { success: false, error: errorMessage, remainingAttempts: remaining }
			});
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
		return (this.getStateSnapshot());
	}

	async touchSession(): Promise<SessionStateSnapshot> {
		await this.ensureInitialised();
		await this.enforceLockExpiryIfNeeded();
		if (!this.sessionData || this.sessionData.isLocked) {
			return (this.getStateSnapshot());
		}

		await this.scheduleLockTimeout();
		return (this.getStateSnapshot());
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
		return (this.getStateSnapshot());
	}

	async handleLockAlarm(alarm: chrome.alarms.Alarm): Promise<void> {
		if (alarm?.name !== LOCK_ALARM_NAME) {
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
		return (await this.lockSession());
	}

	getUnlockedSeedSnapshot(): Uint8Array | null {
		const secrets = this.getSecretsSnapshot();
		if (!secrets.unlockedSeed) {
			return (null);
		}
		return (new Uint8Array(secrets.unlockedSeed));
	}

	getSecretsForInternalUse(): SessionSecretsSnapshot {
		return (this.getSecretsSnapshot());
	}

	/**
	 * Destroys the session controller and clears all active timers.
	 * Should only be used in tests or during extension shutdown.
	 */
	async destroy(): Promise<void> {
		this.clearLockTimeout();
		await this.clearScheduledLock();
		await this.closeUnlockScope(true);
	}
}

const sessionController = new SessionController();

const isSessionControlRequest = (message: unknown): message is SessionControlRequest => {
	if (!message || typeof message !== 'object' || !('type' in message)) {
		return (false);
	}
	const type = message.type;
	return (type === 'keeta:session:get-state' ||
		type === 'keeta:session:get-secrets' ||
		type === 'keeta:session:save' ||
		type === 'keeta:session:lock' ||
		type === 'keeta:session:unlock' ||
		type === 'keeta:session:clear' ||
		type === 'keeta:session:touch' ||
		type === 'keeta:session:set-lock-timeout' ||
		type === 'keeta:session:record-mismatch' ||
		type === 'keeta:session:record-event');
};

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
	// Handle GET_SEED separately to avoid type guard issues
	if (message && typeof message === 'object' && 'type' in message && message.type === 'GET_SEED') {
		if (!isTrustedSender(sender)) {
			sendResponse({ type: 'GET_SEED_RESPONSE', success: false, error: 'unauthorised-sender' });
			return (true);
		}
		const seed = sessionController.getUnlockedSeedSnapshot();
		if (!seed) {
			sendResponse({ type: 'GET_SEED_RESPONSE', success: false, error: 'Wallet not unlocked' });
			return (true);
		}
		sendResponse({ type: 'GET_SEED_RESPONSE', success: true, seed: Array.from(seed) });
		return (true);
	}

	if (!isSessionControlRequest(message)) {
		return (undefined);
	}

	if (!isTrustedSender(sender)) {
		sendResponse({ ok: false, error: 'unauthorised-sender' });
		return (false);
	}

	const handle = async (): Promise<void> => {
		try {
			switch (message.type) {
				case 'keeta:session:get-state': {
					const state = await sessionController.getState();
					const response: SessionControlResponse = { ok: true, kind: 'state', state };
					sendResponse(response);
					break;
				}
				case 'keeta:session:get-secrets': {
					const result = await sessionController.exportSecretsForSender(sender);
					if (!result) {
						sendResponse({ ok: false, error: 'unauthorised-secrets-request' });
						break;
					}
					{
						const response: SessionControlResponse = {
							ok: true,
							kind: 'secrets',
							state: result.state,
							secrets: result.secrets
						};
						sendResponse(response);
					}
					break;
				}
				case 'keeta:session:save': {
					const state = await sessionController.saveSession(
						message.payload.publicKey,
						message.payload.network,
						message.payload.seedHex,
						message.payload.mnemonic,
						message.payload.walletId
					);
					{
						const response: SessionControlResponse = { ok: true, kind: 'state', state };
						sendResponse(response);
					}
					break;
				}
				case 'keeta:session:lock': {
					const state = await sessionController.lockSession();
					{
						const response: SessionControlResponse = { ok: true, kind: 'state', state };
						sendResponse(response);
					}
					break;
				}
				case 'keeta:session:unlock': {
					const { state, result } = await sessionController.unlockSession(message.password);
					{
						const response: SessionControlResponse = {
							ok: true,
							kind: 'unlock',
							state,
							unlock: result
						};
						sendResponse(response);
					}
					break;
				}
				case 'keeta:session:clear': {
					const state = await sessionController.clearSession();
					{
						const response: SessionControlResponse = { ok: true, kind: 'state', state };
						sendResponse(response);
					}
					break;
				}
				case 'keeta:session:touch': {
					const state = await sessionController.touchSession();
					{
						const response: SessionControlResponse = { ok: true, kind: 'state', state };
						sendResponse(response);
					}
					break;
				}
				case 'keeta:session:set-lock-timeout': {
					const state = await sessionController.applyLockTimeoutSetting(message.minutes);
					{
						const response: SessionControlResponse = { ok: true, kind: 'state', state };
						sendResponse(response);
					}
					break;
				}
				case 'keeta:session:record-mismatch': {
					const state = await sessionController.recordMismatch(message.reason);
					{
						const response: SessionControlResponse = { ok: true, kind: 'state', state };
						sendResponse(response);
					}
					break;
				}
				case 'keeta:session:record-event': {
					await recordSecurityEvent(message.event, message.details);
					const state = await sessionController.getState();
					{
						const response: SessionControlResponse = { ok: true, kind: 'state', state };
						sendResponse(response);
					}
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
	handle().catch((error: unknown) => {
		secureLogger.error('Session controller async handler failed:', error);
		sendResponse({ ok: false, error: 'session-command-failed' });
	});

	return (true);
});

if (typeof chrome !== 'undefined' && chrome.alarms?.onAlarm) {
	chrome.alarms.onAlarm.addListener((alarm) => {
		if (alarm?.name !== LOCK_ALARM_NAME) {
			return;
		}

		sessionController
			.handleLockAlarm(alarm)
			.catch((error: unknown) => {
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
