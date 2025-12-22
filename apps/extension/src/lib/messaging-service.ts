
import type { UserClient } from '~/lib/platform/keetanet-client';
import type { KeetaDatabase, MessageCacheDB } from './db';
import {
	base64ToBytes,
	bytesToBase64,
	fetchHistoryPage,
	type HistoryRecord
} from '@keetanetwork/wallet-core';
import { z } from 'zod';
import { normalizeAccountPublicKey } from './public-key-utils';
import { secureLogger } from './secure-logger';
import { sendRuntimeMessage } from './runtime-messaging';

const normaliseBase64Url = (value: string): string => {
	const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
	const padLength = (4 - (base64.length % 4)) % 4;
	return (base64 + '='.repeat(padLength));
};

const V4_PREFIX_BYTES = new TextEncoder().encode('v4d');
const V5_PREFIX_BYTES = new Uint8Array([0x76, 0x35, 0x6d]); // 'v5m'
const V6_PREFIX_BYTES = new Uint8Array([0x76, 0x36, 0x6d]); // 'v6m'
const MEMO_MAX_LENGTH = 1024; // Increased for V5
const REPLAY_WINDOW_MS = 300_000; // 5 minutes – must match wallet-core enforcement
const MEMO_SCHEMA = z
	.string()
	.min(1)
	.max(MEMO_MAX_LENGTH)
	.regex(/^[A-Za-z0-9+/_=-]+$/, 'Invalid memo payload');

type ParsedSecureMemo = {
	memo: string;
	bytes: Uint8Array;
	version: 'v4' | 'v5' | 'v6';
};

const UnpackResponseSchema = z.object({
	ok: z.boolean(),
	payload: z.object({
		plaintext: z.string(),
		signature: z.instanceof(Uint8Array).or(z.string()).transform(v => typeof v === 'string' ? v : bytesToBase64(v)),
		timestamp: z.number()
	}).optional(),
	error: z.string().optional()
});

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

		// Check V6 first (Newest)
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

export class MessagingService {
	constructor(
		private client: UserClient,
		private db: KeetaDatabase,
		private ownerAddress: string
	) { }

	/**
	 * Main sync function.
	 * Syncs the user's personal DMs.
	 */
	async syncMessages(limit = 50): Promise<void> {
		await this.processHistory(limit, this.ownerAddress);
	}

	private async processHistory(limit: number, accountAddress: string) {
		let history: HistoryRecord[] = [];
		const network: 'test' | 'main' = String(this.client.network) === 'mainnet' ? 'main' : 'test';
		try {
			const { records } = await fetchHistoryPage(this.client, {
				depth: limit,
				account: accountAddress !== this.ownerAddress ? accountAddress : undefined
			});
			history = records;

		} catch (e) {
			secureLogger.error('[MessagingSync] fetchHistoryPage failed', e);
			return;
		}

		if (!history || history.length === 0) {
			return;
		}

		await this.db.transaction('rw', this.db.messageCache, this.db.conversationCache, async () => {
			for (const record of history) {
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
					secureLogger.warn('[MessagingSync] Skipping secure memo without tx id');
					continue;
				}

				const recordFrom = normaliseAddress(record.from);
				const recordTo = normaliseAddress(record.to);
				const normalizedOwner = normaliseAddress(this.ownerAddress);

				if (!recordFrom || !recordTo || !normalizedOwner) {
					continue;
				}

				const isOwn = recordFrom === normalizedOwner;
				secureLogger.debug('[MessagingSync] Record found', {
					id: recordId,
					isOwn,
					from: recordFrom,
					to: recordTo,
					owner: normalizedOwner,
					memoLength: parsedMemo.memo.length
				});

				if (!isOwn && recordTo !== normalizedOwner) {
					secureLogger.debug('[MessagingSync] Skipping: not for this owner');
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

				const existing = await this.db.messageCache.get(recordId);
				if (existing) {
					if (existing.status !== 'delivered') {
						await this.db.messageCache.update(recordId, { status: 'delivered' });
					}
					continue;
				}

				const failureStatus: 'sent' | 'delivered' = isOwn ? 'sent' : 'delivered';
				const successStatus: 'sent' | 'delivered' = 'delivered';

				const resolvePendingMatch = async (): Promise<MessageCacheDB | undefined> => {
					if (!isOwn) {
						return (undefined);
					}

					const selectBestCandidate = (candidates: MessageCacheDB[]): MessageCacheDB | undefined => {
						if (!candidates.length) {
							return (undefined);
						}
						if (recordTimestamp) {
							return (candidates
								.slice()
								.sort((a, b) =>
									Math.abs(a.timestamp - recordTimestamp) - Math.abs(b.timestamp - recordTimestamp)
								)[0]);
						}
						return (candidates
							.slice()
							.sort((a, b) => b.timestamp - a.timestamp)[0]);
					};

					const ciphertextMatches = await this.db.messageCache
						.where('ciphertext')
						.equals(parsedMemo.memo)
						.toArray();

					const filteredCipherMatches = ciphertextMatches.filter((msg) =>
						msg.network === network &&
						msg.isOwn &&
						normaliseAddress(msg.senderAddress) === recordFrom &&
						msg.participantAddress === otherParty
					);

					const ciphertextCandidate = selectBestCandidate(filteredCipherMatches);
					if (ciphertextCandidate) {
						return (ciphertextCandidate);
					}

					const participantMatches = await this.db.messageCache
						.where('[network+participantAddress]')
						.equals([network, otherParty])
						.toArray();

					const filteredParticipantMatches = participantMatches.filter((msg) => {
						if (
							!msg.isOwn ||
							normaliseAddress(msg.senderAddress) !== recordFrom
						) {
							return (false);
						}

						if (!recordTimestamp) {
							return (true);
						}

						return (Math.abs(msg.timestamp - recordTimestamp) <= REPLAY_WINDOW_MS);
					});

					return (selectBestCandidate(filteredParticipantMatches));
				};

				const pendingMatch = await resolvePendingMatch();

				const storeIntegrityFailure = async (signature?: string) => {
					const msgEntry: MessageCacheDB = {
						txHash: recordId,
						network,
						participantAddress: otherParty,
						senderAddress: recordFrom,
						ciphertext: parsedMemo.memo,
						content: '',
						timestamp: recordTimestamp ?? Date.now(),
						isOwn,
						status: failureStatus,
						replyTo: pendingMatch?.replyTo,
						reaction: pendingMatch?.reaction,
						pinnedAt: pendingMatch?.pinnedAt ?? null,
						isHidden: pendingMatch?.isHidden,
						signature,
						integrityStatus: 'failed'
					};

					if (pendingMatch) {
						await this.db.messageCache.delete(pendingMatch.txHash);
					}

					await this.db.messageCache.put(msgEntry);
					await this.updateConversation(otherParty, msgEntry);
				};

				if (!recordTimestamp) {
					secureLogger.warn('[MessagingSync] Record missing timestamp', { recordId });
					await storeIntegrityFailure();
					continue;
				}

				try {
					const response = await sendRuntimeMessage({
						type: 'UNPACK_V4_MEMO', // Keeps legacy name for compatibility, handles V4/V5
						payload: {
							memo: parsedMemo.memo,
							senderAddress: recordFrom,
							recipientAddress: recordTo,
							chainId: String(this.client.network),
							txBlockTime: recordTimestamp
						}
					}, { timeoutMs: 5000 });

					const parsedResponse = UnpackResponseSchema.safeParse(response);
					if (!parsedResponse.success || !parsedResponse.data.ok) {
						const errorMessage = parsedResponse.success
							? parsedResponse.data.error ?? 'Unpack failed'
							: 'Invalid runtime response';
						throw (new Error(errorMessage));
					}

					const { plaintext, signature } = parsedResponse.data.payload ?? {};
					if (plaintext === undefined || !signature) {
						secureLogger.error('[MessagingSync] Malformed unpack response', { recordId, hasPlaintext: plaintext !== undefined, hasSig: !!signature });
						throw (new Error('Malformed unpack response'));
					}
					const existingSignature = await this.db.messageCache
						.where('signature')
						.equals(signature)
						.first();

					if (existingSignature && existingSignature.txHash !== recordId && existingSignature.network === network) {
						await storeIntegrityFailure(signature);
						continue;
					}

					const msgEntry: MessageCacheDB = {
						txHash: recordId,
						network,
						participantAddress: otherParty,
						senderAddress: recordFrom,
						ciphertext: parsedMemo.memo,
						content: plaintext,
						timestamp: recordTimestamp,
						isOwn,
						status: successStatus,
						replyTo: pendingMatch?.replyTo,
						reaction: pendingMatch?.reaction,
						pinnedAt: pendingMatch?.pinnedAt ?? null,
						isHidden: pendingMatch?.isHidden,
						signature,
						integrityStatus: 'verified'
					};

					if (pendingMatch) {
						await this.db.messageCache.delete(pendingMatch.txHash);
					}

					await this.db.messageCache.put(msgEntry);
					await this.updateConversation(otherParty, msgEntry);
				} catch (error) {
					secureLogger.error('[MessagingSync] Verification failed', error);
					await storeIntegrityFailure();
				}
			}
		});
	}

	private async updateConversation(participant: string, lastMsg: MessageCacheDB, nameOverride?: string) {
		const network = String(this.client.network) === 'mainnet' ? 'main' : 'test';
		const existing = await this.db.conversationCache.get([network, participant]);
		const unreadInc = (!lastMsg.isOwn) ? 1 : 0;

		const unreadCount = (existing?.unreadCount ?? 0) + unreadInc;

		await this.db.conversationCache.put({
			network: lastMsg.network,
			participantAddress: participant,
			participantName: nameOverride ?? existing?.participantName,
			lastMessage: lastMsg.content.slice(0, 50),
			lastTimestamp: lastMsg.timestamp,
			lastIntegrityStatus: lastMsg.integrityStatus,
			unreadCount: unreadCount,
			updatedAt: Date.now()
		});

		if (unreadCount > 0 && typeof chrome !== 'undefined' && chrome.action) {
			void chrome.action.setBadgeText({ text: '!' });
			void chrome.action.setBadgeBackgroundColor({ color: '#FF0000' });
		}
	}

	async getConversations() {
		return (await this.db.conversationCache.orderBy('updatedAt').reverse().toArray());
	}

	async getMessages(participant: string) {
		return (await this.db.messageCache
			.where('[network+participantAddress]')
			.equals([String(this.client.network) === 'mainnet' ? 'main' : 'test', participant])
			.sortBy('timestamp'));
	}
}
