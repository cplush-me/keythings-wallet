import { Context, Data, Effect, Layer } from 'effect';
import type {
	SessionMismatchReason,
	SessionNetworkName,
	SessionSecretsSnapshot,
	SessionStateSnapshot,
	SessionUnlockResult
} from '../lib/session-types';
import { runBackgroundEffect } from './effect-runtime';
import { sessionController } from './session-controller';

export class SessionControllerError extends Data.TaggedError('SessionControllerError')<{
	operation: string;
	cause?: unknown;
}> {}

export interface SessionControllerService {
	getState: () => Effect.Effect<SessionStateSnapshot, SessionControllerError>;
	getSecretsSnapshot: () => Effect.Effect<SessionSecretsSnapshot, SessionControllerError>;
	getUnlockedSeedSnapshot: () => Effect.Effect<Uint8Array | null, SessionControllerError>;
	exportSecretsForSender: (
		sender: chrome.runtime.MessageSender
	) => Effect.Effect<{ state: SessionStateSnapshot; secrets: SessionSecretsSnapshot } | null, SessionControllerError>;
	saveSession: (
		publicKey: string,
		network: SessionNetworkName,
		seedHex: string | null,
		mnemonic?: string | null,
		walletId?: string | null
	) => Effect.Effect<SessionStateSnapshot, SessionControllerError>;
	lockSession: () => Effect.Effect<SessionStateSnapshot, SessionControllerError>;
	unlockSession: (password: string) => Effect.Effect<{ state: SessionStateSnapshot; result: SessionUnlockResult }, SessionControllerError>;
	clearSession: () => Effect.Effect<SessionStateSnapshot, SessionControllerError>;
	touchSession: () => Effect.Effect<SessionStateSnapshot, SessionControllerError>;
	applyLockTimeoutSetting: (minutes: number) => Effect.Effect<SessionStateSnapshot, SessionControllerError>;
	recordMismatch: (reason: SessionMismatchReason) => Effect.Effect<SessionStateSnapshot, SessionControllerError>;
	switchNetwork: (network: SessionNetworkName) => Effect.Effect<SessionStateSnapshot, SessionControllerError>;
}

export const SessionControllerServiceTag = Context.GenericTag<SessionControllerService>('SessionControllerService');

const effectify = <A>(operation: string, action: () => Promise<A>): Effect.Effect<A, SessionControllerError> =>
	Effect.tryPromise({
		try: action,
		catch: (cause) => new SessionControllerError({ operation, cause })
	});

export const sessionControllerServiceLive: SessionControllerService = {
	getState: () => effectify('getState', () => sessionController.getState()),
	getSecretsSnapshot: () => Effect.sync(() => sessionController.getSecretsForInternalUse()),
	getUnlockedSeedSnapshot: () => Effect.sync(() => sessionController.getUnlockedSeedSnapshot()),
	exportSecretsForSender: (sender) => effectify('exportSecretsForSender', () => sessionController.exportSecretsForSender(sender)),
	saveSession: (publicKey, network, seedHex, mnemonic, walletId) =>
		effectify('saveSession', () => sessionController.saveSession(publicKey, network, seedHex, mnemonic, walletId)),
	lockSession: () => effectify('lockSession', () => sessionController.lockSession()),
	unlockSession: (password) => effectify('unlockSession', () => sessionController.unlockSession(password)),
	clearSession: () => effectify('clearSession', () => sessionController.clearSession()),
	touchSession: () => effectify('touchSession', () => sessionController.touchSession()),
	applyLockTimeoutSetting: (minutes) => effectify('applyLockTimeoutSetting', () => sessionController.applyLockTimeoutSetting(minutes)),
	recordMismatch: (reason) => effectify('recordMismatch', () => sessionController.recordMismatch(reason)),
	switchNetwork: (network) => effectify('switchNetwork', () => sessionController.switchNetwork(network))
};

export const sessionControllerLayer = Layer.succeed(SessionControllerServiceTag, sessionControllerServiceLive);

export const provideSessionController = <A, E, R>(
	effect: Effect.Effect<A, E, R | SessionControllerService>
): Effect.Effect<A, E, R> =>
	Effect.provide(effect, sessionControllerLayer);

export const runSessionControllerEffect = <A>(
	effect: Effect.Effect<A, SessionControllerError, SessionControllerService>
): Promise<A> => runBackgroundEffect(Effect.provide(effect, sessionControllerLayer));

export const getSessionStateEffect = () =>
	SessionControllerServiceTag.pipe(Effect.flatMap((service) => service.getState()));

export const getSessionSecretsSnapshotEffect = () =>
	SessionControllerServiceTag.pipe(Effect.flatMap((service) => service.getSecretsSnapshot()));

export const getUnlockedSeedSnapshotEffect = () =>
	SessionControllerServiceTag.pipe(Effect.flatMap((service) => service.getUnlockedSeedSnapshot()));

export const exportSessionSecretsForSenderEffect = (sender: chrome.runtime.MessageSender) =>
	SessionControllerServiceTag.pipe(Effect.flatMap((service) => service.exportSecretsForSender(sender)));

export const saveSessionEffect = (
	publicKey: string,
	network: SessionNetworkName,
	seedHex: string | null,
	mnemonic?: string | null,
	walletId?: string | null
) => SessionControllerServiceTag.pipe(
	Effect.flatMap((service) => service.saveSession(publicKey, network, seedHex, mnemonic, walletId))
);

export const lockSessionEffect = () =>
	SessionControllerServiceTag.pipe(Effect.flatMap((service) => service.lockSession()));

export const unlockSessionEffect = (password: string) =>
	SessionControllerServiceTag.pipe(Effect.flatMap((service) => service.unlockSession(password)));

export const clearSessionEffect = () =>
	SessionControllerServiceTag.pipe(Effect.flatMap((service) => service.clearSession()));

export const touchSessionEffect = () =>
	SessionControllerServiceTag.pipe(Effect.flatMap((service) => service.touchSession()));

export const applyLockTimeoutSettingEffect = (minutes: number) =>
	SessionControllerServiceTag.pipe(Effect.flatMap((service) => service.applyLockTimeoutSetting(minutes)));

export const recordSessionMismatchEffect = (reason: SessionMismatchReason) =>
	SessionControllerServiceTag.pipe(Effect.flatMap((service) => service.recordMismatch(reason)));

export const switchSessionNetworkEffect = (network: SessionNetworkName) =>
	SessionControllerServiceTag.pipe(Effect.flatMap((service) => service.switchNetwork(network)));
