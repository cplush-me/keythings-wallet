import type { UserClient } from '~/lib/platform/keetanet-client';
import type { KeetaDatabase, MessageCacheDB } from './db';
import { fetchHistoryPage, type HistoryRecord } from '@keetanetwork/wallet-core';
import { normalizeAccountPublicKey } from './public-key-utils';
import { secureLogger } from './secure-logger';
import { isEncryptedMemo, unpackEncryptedMemo, ed25519SeedToX25519Private } from './messaging-crypto';

const REPLAY_WINDOW_MS = 300_000; // 5 minutes – must match wallet-core enforcement
const MEMO_MAX_LENGTH = 8192; // Defensive bound for memo payload size (allows larger memo envelopes)

const normaliseAddress = (value: unknown): string => {
	const normalised = normalizeAccountPublicKey(value);
	if (!normalised) {
		return ('');
	}
	return (normalised.trim());
};

const normalizeMemoTimestamp = (value: number | null | undefined): number | null => {
	if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
		return (null);
	}
	// History timestamps can arrive in seconds; normalize to ms when needed.
	if (value < 1_000_000_000_000) {
		return (value * 1000);
	}
	return (value);
};

export class MessagingService {
	private recipientX25519Priv: Uint8Array | null = null;

	constructor(
		private client: UserClient,
		private db: KeetaDatabase,
		private ownerAddress: string,
		ownerSeed?: Uint8Array
	) {
		if (ownerSeed && ownerSeed.length === 32) {
			this.recipientX25519Priv = ed25519SeedToX25519Private(ownerSeed);
		}
	}

	/**
	 * Attempt to decrypt an encrypted memo, or return the original content
	 * Returns both the decrypted content and whether it was encrypted
	 */
	private decryptMemo(memoContent: string): { content: string; isEncrypted: boolean } {
		if (!isEncryptedMemo(memoContent)) {
			return ({ content: memoContent, isEncrypted: false });
		}

		if (!this.recipientX25519Priv) {
			return ({ content: '[Encrypted message - unable to decrypt]', isEncrypted: true });
		}

		const decrypted = unpackEncryptedMemo(this.recipientX25519Priv, memoContent);
		if (decrypted === null) {
			return ({ content: '[Decryption failed]', isEncrypted: true });
		}

		return ({ content: decrypted, isEncrypted: true });
	}

	async syncMessages(limit = 50): Promise<void> {
		await this.processHistory(limit, this.ownerAddress);
	}

	private async processHistory(limit: number, accountAddress: string) {
		let history: HistoryRecord[] = [];
		const network: 'test' | 'main' = String(this.client.network) === 'mainnet' ? 'main' : 'test';
		try {
			const { records } = await fetchHistoryPage(this.client, {
				depth: limit,
				// For the owner, let wallet-core default to the client's account; for overrides, pass the target.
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

				const memoContent = memoRaw.trim();
				if (!memoContent || memoContent.length > MEMO_MAX_LENGTH) {
					secureLogger.warn('[MessagingSync] Skipping memo with invalid length', {
						id: record.id,
						length: memoContent.length
					});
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

				const recordTimestamp = normalizeMemoTimestamp(record.timestamp);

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

					const participantMatches = await this.db.messageCache
						.where('[network+participantAddress]')
						.equals([network, otherParty])
						.toArray();

					const candidates = participantMatches.filter((msg) => {
						if (!msg.isOwn || normaliseAddress(msg.senderAddress) !== recordFrom) {
							return (false);
						}

						if (!recordTimestamp) {
							return (true);
						}

						return (Math.abs(msg.timestamp - recordTimestamp) <= REPLAY_WINDOW_MS);
					});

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

				const pendingMatch = await resolvePendingMatch();

				let effectiveTimestamp = recordTimestamp;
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
						content: pendingMatch?.content ?? memoContent,
						timestamp: effectiveTimestamp,
						isOwn,
						status: successStatus,
						replyTo: pendingMatch?.replyTo,
						reaction: pendingMatch?.reaction,
						pinnedAt: pendingMatch?.pinnedAt ?? null,
						isHidden: pendingMatch?.isHidden,
						isEncrypted: pendingMatch?.isEncrypted ?? isEncryptedMemo(memoContent)
					};

					if (pendingMatch) {
						await this.db.messageCache.delete(pendingMatch.txHash);
					}

					await this.db.messageCache.put(msgEntry);
					await this.updateConversation(otherParty, msgEntry);
					continue;
				}

				const decryptResult = this.decryptMemo(memoContent);
				const msgEntry: MessageCacheDB = {
					txHash: recordId,
					network,
					participantAddress: otherParty,
					senderAddress: recordFrom,
					content: decryptResult.content,
					timestamp: effectiveTimestamp ?? Date.now(),
					isOwn,
					status: successStatus,
					replyTo: pendingMatch?.replyTo,
					reaction: pendingMatch?.reaction,
					pinnedAt: pendingMatch?.pinnedAt ?? null,
					isHidden: pendingMatch?.isHidden,
					isEncrypted: decryptResult.isEncrypted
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
		const nextLastTimestamp = existing
			? Math.max(existing.lastTimestamp, lastMsg.timestamp)
			: lastMsg.timestamp;
		const nextLastMessage = existing && lastMsg.timestamp < existing.lastTimestamp
			? existing.lastMessage
			: lastMsg.content.slice(0, 50);

		await this.db.conversationCache.put({
			network: lastMsg.network,
			participantAddress: participant,
			participantName: nameOverride ?? existing?.participantName,
			lastMessage: nextLastMessage,
			lastTimestamp: nextLastTimestamp,
			unreadCount: unreadCount,
			updatedAt: nextLastTimestamp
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
