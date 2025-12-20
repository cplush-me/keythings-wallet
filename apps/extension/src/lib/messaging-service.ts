
import type { UserClient } from '~/lib/platform/keetanet-client';
import type { KeetaDatabase, MessageCacheDB } from './db';
import { COMPACT_DM_PREFIX, base64ToBytes, fetchHistoryPage, type HistoryRecord } from '@keetanetwork/wallet-core';
import { z } from 'zod';
import { safeParseJson } from './safe-json';
import { normalizeAccountPublicKey } from './public-key-utils';
import { secureLogger } from './secure-logger';

// Hardcoded Lobby Address for "Public Global Chat"
// In production this might be a well-known vanity address or configurable
export const LOBBY_ADDRESS = 'KEYTHINGS_GLOBAL_LOBBY_CHAT_V1_7777777';

const normaliseBase64Url = (value: string): string => {
	const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
	const padLength = (4 - (base64.length % 4)) % 4;
	return (base64 + '='.repeat(padLength));
};

const decodeBase64ToString = (value: string): string | null => {
	try {
		const binaryString = atob(value);
		const bytes = new Uint8Array(binaryString.length);
		for (let i = 0; i < binaryString.length; i++) {
			bytes[i] = binaryString.charCodeAt(i);
		}
		return (new TextDecoder().decode(bytes));
	} catch {
		return (null);
	}
};

// Helper to decode memo
const decodeMemo = (memo: string): string => {
	const raw = memo.trim();
	if (raw.startsWith('{')) {
		return (raw);
	}

	const decoded = decodeBase64ToString(raw) ?? decodeBase64ToString(normaliseBase64Url(raw));
	return (decoded ?? '');
};

const normaliseAddress = (value: unknown): string => {
	const normalised = normalizeAccountPublicKey(value);
	if (!normalised) {
		return ('');
	}
	let clean = normalised.trim().toLowerCase();
	if (clean.startsWith('0x')) {
		clean = clean.slice(2);
	}
	return (clean);
};

const compactDmPrefix = typeof COMPACT_DM_PREFIX === 'string' ? COMPACT_DM_PREFIX : 'v2d';
const MessageTypeSchema = z.enum(['dm', 'pub', 'del']);
const Base64Schema = z.string().min(1).regex(/^[A-Za-z0-9+/=]+$/, 'Invalid base64 payload');
const CompactDmSchema = z
	.string()
	.min(compactDmPrefix.length + 1)
	.regex(new RegExp(`^${compactDmPrefix}[-_A-Za-z0-9+/=]+$`), 'Invalid compact message payload');

const OnChainMessagePayloadSchema = z
	.object({
		v: z.literal(2),
		t: MessageTypeSchema,
		ref: z.string().optional(),
		ct: Base64Schema.optional(),
		content: z.string().optional(),
		ts: z.number().optional(),
		re: z.string().optional()
	})
	.strip()
	.superRefine((value: z.infer<typeof OnChainMessagePayloadSchema>, ctx: z.core.$RefinementCtx) => {
		if (value.t === 'dm' && !value.ct) {
			ctx.addIssue({ code: 'custom', message: 'Encrypted payload missing' });
		}
		if (value.t === 'pub' && !value.content) {
			ctx.addIssue({ code: 'custom', message: 'Public message content missing' });
		}
		if (value.t === 'del' && !value.ref) {
			ctx.addIssue({ code: 'custom', message: 'Deletion reference missing' });
		}
	});

type OnChainMessagePayloadParsed = z.infer<typeof OnChainMessagePayloadSchema>;

const parseCompactDmPayload = (memoRaw: string): OnChainMessagePayloadParsed | null => {
	const trimmed = memoRaw.trim();
	if (!trimmed.startsWith(compactDmPrefix)) {
		return (null);
	}
	const parsed = CompactDmSchema.safeParse(trimmed);
	if (!parsed.success) {
		return (null);
	}
	const ctRaw = trimmed.slice(compactDmPrefix.length);
	const ctNormalized = normaliseBase64Url(ctRaw);
	const ctParsed = Base64Schema.safeParse(ctNormalized);
	if (!ctParsed.success) {
		return (null);
	}
	return ({
		v: 2,
		t: 'dm',
		ct: ctParsed.data
	});
};

const parseMessagePayload = (memoRaw: string): OnChainMessagePayloadParsed | null => {
	const trimmed = memoRaw.trim();
	if (!trimmed) {
		return (null);
	}

	const compactPayload = parseCompactDmPayload(trimmed);
	if (compactPayload) {
		return (compactPayload);
	}

	const memoJson = decodeMemo(trimmed);
	if (!memoJson.trim().startsWith('{')) {
		return (null);
	}
	const parsedPayload = safeParseJson<OnChainMessagePayloadParsed>(
		memoJson,
		OnChainMessagePayloadSchema,
		'[MessagingSync] invalid message memo',
		{ suppressLog: true }
	);
	if (!parsedPayload.success) {
		return (null);
	}
	return (parsedPayload.data);
};

const LEGACY_SENT_ENCRYPTED_MESSAGE = 'Sent Encrypted Message';

export class MessagingService {
	constructor(
		private client: UserClient,
		private db: KeetaDatabase,
		private ownerAddress: string
	) { }

	/**
	 * Main sync function.
	 * Syncs BOTH the user's personal DMs and the Public Lobby.
	 */
	async syncMessages(limit = 50): Promise<void> {
		// 1. Sync User's History (DMs)
		await this.processHistory(limit, this.ownerAddress, false);
	}

	private async processHistory(limit: number, accountAddress: string, isPublicLobby: boolean) {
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
				const txRecord = record;
				const memoRaw = txRecord.memo ?? txRecord.external;

				if (!memoRaw || typeof memoRaw !== 'string') {

					continue;
				}

				// Safe field extraction with normalization
				const recordFrom = normaliseAddress(txRecord.from);
				const recordTo = normaliseAddress(txRecord.to);
				const normalizedOwner = normaliseAddress(this.ownerAddress);

				const recordTimestamp = txRecord.timestamp ?? Date.now();
				const recordId = txRecord.id ?? `unknown_${recordTimestamp}`;

				try {
					const payload = parseMessagePayload(memoRaw);
					if (!payload) {
						continue;
					}

					// Deletion Handler
					if (payload.t === 'del') {
						const ref = payload.ref;
						const existing = ref ? await this.db.messageCache.get(ref) : undefined;
						const existingSender = existing ? normaliseAddress(existing.senderAddress) : '';
						const canDelete = Boolean(
							ref &&
							recordFrom &&
							existing &&
							existingSender &&
							existingSender === recordFrom
						);
						if (ref && canDelete) {
							await this.db.messageCache.update(ref, {
								content: 'Message hidden',
								isHidden: true,
								status: existing?.status ?? 'sent'
							});
						}
						continue;
					}

					// Public Message Handler
					if (payload.t === 'pub' || isPublicLobby) {
						const participant = LOBBY_ADDRESS;

						const existing = await this.db.messageCache.get(recordId);
						if (existing) {
							continue;
						}

						const content = payload.content ?? 'Start of public chat';

						const msgEntry: MessageCacheDB = {
							txHash: recordId,
							network,
							participantAddress: participant,
							senderAddress: recordFrom,
							content: content,
							timestamp: payload.ts ?? recordTimestamp,
							isOwn: recordFrom === normalizedOwner,
							status: 'delivered',
							replyTo: payload.re
						};

						await this.db.messageCache.put(msgEntry);
						await this.updateConversation(participant, msgEntry, 'Global Public Chat');
						continue;
					}

					// DM Handler
					if (payload.t === 'dm') {
						const isOwn = recordFrom === normalizedOwner;
						const otherParty = isOwn ? recordTo : recordFrom;

						if (!otherParty) {
							continue;
						}

						const existing = await this.db.messageCache.get(recordId);
						if (existing) {
							if (!isOwn) {
								continue;
							}

							if (existing.content !== LEGACY_SENT_ENCRYPTED_MESSAGE && existing.content !== 'Encrypted message') {
								continue;
							}

							const candidateTimestamp = payload.ts ?? recordTimestamp;
							const ciphertext = payload.ct;
							let pendingMatch: MessageCacheDB | undefined;

							if (ciphertext) {
								const matches = await this.db.messageCache
									.where('ciphertext')
									.equals(ciphertext)
									.toArray();

								pendingMatch = matches
									.filter((msg) =>
										msg.network === network &&
										msg.txHash !== recordId &&
										msg.isOwn &&
										msg.senderAddress === recordFrom &&
										msg.participantAddress === otherParty
									)
									.sort(
										(a, b) =>
											Math.abs(a.timestamp - candidateTimestamp) - Math.abs(b.timestamp - candidateTimestamp)
									)[0];
							}

							if (!pendingMatch) {
								const pendingCandidates = await this.db.messageCache
									.where('[network+participantAddress]')
									.equals([network, otherParty])
									.toArray();

								pendingMatch = pendingCandidates
									.filter((msg) =>
										msg.txHash !== recordId &&
										msg.isOwn &&
										msg.senderAddress === recordFrom &&
										Math.abs(msg.timestamp - candidateTimestamp) < 5 * 60 * 1000
									)
									.sort(
										(a, b) =>
											Math.abs(a.timestamp - candidateTimestamp) - Math.abs(b.timestamp - candidateTimestamp)
									)[0];
							}

							if (pendingMatch) {
								await this.db.messageCache.update(recordId, {
									content: pendingMatch.content,
									ciphertext: ciphertext ?? pendingMatch.ciphertext,
									timestamp: candidateTimestamp,
									status: 'sent',
									replyTo: payload.re ?? pendingMatch.replyTo
								});

								await this.db.messageCache.delete(pendingMatch.txHash);
								const updated = await this.db.messageCache.get(recordId);
								if (updated) {
									await this.updateConversation(otherParty, updated);
								}
								continue;
							}

							if (existing.content === LEGACY_SENT_ENCRYPTED_MESSAGE) {
								await this.db.messageCache.update(recordId, {
									content: 'Encrypted message',
									ciphertext
								});
							}

							continue;
						}

						let decryptedContent = '';
						let status: 'sent' | 'delivered' = 'delivered';

						if (isOwn) {
							const candidateTimestamp = payload.ts ?? recordTimestamp;
							const ciphertext = payload.ct;

							let pendingMatch: MessageCacheDB | undefined;

							if (ciphertext) {
								const matches = await this.db.messageCache
									.where('ciphertext')
									.equals(ciphertext)
									.toArray();

								pendingMatch = matches
									.filter((msg) =>
										msg.network === network &&
										msg.isOwn &&
										msg.senderAddress === recordFrom &&
										msg.participantAddress === otherParty
									)
									.sort(
										(a, b) =>
											Math.abs(a.timestamp - candidateTimestamp) - Math.abs(b.timestamp - candidateTimestamp)
									)[0];
							}

							if (!pendingMatch) {
								const pendingCandidates = await this.db.messageCache
									.where('[network+participantAddress]')
									.equals([network, otherParty])
									.toArray();

								pendingMatch = pendingCandidates
									.filter((msg) =>
										msg.isOwn &&
										msg.senderAddress === recordFrom &&
										Math.abs(msg.timestamp - candidateTimestamp) < 5 * 60 * 1000
									)
									.sort(
										(a, b) =>
											Math.abs(a.timestamp - candidateTimestamp) - Math.abs(b.timestamp - candidateTimestamp)
									)[0];
							}

							if (pendingMatch) {
								const upgraded: MessageCacheDB = {
									...pendingMatch,
									txHash: recordId,
									timestamp: candidateTimestamp,
									status: 'sent',
									ciphertext: ciphertext ?? pendingMatch.ciphertext,
									replyTo: payload.re ?? pendingMatch.replyTo
								};

								await this.db.messageCache.delete(pendingMatch.txHash);
								await this.db.messageCache.put(upgraded);
								await this.updateConversation(otherParty, upgraded);
								continue;
							}

							decryptedContent = 'Encrypted message';
							status = 'sent';
						} else {
							try {
								if (!this.client.account?.hasPrivateKey || typeof this.client.account.decrypt !== 'function') {
									decryptedContent = 'Encrypted message';
								} else if (payload.ct) {
									const encryptedBytes = base64ToBytes(payload.ct);
									const encryptedCopy = encryptedBytes.slice();
									const decryptedBuffer = await this.client.account.decrypt(encryptedCopy.buffer);
									decryptedContent = new TextDecoder().decode(new Uint8Array(decryptedBuffer));
								}
								if (!decryptedContent) {
									decryptedContent = 'Decryption failed';
								}
							} catch (e) {
								decryptedContent = 'Decryption error';
								secureLogger.error('[MessagingSync] Decryption error', e);
							}
						}

						const msgEntry: MessageCacheDB = {
							txHash: recordId,
							network,
							participantAddress: otherParty,
							senderAddress: recordFrom,
							ciphertext: payload.ct,
							content: decryptedContent,
							timestamp: payload.ts ?? recordTimestamp,
							isOwn,
							status,
							replyTo: payload.re
						};

						await this.db.messageCache.put(msgEntry);
						await this.updateConversation(otherParty, msgEntry);
					}
				} catch {
					secureLogger.warn('[MessagingSync] Ignoring malformed message memo');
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
