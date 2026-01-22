import { Context, Data, Effect, Layer } from 'effect';
import type { SessionNetworkName, SessionStateSnapshot, SessionUnlockResult } from './session-types';

const DEFAULT_LOCK_TIMEOUT_MINUTES = 5;
const MIN_LOCK_TIMEOUT_MINUTES = 1;

export class SessionManagerError extends Data.TaggedError('SessionManagerError')<{
	message: string;
	cause?: unknown;
}> {}

interface SessionData {
	account: { publicKeyString: string };
	network: SessionNetworkName;
	isLocked: boolean;
	failedAttempts: number;
	lockoutUntil: number | null;
	nextAttemptAllowedAt?: number | null;
	walletId?: string | null;
}

export interface SessionManagerService {
	isSessionActive: () => Effect.Effect<boolean, SessionManagerError>;
	getSessionData: () => Effect.Effect<SessionData | null, SessionManagerError>;
	getState: () => Effect.Effect<{ hasMnemonic: boolean; hasUnlockedSeed: boolean }, SessionManagerError>;
	saveSession: (
		publicKey: string,
		seedHex: string | null,
		network: SessionNetworkName,
		mnemonic?: string | null,
		walletId?: string | null
	) => Effect.Effect<void, SessionManagerError>;
	lockSession: () => Effect.Effect<void, SessionManagerError>;
	unlockSession: (password: string) => Effect.Effect<SessionUnlockResult, SessionManagerError>;
	clearSession: () => Effect.Effect<void, SessionManagerError>;
	updateActivity: () => Effect.Effect<void, SessionManagerError>;
	checkTimeout: () => Effect.Effect<boolean, SessionManagerError>;
	isLockedOut: () => Effect.Effect<boolean, SessionManagerError>;
	getRemainingLockoutTime: () => Effect.Effect<number, SessionManagerError>;
	getUnlockedSeedBytes: () => Effect.Effect<Uint8Array | null, SessionManagerError>;
	getMnemonic: () => Effect.Effect<string | null, SessionManagerError>;
	getSessionSecrets: () => Effect.Effect<{ mnemonic: string | null; unlockedSeed: Uint8Array | null }, SessionManagerError>;
	setLockTimeoutMinutes: (minutes: number) => Effect.Effect<void, SessionManagerError>;
}

export const SessionManagerServiceTag = Context.GenericTag<SessionManagerService>('SessionManagerService');

const sendSessionRequest = <T>(message: object): Effect.Effect<T, SessionManagerError> =>
	Effect.tryPromise({
		try: () =>
			new Promise<T>((resolve, reject) => {
				if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
					reject(new Error('Chrome runtime unavailable'));
					return;
				}

				chrome.runtime.sendMessage(message, (response: T) => {
					const lastError = chrome.runtime?.lastError;
					if (lastError) {
						const messageText = lastError.message ?? 'Failed to reach background script';
						const normalizedMessage = messageText.includes('Receiving end does not exist')
							? 'Background controller is unavailable. Please ensure the extension is fully loaded.'
							: messageText;
						reject(new Error(normalizedMessage));
						return;
					}

					if (response === null || response === undefined) {
						reject(new Error('No response received from background script'));
						return;
					}

					resolve(response);
				});
			}),
		catch: (cause) => new SessionManagerError({ message: 'Session request failed', cause })
	});

interface SessionResponseObject {
	ok?: unknown;
	error?: string;
}

const isSessionResponseObject = (value: unknown): value is SessionResponseObject =>
	typeof value === 'object' && value !== null && 'ok' in value;

const runSessionCommand = <T>(message: object): Effect.Effect<T, SessionManagerError> =>
	sendSessionRequest(message).pipe(
		Effect.flatMap((response) => {
			if (!isSessionResponseObject(response)) {
				return (Effect.fail(new SessionManagerError({ message: 'Invalid response format' })));
			}

			const ok = response.ok;
			if (ok !== true) {
				const errorMessage = response.error ?? 'Command failed';
				return (Effect.fail(new SessionManagerError({ message: errorMessage })));
			}

			// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
			return (Effect.succeed(response as T));
		})
	);

export const makeSessionManagerService = (): Effect.Effect<SessionManagerService> =>
	Effect.succeed({
		isSessionActive: () =>
			Effect.gen(function* () {
				const response = yield* runSessionCommand<{ ok: true; state: SessionStateSnapshot }>({
					type: 'keeta:session:get-state'
				});
				const state = response.state;
				return (state.session !== null && !state.session.isLocked && state.hasUnlockedSeed);
			}),

		getSessionData: () =>
			Effect.gen(function* () {
				const response = yield* runSessionCommand<{ ok: true; state: SessionStateSnapshot }>({
					type: 'keeta:session:get-state'
				});
				return (response.state.session);
			}),

		getState: () =>
			Effect.gen(function* () {
				const response = yield* runSessionCommand<{ ok: true; state: SessionStateSnapshot }>({
					type: 'keeta:session:get-state'
				});
				const state = response.state;
				return ({
					hasMnemonic: state.hasMnemonic,
					hasUnlockedSeed: state.hasUnlockedSeed
				});
			}),

		saveSession: (publicKey, seedHex, network, mnemonic, walletId) =>
			runSessionCommand<{ ok: true; state: SessionStateSnapshot }>({
				type: 'keeta:session:save',
				payload: { publicKey, network, seedHex, mnemonic: mnemonic ?? null, walletId: walletId ?? null }
			}).pipe(Effect.asVoid),

		lockSession: () =>
			runSessionCommand<{ ok: true; state: SessionStateSnapshot }>({
				type: 'keeta:session:lock'
			}).pipe(Effect.asVoid),

		unlockSession: (password) =>
			runSessionCommand<{ ok: true; state: SessionStateSnapshot; unlock: SessionUnlockResult }>({
				type: 'keeta:session:unlock',
				password
			}).pipe(
				Effect.map((response) => {
					if ('unlock' in response) {
						return (response.unlock);
					}
					return ({ success: false, error: 'Unexpected unlock response' });
				})
			),

		clearSession: () =>
			runSessionCommand<{ ok: true; state: SessionStateSnapshot }>({
				type: 'keeta:session:clear'
			}).pipe(Effect.asVoid),

		updateActivity: () =>
			runSessionCommand<{ ok: true; state: SessionStateSnapshot }>({
				type: 'keeta:session:touch'
			}).pipe(Effect.asVoid),

		checkTimeout: () =>
			Effect.gen(function* () {
				const response = yield* runSessionCommand<{ ok: true; state: SessionStateSnapshot }>({
					type: 'keeta:session:get-state'
				});
				const state = response.state;
				if (!state.session) {return (false);}
				if (state.session.isLocked) {return (true);}
				return (state.hasUnlockedSeed && state.lockTimeoutMs > 0);
			}),

		isLockedOut: () =>
			Effect.gen(function* () {
				const response = yield* runSessionCommand<{ ok: true; state: SessionStateSnapshot }>({
					type: 'keeta:session:get-state'
				});
				const lockoutUntil = response.state.session?.lockoutUntil;
				if (!lockoutUntil) {return (false);}
				return (Date.now() < lockoutUntil);
			}),

		getRemainingLockoutTime: () =>
			Effect.gen(function* () {
				const response = yield* runSessionCommand<{ ok: true; state: SessionStateSnapshot }>({
					type: 'keeta:session:get-state'
				});
				const lockoutUntil = response.state.session?.lockoutUntil;
				if (!lockoutUntil) {return (0);}
				return (Math.max(0, lockoutUntil - Date.now()));
			}),

		getSessionSecrets: () =>
			Effect.gen(function* () {
				const response = yield* runSessionCommand<{
					ok: true;
					state: SessionStateSnapshot;
					secrets: { mnemonic: string | null; unlockedSeed: number[] | null };
				}>({ type: 'keeta:session:get-secrets' });

				const unlockedSeedSource = response.secrets.unlockedSeed ?? null;
				const unlockedSeed = unlockedSeedSource ? new Uint8Array(unlockedSeedSource) : null;

				return ({
					mnemonic: response.secrets.mnemonic,
					unlockedSeed
				});
			}),

		getUnlockedSeedBytes: () =>
			Effect.gen(function* () {
				const response = yield* runSessionCommand<{
					ok: true;
					state: SessionStateSnapshot;
					secrets: { mnemonic: string | null; unlockedSeed: number[] | null };
				}>({ type: 'keeta:session:get-secrets' });

				const unlockedSeedSource = response.secrets.unlockedSeed ?? null;
				return (unlockedSeedSource ? new Uint8Array(unlockedSeedSource) : null);
			}),

		getMnemonic: () =>
			Effect.gen(function* () {
				const response = yield* runSessionCommand<{
					ok: true;
					state: SessionStateSnapshot;
					secrets: { mnemonic: string | null; unlockedSeed: number[] | null };
				}>({ type: 'keeta:session:get-secrets' });

				return (response.secrets.mnemonic);
			}),

		setLockTimeoutMinutes: (minutes) =>
			Effect.gen(function* () {
				const clampedMinutes = Number.isFinite(minutes)
					? Math.max(MIN_LOCK_TIMEOUT_MINUTES, Math.floor(minutes))
					: DEFAULT_LOCK_TIMEOUT_MINUTES;

				yield* runSessionCommand<{ ok: true; state: SessionStateSnapshot }>({
					type: 'keeta:session:set-lock-timeout',
					minutes: clampedMinutes
				}).pipe(Effect.asVoid);
			})
	});

export const makeSessionManagerLayer = () =>
	Layer.effect(SessionManagerServiceTag, makeSessionManagerService());

export type { SessionData };
