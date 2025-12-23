import type { UserClient } from '~/lib/platform/keetanet-client';
import type { KeetaDatabase, MessageCacheDB } from './db';
import { fetchHistoryPage, type HistoryRecord } from '@keetanetwork/wallet-core';
import { normalizeAccountPublicKey } from './public-key-utils';
import { secureLogger } from './secure-logger';
import { decryptP2PMemo } from './p2p-memo';

const REPLAY_WINDOW_MS = 300_000; // 5 minutes – must match wallet-core enforcement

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

				const recordId = typeof record.id === 'string' && record.id.trim().length > 0 ? record.id : null;
				if (!recordId) {
					secureLogger.warn('[MessagingSync] Skipping memo without tx id');
					continue;
				}

				const recordFrom = normaliseAddress(record.from);
				const recordTo = normaliseAddress(record.to);
				const normalizedOwner = normaliseAddress(this.ownerAddress);

				if (!recordFrom || !recordTo || !normalizedOwner) {
					continue;
				}

				const isOwn = recordFrom === normalizedOwner;
				if (!isOwn && recordTo !== normalizedOwner) {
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
						.equals(memoRaw)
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
						if (!msg.isOwn || normaliseAddress(msg.senderAddress) !== recordFrom) {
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

				const storeFailure = async () => {
					const msgEntry: MessageCacheDB = {
						txHash: recordId,
						network,
						participantAddress: otherParty,
						senderAddress: recordFrom,
						ciphertext: memoRaw,
						content: pendingMatch?.content ?? memoRaw,
						timestamp: recordTimestamp ?? Date.now(),
						isOwn,
						status: successStatus,
						replyTo: pendingMatch?.replyTo,
						reaction: pendingMatch?.reaction,
						pinnedAt: pendingMatch?.pinnedAt ?? null,
						isHidden: pendingMatch?.isHidden,
						signature: pendingMatch?.signature,
						integrityStatus: 'verified'
					};

					if (pendingMatch) {
						await this.db.messageCache.delete(pendingMatch.txHash);
					}

					await this.db.messageCache.put(msgEntry);
					await this.updateConversation(otherParty, msgEntry);
				};

				let effectiveTimestamp = recordTimestamp ?? null;
				if (!effectiveTimestamp) {
					secureLogger.warn('[MessagingSync] Record missing timestamp; using now()', { recordId });
					effectiveTimestamp = Date.now();
				}

				if (isOwn) {
					const msgEntry: MessageCacheDB = {
						txHash: recordId,
						network,
						participantAddress: otherParty,
						senderAddress: recordFrom,
						ciphertext: memoRaw,
						content: pendingMatch?.content ?? '',
						timestamp: effectiveTimestamp,
						isOwn,
						status: successStatus,
						replyTo: pendingMatch?.replyTo,
						reaction: pendingMatch?.reaction,
						pinnedAt: pendingMatch?.pinnedAt ?? null,
						isHidden: pendingMatch?.isHidden,
						signature: pendingMatch?.signature,
						integrityStatus: 'verified'
					};

					if (pendingMatch) {
						await this.db.messageCache.delete(pendingMatch.txHash);
					}

					await this.db.messageCache.put(msgEntry);
					await this.updateConversation(otherParty, msgEntry);
					continue;
				}

				const decrypted = await decryptP2PMemo({
					memo: memoRaw.trim(),
					expectedSender: recordFrom
				});

				if (!decrypted) {
					const dbg = globalThis as typeof globalThis & { __keetaDecryptDebug?: unknown[]; __keetaDecryptConsole?: unknown[] };
					if (!Array.isArray(dbg.__keetaDecryptDebug)) {
						dbg.__keetaDecryptDebug = [];
					}
					if (!Array.isArray(dbg.__keetaDecryptConsole)) {
						dbg.__keetaDecryptConsole = [];
					}
					const debugEntry = {
						id: recordId,
						from: recordFrom,
						to: recordTo,
						isOwn,
						memoRaw
					};
					dbg.__keetaDecryptDebug.push(debugEntry);
					dbg.__keetaDecryptConsole.push(debugEntry);
					// eslint-disable-next-line no-console
					console.log('[DecryptDebug]', debugEntry);

					await storeFailure();
					continue;
				}

				const msgEntry: MessageCacheDB = {
					txHash: recordId,
					network,
					participantAddress: otherParty,
					senderAddress: decrypted.senderAddress || recordFrom,
					ciphertext: memoRaw,
					content: decrypted.plaintext,
					timestamp: effectiveTimestamp ?? Date.now(),
					isOwn,
					status: successStatus,
					replyTo: pendingMatch?.replyTo,
					reaction: pendingMatch?.reaction,
					pinnedAt: pendingMatch?.pinnedAt ?? null,
					isHidden: pendingMatch?.isHidden,
					signature: pendingMatch?.signature,
					integrityStatus: 'verified'
				};

				if (pendingMatch) {
					await this.db.messageCache.delete(pendingMatch.txHash);
				}

				await this.db.messageCache.put(msgEntry);
				await this.updateConversation(otherParty, msgEntry);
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
