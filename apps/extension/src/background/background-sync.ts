import { Effect } from 'effect';
import { UserClient } from '@keetanetwork/keetanet-client';
import { db } from '../lib/db';
import { enforceMessagingCacheRetentionEffect, messagingCacheLayer } from '~/features/messaging/model/messaging-cache-effect';
import {
	getSessionSecretsSnapshotEffect,
	getSessionStateEffect,
	sessionControllerLayer
} from './session-controller-effect';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { secureLogger } from '../lib/secure-logger';
import { accountFromSeed } from '../lib/keeta-sdk-service';
import { mapNetworkToSDK, getNetworkTrustedCAs } from '../lib/network-utils';
import { makeMessagingServiceLayer, syncMessagesEffect } from '~/features/messaging/model/messaging-service-effect';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { runBackgroundEffect } from './effect-runtime';

// Account Index Cache (Shared with service-worker if possible, but duplicated here for simplicity)
const accountIndexCache = new Map<string, number>();

const resolveAccountIndex = (seed: Uint8Array, targetAddress: string): number | undefined => {
	const cached = accountIndexCache.get(targetAddress);
	if (cached !== undefined) {
		return (cached);
	}

	for (let i = 0; i < 20; i++) {
		const tempBuf = new Uint8Array(seed);
		const tempAccount = KeetaNet.lib.Account.fromSeed(tempBuf.buffer, i);
		const tempPubBytes = new Uint8Array(tempAccount.publicKey.get());
		const tempPubInfo = KeetaNet.lib.Account.fromPublicKeyString(targetAddress);
		const expectedPubBytes = new Uint8Array(tempPubInfo.publicKey.get());

		// Compare bytes manually
		let match = true;
		if (tempPubBytes.length !== expectedPubBytes.length) {
			match = false;
		} else {
			for (let j = 0; j < tempPubBytes.length; j++) {
				if (tempPubBytes[j] !== expectedPubBytes[j]) {
					match = false;
					break;
				}
			}
		}

		if (match) {
			accountIndexCache.set(targetAddress, i);
			return (i);
		}
	}
	return (undefined);
};

/**
 * Extended options for UserClient that include properties missing from SDK types
 * but supported at runtime.
 */
interface ExtendedUserClientOptions extends NonNullable<Parameters<typeof UserClient.fromNetwork>[2]> {
	trustedCAs?: string[];
}

const messageSyncEffect = (): Effect.Effect<void> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();
		if (!state.session || state.session.isLocked) {
			return (undefined);
		}

		const secrets = yield* getSessionSecretsSnapshotEffect();
		const unlockedSeed = secrets.unlockedSeed;
		if (!unlockedSeed) {
			return (undefined);
		}

		const seed = yield* Effect.acquireRelease(
			Effect.sync(() => new Uint8Array(unlockedSeed)),
			(leased) => Effect.sync(() => leased.fill(0))
		);

		const network = state.session.network;
		const accountAddress = normalizeAccountPublicKey(state.session.account.publicKeyString);
		if (!accountAddress) {
			return (undefined);
		}

		const accountIndex = resolveAccountIndex(seed, accountAddress);
		if (accountIndex === undefined) {
			secureLogger.warn('[BackgroundSync] Could not resolve account index');
			return (undefined);
		}

		const account = yield* Effect.tryPromise({
			try: () => accountFromSeed(seed, accountIndex),
			catch: (cause) => cause
		}).pipe(
			Effect.catchAll(() => Effect.succeed(null))
		);
		if (!account) {
			return (undefined);
		}

		const client = yield* Effect.try({
			try: () => {
				const trustedCAs = getNetworkTrustedCAs(network);
				// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
				return (UserClient.fromNetwork(mapNetworkToSDK(network), account, { trustedCAs } as ExtendedUserClientOptions));
			},
			catch: (cause) => cause
		}).pipe(
			Effect.catchAll(() => Effect.succeed(null))
		);
		if (!client) {
			return (undefined);
		}

		yield* syncMessagesEffect(200).pipe(Effect.provide(makeMessagingServiceLayer(client, db, accountAddress, seed)));
		yield* enforceMessagingCacheRetentionEffect().pipe(Effect.provide(messagingCacheLayer));
	})
		.pipe(
			Effect.scoped,
			Effect.provide(sessionControllerLayer),
			Effect.catchAll((error) => {
				secureLogger.warn('[BackgroundSync] message sync failed', error);
				return (Effect.succeed(undefined));
			})
		);

export const runBackgroundMessageSync = (): Promise<void> =>
	runBackgroundEffect(messageSyncEffect());
