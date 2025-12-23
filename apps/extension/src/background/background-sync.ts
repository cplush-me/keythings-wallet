import { UserClient } from '@keetanetwork/keetanet-client';
import { db } from '../lib/db';
import { sessionController } from './session-controller';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { secureLogger } from '../lib/secure-logger';
import { accountFromSeed } from '../lib/keeta-sdk-service';
import { mapNetworkToSDK } from '../lib/network-utils';
import { MessagingService } from '../lib/messaging-service';
import * as KeetaNet from '@keetanetwork/keetanet-client';

const normaliseAddress = (value: unknown): string => {
	const normalised = normalizeAccountPublicKey(value);
	if (!normalised) {
		return ('');
	}
	return (normalised.trim());
};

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

export const runBackgroundMessageSync = async (): Promise<void> => {
	const state = await sessionController.getState();
	if (!state.session || state.session.isLocked) {
		return;
	}

	const secrets = sessionController.getSecretsForInternalUse();
	if (!secrets.unlockedSeed) {
		return;
	}

	const seed = new Uint8Array(secrets.unlockedSeed);
	const network = state.session.network;
	const accountAddress = normalizeAccountPublicKey(state.session.account.publicKeyString);
	if (!accountAddress) {
		return;
	}

	// Resolve account index
	const accountIndex = resolveAccountIndex(seed, accountAddress);
	if (accountIndex === undefined) {
		secureLogger.warn('[BackgroundSync] Could not resolve account index');
		return;
	}

	const account = await accountFromSeed(seed, accountIndex);
	if (!account) {
		return;
	}

	const client = UserClient.fromNetwork(mapNetworkToSDK(network), account);

	// Sync logic: reuse MessagingService to ingest latest memos (plaintext)
	try {
		const service = new MessagingService(client, db, accountAddress);
		await service.syncMessages(200);
	} catch (error) {
		secureLogger.warn('[BackgroundSync] message sync failed', error);
	}
};
