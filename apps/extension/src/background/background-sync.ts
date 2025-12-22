import { UserClient } from '@keetanetwork/keetanet-client';
import {
	fetchHistoryPage,
	unpackQuickMessage,
	base64ToBytes
} from '@keetanetwork/wallet-core';
import { z } from 'zod';
import { db, type MessageCacheDB } from '../lib/db';
import { sessionController } from './session-controller';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { secureLogger } from '../lib/secure-logger';
import { accountFromSeed } from '../lib/keeta-sdk-service';
import { mapNetworkToSDK } from '../lib/network-utils';
import * as KeetaNet from '@keetanetwork/keetanet-client';

const V4_PREFIX_BYTES = new TextEncoder().encode('v4d');
const V5_PREFIX_BYTES = new Uint8Array([0x76, 0x35, 0x6d]); // 'v5m'
const V6_PREFIX_BYTES = new Uint8Array([0x76, 0x36, 0x6d]); // 'v6m'

const MEMO_SCHEMA = z
	.string()
	.min(1)
	.max(1024)
	.regex(/^[A-Za-z0-9+/_=-]+$/, 'Invalid memo payload');

type ParsedSecureMemo = {
	memo: string;
	bytes: Uint8Array;
	version: 'v4' | 'v5' | 'v6';
};

const normaliseBase64Url = (value: string): string => {
	const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
	const padLength = (4 - (base64.length % 4)) % 4;
	return (base64 + '='.repeat(padLength));
};

const hasPrefix = (bytes: Uint8Array, prefix: Uint8Array): boolean => {
	if (bytes.length < prefix.length) { return (false); }
	for (let i = 0; i < prefix.length; i++) {
		if (bytes[i] !== prefix[i]) { return (false); }
	}
	return (true);
};

const parseSecureMemo = (memoRaw: string): ParsedSecureMemo | null => {
	const trimmed = memoRaw.trim();
	if (!trimmed) {
		return (null);
	}
	const parsed = MEMO_SCHEMA.safeParse(trimmed);
	if (!parsed.success) {
		return (null);
	}
	const normalized = normaliseBase64Url(parsed.data);
	try {
		const bytes = base64ToBytes(normalized);

		if (hasPrefix(bytes, V6_PREFIX_BYTES)) {
			return ({ memo: normalized, bytes, version: 'v6' });
		}
		if (hasPrefix(bytes, V5_PREFIX_BYTES)) {
			return ({ memo: normalized, bytes, version: 'v5' });
		}
		if (hasPrefix(bytes, V4_PREFIX_BYTES)) {
			return ({ memo: normalized, bytes, version: 'v4' });
		}
		return (null);
	} catch {
		return (null);
	}
};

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
		// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
		const tempAccount = KeetaNet.lib.Account.fromSeed(tempBuf.buffer, i);
		// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
		const tempPubBytes = new Uint8Array(tempAccount.publicKey.get());
		// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
		const tempPubInfo = KeetaNet.lib.Account.fromPublicKeyString(targetAddress);
		// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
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

	// Sync logic
	try {
		const { records } = await fetchHistoryPage(client, {
			depth: 50, // Sync last 50 records
			account: undefined // Defaults to client account
		});

		if (!records || records.length === 0) {
			return;
		}

		await db.transaction('rw', db.messageCache, db.conversationCache, async () => {
			for (const record of records) {
				const memoRaw = record.memo ?? record.external;
				if (!memoRaw || typeof memoRaw !== 'string') {
					continue;
				}

				const parsedMemo = parseSecureMemo(memoRaw);
				if (!parsedMemo) {
					continue;
				}

				const recordId = typeof record.id === 'string' && record.id.trim().length > 0 ? record.id : null;
				if (!recordId) {
					continue;
				}

				const recordFrom = normaliseAddress(record.from);
				const recordTo = normaliseAddress(record.to);

				if (!recordFrom || !recordTo) {
					continue;
				}

				const isOwn = recordFrom === accountAddress;

				// Relevance check
				if (!isOwn && recordTo !== accountAddress) {
					continue;
				}

				const otherParty = isOwn ? recordTo : recordFrom;
				if (!otherParty) {
					continue;
				}

				const recordTimestamp =
					typeof record.timestamp === 'number' && Number.isFinite(record.timestamp)
						? record.timestamp
						: null;

				if (!recordTimestamp) {
					continue;
				}

				const existing = await db.messageCache.get(recordId);
				if (existing) {
					if (existing.status !== 'delivered') {
						await db.messageCache.update(recordId, { status: 'delivered' });
					}
					continue;
				}

				// Resolve Pending Match Logic (Simplified for background)
				// We mostly care about incoming messages or confirming sent ones.

				// Decryption
				let plaintext = '';
				let signature = '';
				let integrityStatus: 'verified' | 'failed' = 'failed';

				try {
					                    if (parsedMemo.version === 'v6') {
					                        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
					                        const otherPartyInfo = KeetaNet.lib.Account.fromPublicKeyString(otherParty);
					
					                        // Derive private key (assuming Ed25519 for now, based on service-worker logic)
					                        let recipientPrivateKeyBytes: Uint8Array;
					                        // eslint-disable-next-line @typescript-eslint/no-explicit-any
					                        const rawAccount = account as any;
					                        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
					                        if (rawAccount.privateKey?.get) {
					                            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
					                            recipientPrivateKeyBytes = new Uint8Array(rawAccount.privateKey.get());
					                        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
					                        } else if (rawAccount.key?.secretKey) {
					                            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
					                            recipientPrivateKeyBytes = rawAccount.key.secretKey;
					                        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
					                        } else if (rawAccount.secretKey) {
					                            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
					                            recipientPrivateKeyBytes = rawAccount.secretKey;
					                        } else {
					                            // fallback
					                            recipientPrivateKeyBytes = new Uint8Array(seed);
					                        }
					
					                        if (recipientPrivateKeyBytes.length > 32) {
					                            recipientPrivateKeyBytes = recipientPrivateKeyBytes.slice(0, 32);
					                        }
					
					                        const unpacked = await unpackQuickMessage({
					                            blob: parsedMemo.memo,
					                            recipientPrivateKey: recipientPrivateKeyBytes,
					                            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment
					                            senderPublicKey: new Uint8Array(otherPartyInfo.publicKey.get())
					                        });
					
					                        plaintext = unpacked.plaintext;						signature = parsedMemo.memo; // V6 uses ciphertext as auth tag/sig
						integrityStatus = 'verified';
					} else {
						// V4/V5 not fully implemented in this lightweight sync,
						// or we could duplicate more logic.
						// For now, let's assume V6 is the standard moving forward.
						// If we need V4, we'd need unpackEnvelopeV4.
						secureLogger.warn('[BackgroundSync] V4/V5 not supported in background sync yet');
						continue;
					}
				} catch (e) {
					secureLogger.error('[BackgroundSync] Decryption failed', e);
					integrityStatus = 'failed';
				}

				const msgEntry: MessageCacheDB = {
					txHash: recordId,
					network: network === 'main' ? 'main' : 'test',
					participantAddress: otherParty,
					senderAddress: recordFrom,
					ciphertext: parsedMemo.memo,
					content: plaintext,
					timestamp: recordTimestamp,
					isOwn,
					status: 'delivered', // Confirmed from history
					signature,
					integrityStatus
				};

				await db.messageCache.put(msgEntry);

				// Update Conversation
				const convKey: [MessageCacheDB['network'], string] = [msgEntry.network, otherParty];
				const existingConv = await db.conversationCache.get(convKey);
				const unreadInc = (!isOwn) ? 1 : 0;
				const unreadCount = (existingConv?.unreadCount ?? 0) + unreadInc;

				await db.conversationCache.put({
					network: msgEntry.network,
					participantAddress: otherParty,
					participantName: existingConv?.participantName,
					lastMessage: msgEntry.content.slice(0, 50),
					lastTimestamp: msgEntry.timestamp,
					lastIntegrityStatus: msgEntry.integrityStatus,
					unreadCount: unreadCount,
					updatedAt: Date.now()
				});

				// Badge Update
				if (unreadCount > 0 && typeof chrome !== 'undefined' && chrome.action) {
					void chrome.action.setBadgeText({ text: '!' });
					void chrome.action.setBadgeBackgroundColor({ color: '#FF0000' });
				}
			}
		});

	} catch (e) {
		secureLogger.error('[BackgroundSync] Error', e);
	}
};
