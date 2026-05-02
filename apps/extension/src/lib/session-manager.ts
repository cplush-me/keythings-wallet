// Account type - define locally if needed
type Account = {
	publicKeyString: { toString(): string };
	sign: (data: Uint8Array) => Promise<Uint8Array>;
};

/**
 * Session Manager for Keeta Wallet
 *
 * @deprecated Use SessionManagerService from session-manager-effect.ts instead
 *
 * This class manages session state and communicates with the background script
 * for wallet operations like lock/unlock, session persistence, etc.
 */

import { normalizeAccountPublicKey } from './public-key-utils';
import type {
	SessionControlRequest,
	SessionControlResponse,
	SessionData,
	SessionStateSnapshot,
	SessionUnlockResult
} from './session-types';
import type { SessionNetworkName } from './session-types';
import { secureLogger } from './secure-logger';

const DEFAULT_LOCK_TIMEOUT_MINUTES = 5;
const MIN_LOCK_TIMEOUT_MINUTES = 1;

export interface SessionManager {
	isSessionActive: () => boolean;
	getSessionData: () => SessionData | null;
	getState: () => { hasMnemonic: boolean; hasUnlockedSeed: boolean };
	saveSession: (
		account: Account,
		seedHex: string | null,
		network: SessionNetworkName,
		mnemonic?: string,
		walletId?: string | null,
	) => void;
	lockSession: () => void;
	unlockSession: (
		password: string,
	) => Promise<{ success: boolean; error: string; remainingAttempts?: number }>;
	clearSession: () => void;
	updateActivity: () => void;
	checkTimeout: () => boolean;
	isLockedOut: () => boolean;
	getRemainingLockoutTime: () => number;
	getUnlockedSeedBytes: () => Promise<Uint8Array | null>;
	getMnemonic: () => Promise<string | null>;
	getSessionSecrets: () => Promise<{ mnemonic: string | null; unlockedSeed: Uint8Array | null }>;
	setLockTimeoutMinutes: (minutes: number) => void;
	waitForInitialLoad: () => Promise<void>;
	subscribe: (listener: () => void) => () => void;
}

const delay = (ms: number): Promise<void> =>
	new Promise((resolve) => {
		setTimeout(resolve, ms);
	});


const MAX_INITIAL_REFRESH_ATTEMPTS = 10;
const TRANSPORT_RETRY_ATTEMPTS = 8;
const TRANSPORT_RETRY_DELAY_MS = 200;
const STARTUP_GRACE_MS = 500;
const NO_RECEIVER_BONUS_DELAY_MS = 300;

const sendSessionRequest = <T extends SessionControlResponse>(
	message: SessionControlRequest
): Promise<T> => {
	const attemptSend = (attempt: number): Promise<T> =>
		new Promise((resolve, reject) => {
			try {
				if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
					secureLogger.warn('Session Manager: chrome runtime is unavailable');
					reject(new Error('Keeta extension runtime is unavailable'));
					return;
				}

				chrome.runtime.sendMessage(message, (response: T) => {
					if (chrome.runtime.lastError) {
						const messageText = chrome.runtime.lastError.message ?? 'Unknown error';
						const normalizedMessage = messageText.includes('Receiving end does not exist')
							? 'Background controller is unavailable. Please ensure the extension is fully loaded.'
							: messageText;

						if (attempt < TRANSPORT_RETRY_ATTEMPTS) {
							const bonusDelay = normalizedMessage.includes('unavailable') || normalizedMessage.includes('Receiving end does not exist')
								? NO_RECEIVER_BONUS_DELAY_MS
								: 0;
							setTimeout(() => {
								void attemptSend(attempt + 1).then(resolve).catch((error: unknown) => {
									reject(error instanceof Error ? error : new Error(String(error)));
								});
							}, TRANSPORT_RETRY_DELAY_MS * (attempt + 1) + bonusDelay);
							return;
						}

						reject(new Error(normalizedMessage));
						return;
					}

					if (response === null || response === undefined) {
						if (attempt < TRANSPORT_RETRY_ATTEMPTS) {
							setTimeout(() => {
								void attemptSend(attempt + 1).then(resolve).catch((error: unknown) => {
									reject(error instanceof Error ? error : new Error(String(error)));
								});
							}, TRANSPORT_RETRY_DELAY_MS * (attempt + 1));
							return;
						}
						reject(new Error('No response received from background script'));
						return;
					}

					resolve(response);
				});
			} catch (error: unknown) {
				if (attempt < TRANSPORT_RETRY_ATTEMPTS) {
					setTimeout(() => {
						void attemptSend(attempt + 1).then(resolve).catch((error: unknown) => {
							reject(error instanceof Error ? error : new Error(String(error)));
						});
					}, TRANSPORT_RETRY_DELAY_MS * (attempt + 1));
					return;
				}
				reject(error instanceof Error ? error : new Error('Failed to send session command'));
			}
		});

	return (attemptSend(0));
};

class SessionManagerProxy implements SessionManager {
	private sessionData: SessionData | null = null;
	private lockTimeoutMs: number = DEFAULT_LOCK_TIMEOUT_MINUTES * 60 * 1000;
	private remoteHasMnemonic = false;
	private remoteHasUnlockedSeed = false;
	private initialLoadPromise: Promise<void>;
	private secretsRequest: Promise<{ mnemonic: string | null; unlockedSeed: Uint8Array | null }> | null = null;
	private sessionMnemonic: string | null = null;
	private unlockedSeed: Uint8Array | null = null;
	private lastActivityAt: number | null = null;
	private listeners = new Set<() => void>();

	constructor() {
		this.initialLoadPromise = delay(STARTUP_GRACE_MS).then(() => this.refreshState());

		if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
			chrome.runtime.onMessage.addListener((message) => {
				if (message && typeof message === 'object') {
					const type: unknown = Reflect.get(message, 'type');
					if (type === 'keeta:session:lock-changed') {
						void this.refreshState().then(() => {
							this.notifyListeners();
						});
					}
				}
			});
		}
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return (() => {
			this.listeners.delete(listener);
		});
	}

	private notifyListeners(): void {
		for (const listener of this.listeners) {
			try {
				listener();
			} catch (error) {
				secureLogger.error('Session listener error:', error);
			}
		}
	}

	private applySnapshot(snapshot: SessionStateSnapshot | null): void {
		if (!snapshot) {
			this.sessionData = null;
			this.lockTimeoutMs = DEFAULT_LOCK_TIMEOUT_MINUTES * 60 * 1000;
			this.remoteHasMnemonic = false;
			this.remoteHasUnlockedSeed = false;
			this.lastActivityAt = null;
			return;
		}

		this.sessionData = snapshot.session;
		this.lockTimeoutMs = snapshot.lockTimeoutMs;
		this.remoteHasMnemonic = snapshot.hasMnemonic;
		this.remoteHasUnlockedSeed = snapshot.hasUnlockedSeed;
		this.lastActivityAt = snapshot.session && !snapshot.session.isLocked ? Date.now() : null;
	}

	private async refreshState(): Promise<void> {
		let attempt = 0;
		while (attempt < MAX_INITIAL_REFRESH_ATTEMPTS) {
			try {
				const response = await sendSessionRequest({ type: 'keeta:session:get-state' });

				if (!response?.ok) {
					const errorMessage = response?.error || 'Invalid response from background script';
					throw (new Error(errorMessage));
				}
				this.applySnapshot(response.state);
				this.ensureSecretsConsistency(response.state);
				return;
			} catch (rawError) {
				attempt += 1;
				const error = rawError instanceof Error ? rawError : new Error('Failed to refresh session state');
				const errorMessage = error instanceof Error ? error.message : String(error);
				secureLogger.warn(`Failed to refresh session state (attempt ${attempt}): ${errorMessage}`);

				if (attempt >= MAX_INITIAL_REFRESH_ATTEMPTS) {
					this.applySnapshot(null);
					break;
				}

				await delay(TRANSPORT_RETRY_DELAY_MS * attempt);
			}
		}
	}

	private async runCommand(
		message: SessionControlRequest
	): Promise<SessionControlResponse> {
		try {
			await this.waitForInitialLoad();
		} catch {
			// ignore errors from initial load; command will attempt anyway
		}

		const response = await sendSessionRequest(message);
		if (!response?.ok) {
			const errorMessage = response?.error || 'Invalid response from background script';
			throw (new Error(errorMessage));
		}

		this.applySnapshot(response.state);
		this.ensureSecretsConsistency(response.state);
		return (response);
	}

	async waitForInitialLoad(): Promise<void> {
		try {
			await this.initialLoadPromise;
		} catch {
			if (process.env.NODE_ENV !== 'production') {
				// Silently ignore session load errors in development
			}
		}
	}

	isSessionActive(): boolean {
		return (this.sessionData !== null &&
			!this.sessionData.isLocked &&
			!this.checkTimeout());
	}

	getSessionData(): SessionData | null {
		return (this.sessionData);
	}

	getState(): { hasMnemonic: boolean; hasUnlockedSeed: boolean } {
		return ({
			hasMnemonic: this.remoteHasMnemonic,
			hasUnlockedSeed: this.remoteHasUnlockedSeed
		});
	}

	saveSession(
		account: Account,
		seedHex: string | null,
		network: SessionNetworkName,
		mnemonic?: string,
		walletId?: string | null
	): void {
		const publicKeyString = normalizeAccountPublicKey(account);

		if (!publicKeyString) {
			secureLogger.warn('Session Manager: unable to derive public key string from account');
			return;
		}

		this.sessionMnemonic = mnemonic ?? null;

		void this.runCommand({
			type: 'keeta:session:save',
			payload: {
				publicKey: publicKeyString,
				network,
				seedHex,
				mnemonic: mnemonic ?? null,
				walletId: walletId ?? null
			}
		}).catch((error: unknown) => {
			secureLogger.warn('Failed to persist session via background controller:', error);
		});
	}

	lockSession(): void {
		this.sessionMnemonic = null;
		if (this.unlockedSeed) {
			this.unlockedSeed.fill(0);
			this.unlockedSeed = null;
		}
		this.lastActivityAt = null;
		if (this.sessionData && !this.sessionData.isLocked) {
			this.sessionData = {
				...this.sessionData,
				account: { ...this.sessionData.account },
				isLocked: true
			};
		}
		void this.runCommand({ type: 'keeta:session:lock' }).catch((error: unknown) => {
			secureLogger.warn('Failed to lock session via background controller:', error);
		});
	}

	async unlockSession(password: string): Promise<SessionUnlockResult> {
		try {
			const response = await this.runCommand({ type: 'keeta:session:unlock', password });
			if (response.ok && response.kind === 'unlock') {
				return (response.unlock);
			}
			return ({ success: false, error: 'Unexpected unlock response' });
		} catch (error) {
			secureLogger.warn('Failed to unlock session via background controller:', error);
			return ({ success: false, error: error instanceof Error ? error.message : 'Failed to unlock wallet' });
		}
	}

	clearSession(): void {
		this.applySnapshot(null);
		void this.runCommand({ type: 'keeta:session:clear' }).catch((error: unknown) => {
			secureLogger.warn('Failed to clear session via background controller:', error);
		});
	}

	updateActivity(): void {
		if (!this.sessionData || this.sessionData.isLocked) {
			this.lastActivityAt = null;
			return;
		}

		this.lastActivityAt = Date.now();
		void this.runCommand({ type: 'keeta:session:touch' }).catch((error: unknown) => {
			secureLogger.warn('Failed to refresh session activity via background controller:', error);
		});
	}

	checkTimeout(): boolean {
		if (!this.sessionData) {
			return (false);
		}

		if (this.sessionData.isLocked) {
			return (true);
		}

		if (!this.lastActivityAt || this.lockTimeoutMs <= 0) {
			return (false);
		}

		return (Date.now() - this.lastActivityAt >= this.lockTimeoutMs);
	}


	isLockedOut(): boolean {
		const lockoutUntil = this.sessionData?.lockoutUntil;
		if (!lockoutUntil) {
			return (false);
		}
		return (Date.now() < lockoutUntil);
	}

	getRemainingLockoutTime(): number {
		const lockoutUntil = this.sessionData?.lockoutUntil;
		if (!lockoutUntil) {
			return (0);
		}
		return (Math.max(0, lockoutUntil - Date.now()));
	}

	private ensureSecretsConsistency(state: SessionStateSnapshot): void {
		if (!state.hasMnemonic && !state.hasUnlockedSeed) {
			this.secretsRequest = null;
			return;
		}

		this.secretsRequest = null;
	}

	private async fetchSecrets(): Promise<{ mnemonic: string | null; unlockedSeed: Uint8Array | null }> {
		if (!this.remoteHasMnemonic && !this.remoteHasUnlockedSeed) {
			return ({ mnemonic: null, unlockedSeed: null });
		}

		try {
			const response = await sendSessionRequest({ type: 'keeta:session:get-secrets' });
			if (!response?.ok || response.kind !== 'secrets') {
				const errorMessage = !response?.ok ? response?.error : 'Failed to load session secrets';
				throw (new Error(errorMessage));
			}

			this.applySnapshot(response.state);

			const unlockedSeedSource = response.secrets.unlockedSeed ?? null;
			const unlockedSeed = unlockedSeedSource ? new Uint8Array(unlockedSeedSource) : null;

			if (unlockedSeedSource) {
				unlockedSeedSource.fill(0);
			}

			return ({
				mnemonic: response.secrets.mnemonic,
				unlockedSeed
			});
		} catch (error) {
			this.remoteHasMnemonic = false;
			this.remoteHasUnlockedSeed = false;
			throw (error);
		}
	}

	async getSessionSecrets(): Promise<{ mnemonic: string | null; unlockedSeed: Uint8Array | null }> {
		if (!this.remoteHasMnemonic && !this.remoteHasUnlockedSeed) {
			return ({ mnemonic: null, unlockedSeed: null });
		}

		if (!this.secretsRequest) {
			this.secretsRequest = this.fetchSecrets();
		}

		try {
			const result = await this.secretsRequest;
			// Invalidate cache immediately after serving to minimise exposure
			this.secretsRequest = null;
			return (result);
		} catch (error) {
			this.secretsRequest = null;
			throw (error);
		}
	}

	async getUnlockedSeedBytes(): Promise<Uint8Array | null> {
		const { unlockedSeed } = await this.getSessionSecrets();
		if (!unlockedSeed) {
			return (null);
		}
		return (unlockedSeed);
	}

	async getMnemonic(): Promise<string | null> {
		const { mnemonic } = await this.getSessionSecrets();
		return (mnemonic);
	}

	setLockTimeoutMinutes(minutes: number): void {
		const clampedMinutes = Number.isFinite(minutes)
			? Math.max(MIN_LOCK_TIMEOUT_MINUTES, Math.floor(minutes))
			: DEFAULT_LOCK_TIMEOUT_MINUTES;

		this.lockTimeoutMs = clampedMinutes * 60 * 1000;

		void this.runCommand({ type: 'keeta:session:set-lock-timeout', minutes: clampedMinutes }).catch(
			(error: unknown) => {
				secureLogger.warn('Failed to update lock timeout via background controller:', error);
			}
		);
	}
}

export const sessionManager: SessionManager = new SessionManagerProxy();

// ============================================================================
// Effect-TS Exports (for backward compatibility)
// ============================================================================

export type { SessionManagerService, SessionManagerError, SessionData } from './session-manager-effect';
export {
	SessionManagerServiceTag,
	makeSessionManagerService,
	makeSessionManagerLayer
} from './session-manager-effect';
