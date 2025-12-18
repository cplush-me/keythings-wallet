import React, { useEffect, useState, useRef } from 'react';
import { db, MessageCacheDB } from '../lib/db';
import { useKeeta } from '../lib/keeta-provider';
import { useUserClient } from '../lib/use-user-client';
import { Button } from '@keythings/extension-ui';
import { Send, Check, CheckCheck } from 'lucide-react';
import {
	OnChainMessagePayload,
	bytesToBase64,
	buildSendMessageBundle,
	applyBuilderPlanAsync
} from '@keetanetwork/wallet-core';
import { assertSignerAccount } from '../lib/keeta-account-types';
import { useContactProfile } from '../lib/profile-cache';
import { secureLogger } from '../lib/secure-logger';
import { KeetaNet } from '../lib/platform/keetanet-client';
import { KeetaAddressSchema } from '../lib/input-validation';


const normaliseAddress = (value: string): string => {
	let clean = value.trim().toLowerCase();
	if (clean.startsWith('0x')) clean = clean.slice(2);
	return (clean);
};


const extractPublishIdentifier = (result: unknown): string => {
	if (!result || typeof result !== 'object') {
		return ('pending');
	}

	if ('voteStaple' in result) {
		const voteStaple = (result as { voteStaple?: unknown }).voteStaple;
		if (voteStaple && typeof voteStaple === 'object' && 'blocksHash' in voteStaple) {
			const hash = (voteStaple as { blocksHash?: unknown }).blocksHash;
			if (hash && typeof (hash as { toString?: unknown }).toString === 'function') {
				try {
					return ((hash as { toString: () => string }).toString());
				} catch {
					return ('pending');
				}
			}
		}
	}

	if ('blocks' in result) {
		const blocks = (result as { blocks?: unknown }).blocks;
		if (Array.isArray(blocks)) {
			const first = blocks[0];
			if (first && typeof first === 'object' && 'hash' in first) {
				const hash = (first as { hash?: unknown }).hash;
				if (hash && typeof (hash as { toString?: unknown }).toString === 'function') {
					try {
						return ((hash as { toString: () => string }).toString());
					} catch {
						return ('pending');
					}
				}
			}
		}
	}

	return ('pending');
};

interface ConversationProps {
	address: string;
}

export const Conversation: React.FC<ConversationProps> = ({ address }) => {
	const { account } = useKeeta();
	const { client } = useUserClient();
	const [messages, setMessages] = useState<MessageCacheDB[]>([]);
	const [inputText, setInputText] = useState('');
	const [sending, setSending] = useState(false);
	const bottomRef = useRef<HTMLDivElement>(null);

	const receiverProfile = useContactProfile(client, address, 'keeta');
	const receiverName = (receiverProfile?.displayName && receiverProfile.displayName.trim().length > 0)
		? receiverProfile.displayName
		: `${address.slice(0, 8)}...${address.slice(-4)}`;
	const receiverAddressShort = address.length > 14
		? `${address.slice(0, 6)}...${address.slice(-4)}`
		: address;
	const receiverAvatarUrl = receiverProfile?.avatar
		? (receiverProfile.avatar.format === 'svg'
			? `data:image/svg+xml;utf8,${encodeURIComponent(receiverProfile.avatar.data)}`
			: `data:image/webp;base64,${receiverProfile.avatar.data}`)
		: null;

	const updateExtensionUnreadBadge = async () => {
		try {
			const anyUnread = (await db.conversationCache.toArray()).some((conv) => conv.unreadCount > 0);
			if (typeof chrome !== 'undefined' && chrome.action) {
				await chrome.action.setBadgeText({ text: anyUnread ? '!' : '' });
				if (anyUnread) {
					await chrome.action.setBadgeBackgroundColor({ color: '#FF0000' });
				}
			}
		} catch {
			// Ignore badge update failures
		}
	};

	const markConversationRead = async () => {
		if (!client) return;
		const network = String(client.network) === 'mainnet' ? 'main' : 'test';
		const existing = await db.conversationCache.get([network, address]);
		if (!existing && normalizedAddress !== address) {
			const fallback = await db.conversationCache.get([network, normalizedAddress]);
			if (fallback?.unreadCount && fallback.unreadCount > 0) {
				await db.conversationCache.update([network, normalizedAddress], { unreadCount: 0 });
				await updateExtensionUnreadBadge();
			}
			return;
		}

		if (existing?.unreadCount && existing.unreadCount > 0) {
			await db.conversationCache.update([network, address], { unreadCount: 0 });
			await updateExtensionUnreadBadge();
		}
	};

	// Normalize address for DB queries and consistency
	const normalizedAddress = React.useMemo(() => {
		let clean = address.trim().toLowerCase();
		if (clean.startsWith('0x')) clean = clean.slice(2);
		return clean;
	}, [address]);

	useEffect(() => {
		// The address from conversationCache is already normalized, so we use it directly
		// But also try the normalized version as a fallback in case of any inconsistencies
		if (!address) return;

		const load = async () => {
			secureLogger.debug('[Conversation] Loading messages for:', address);
			secureLogger.debug('[Conversation] Normalized address:', normalizedAddress);

			// First try with the original address (already from DB)
			let msgs = await db.messageCache
				.where('participantAddress')
				.equals(address)
				.sortBy('timestamp');

			secureLogger.debug('[Conversation] Messages found with original address:', msgs.length);

			// If no messages found, try with the normalized address as fallback
			if (msgs.length === 0 && normalizedAddress !== address) {
				msgs = await db.messageCache
					.where('participantAddress')
					.equals(normalizedAddress)
					.sortBy('timestamp');
				secureLogger.debug('[Conversation] Messages found with normalized address:', msgs.length);
			}

			setMessages(msgs);
			await markConversationRead();
			// Scroll to bottom
			setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
		};
		load();

		const interval = setInterval(load, 5000);
		return () => clearInterval(interval);
	}, [address, client, normalizedAddress]);

	useEffect(() => {
		if (!address) return;
		void markConversationRead();
	}, [address, client, normalizedAddress]);

	const handleSend = async () => {
		if (!inputText.trim() || !normalizedAddress || !client || !account) return;

		setSending(true);
		const messageText = inputText.trim();
		const timestamp = Date.now();
		const senderAddress = normaliseAddress(account.publicKeyString?.toString() || '');

		const optimisticMsg: MessageCacheDB = {
			txHash: 'pending_' + timestamp,
			network: String(client.network) === 'mainnet' ? 'main' : 'test',
			participantAddress: normalizedAddress,
			senderAddress,
			content: messageText,
			timestamp,
			isOwn: true,
			status: 'sending'
		};

		try {
			await db.messageCache.put(optimisticMsg);
			setMessages(prev => [...prev, optimisticMsg]);
			setInputText('');
			setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);

			const recipientValidation = KeetaAddressSchema.safeParse(normalizedAddress);
			if (!recipientValidation.success) {
				throw new Error(recipientValidation.error.issues[0]?.message ?? 'Recipient address is invalid.');
			}
			const recipientAddress = recipientValidation.data;
			const recipientAccount = KeetaNet.lib.Account.fromPublicKeyString(recipientAddress);
			const plaintextBytes = new TextEncoder().encode(messageText);
			const encryptedBuffer = await recipientAccount.encrypt(plaintextBytes.buffer);
			const encryptedBase64 = bytesToBase64(new Uint8Array(encryptedBuffer));

			await db.messageCache.update(optimisticMsg.txHash, { ciphertext: encryptedBase64 });

			const payload: OnChainMessagePayload = {
				v: 2,
				t: 'dm',
				ct: encryptedBase64
			};

			const baseTokenAddress = client.baseToken?.publicKeyString?.get() ?? '';

			const bundle = buildSendMessageBundle({
				recipientAddress: recipientAddress,
				encryptedPayload: payload,
				baseTokenAddress
			});

			const signerAccount = assertSignerAccount(client.account);
			const builder = client.initBuilder();
			await applyBuilderPlanAsync(builder, bundle.plan, {
				account: client.account,
				signer: signerAccount
			});

			const publishResult = await client.publishBuilder(builder);
			const txHash = extractPublishIdentifier(publishResult);

			const sentMsg: MessageCacheDB = {
				...optimisticMsg,
				txHash,
				ciphertext: encryptedBase64,
				status: 'sent'
			};

			await db.transaction('rw', db.messageCache, async () => {
				await db.messageCache.delete(optimisticMsg.txHash);
				await db.messageCache.put(sentMsg);
			});

			setMessages(prev => prev.map(m =>
				m.txHash === optimisticMsg.txHash ? sentMsg : m
			));

		} catch (e) {
			await db.messageCache.delete(optimisticMsg.txHash);
			setMessages(prev => prev.filter(m => m.txHash !== optimisticMsg.txHash));
			setInputText(messageText);
			const errorMessage = e instanceof Error ? e.message : 'Failed to send';
			alert(errorMessage);
		} finally {
			setSending(false);
		}
	};

	// Helper to determine bubble rounding classes based on neighbors
	const getBubbleRounding = (index: number): string => {
		const msg = messages[index];
		const prev = messages[index - 1];
		const next = messages[index + 1];

		const isSameAsPrev = prev && prev.isOwn === msg.isOwn;
		const isSameAsNext = next && next.isOwn === msg.isOwn;

		if (!isSameAsPrev && !isSameAsNext) return 'round-all';
		if (!isSameAsPrev && isSameAsNext) return 'round-bottom';
		if (isSameAsPrev && isSameAsNext) return 'round-middle';
		if (isSameAsPrev && !isSameAsNext) return 'round-top';
		return 'round-all';
	};

	return (
		<div className="messenger-thread">
			<div className="messenger-receiver-bar">
				<div className="messenger-receiver-card">
					<div className="messenger-receiver-avatar" aria-hidden="true">
						{receiverAvatarUrl ? (
							<img src={receiverAvatarUrl} alt="" />
						) : (
							<div className="messenger-receiver-avatar-placeholder">
								{receiverName.slice(0, 1).toUpperCase()}
							</div>
						)}
					</div>
					<div className="messenger-receiver-meta">
						<div className="messenger-receiver-name">{receiverName}</div>
						<div className="messenger-receiver-address" title={address}>{receiverAddressShort}</div>
					</div>
				</div>
			</div>

			<div className="messenger-bubbles-container scrollbar-hide">
				{messages.map((msg, idx) => (
					<div
						key={msg.txHash || msg.timestamp}
						className={`messenger-bubble-row ${msg.isOwn ? 'is-own' : 'is-them'}`}
					>
						<div
							className={`messenger-bubble ${msg.isOwn ? 'messenger-bubble-me' : 'messenger-bubble-them'} ${getBubbleRounding(idx)}`}
							title={new Date(msg.timestamp).toLocaleString()}
						>
							<div>{msg.content}</div>
							{msg.isOwn && idx === messages.length - 1 && (
								<div className="messenger-bubble-status">
									{msg.status === 'sent' && <Check size={10} />}
									{msg.status === 'delivered' && <CheckCheck size={10} />}
								</div>
							)}
						</div>
					</div>
				))}
				<div ref={bottomRef} />
			</div>

			<div className="messenger-input-bar">
				<form
					className="messenger-composer"
					onSubmit={(e) => {
						e.preventDefault();
						handleSend();
					}}
				>
					<div className="messenger-input-field-container">
						<input
							value={inputText}
							onChange={(e) => setInputText(e.target.value)}
							placeholder="Aa"
							disabled={sending}
							className="messenger-input-field"
							autoFocus
						/>
					</div>
					<Button
						type="submit"
						variant="ghost"
						size="icon"
						disabled={sending || !inputText.trim()}
						className="messenger-send-btn"
						aria-label="Send message"
					>
						<Send size={20} />
					</Button>
				</form>
			</div>
		</div>
	);
};
