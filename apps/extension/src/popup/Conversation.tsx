import React, { useEffect, useState, useRef } from 'react';
import { db, MessageCacheDB } from '../lib/db';
import { useKeeta } from '../lib/keeta-provider';
import { useUserClient } from '../lib/use-user-client';
import { Button } from '@keythings/extension-ui';
import { Send, ArrowLeft, Check, CheckCheck } from 'lucide-react';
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

interface ConversationProps {
	address: string;
	onBack: () => void;
}

export const Conversation: React.FC<ConversationProps> = ({ address, onBack }) => {
	const { account } = useKeeta();
	const { client } = useUserClient();
	const [messages, setMessages] = useState<MessageCacheDB[]>([]);
	const [inputText, setInputText] = useState('');
	const [sending, setSending] = useState(false);
	const bottomRef = useRef<HTMLDivElement>(null);

	const profile = useContactProfile(client, address, 'keeta');

	// Normalize address for DB queries and consistency
	const normalizedAddress = React.useMemo(() => {
		let clean = address.trim().toLowerCase();
		if (clean.startsWith('0x')) clean = clean.slice(2);
		return clean;
	}, [address]);

	const displayName = profile?.displayName || `${address.slice(0, 8)}...${address.slice(-4)}`;
	const avatarUrl = profile?.avatar
		? (profile.avatar.format === 'svg'
			? `data:image/svg+xml;utf8,${encodeURIComponent(profile.avatar.data)}`
			: `data:image/webp;base64,${profile.avatar.data}`)
		: null;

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
			// Scroll to bottom
			setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
		};
		load();

		const interval = setInterval(load, 5000);
		return () => clearInterval(interval);
	}, [address, normalizedAddress]);

	const handleSend = async () => {
		if (!inputText.trim() || !normalizedAddress || !client || !account) return;

		setSending(true);
		const messageText = inputText.trim();
		const timestamp = Date.now();

		const optimisticMsg: MessageCacheDB = {
			txHash: 'pending_' + timestamp,
			network: String(client.network) === 'mainnet' ? 'main' : 'test',
			participantAddress: normalizedAddress,
			senderAddress: account.publicKeyString?.toString() || '',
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

			await client.publishBuilder(builder);

			optimisticMsg.status = 'sent';
			await db.messageCache.put(optimisticMsg);
			setMessages(prev => prev.map(m =>
				m.txHash === optimisticMsg.txHash ? { ...m, status: 'sent' } : m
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
			<div className="messenger-conversation-header">
				<Button
					variant="ghost"
					size="icon"
					className="messenger-conversation-back"
					onClick={onBack}
					aria-label="Back"
				>
					<ArrowLeft size={20} />
				</Button>

				<div className="messenger-conversation-title">
					<div className="keeta-avatar messenger-avatar messenger-avatar--sm" aria-hidden="true">
						{avatarUrl ? (
							<img src={avatarUrl} alt="" />
						) : (
							<div className="avatar-placeholder">{displayName.slice(0, 1).toUpperCase()}</div>
						)}
					</div>
					<div className="messenger-conversation-title-text">
						<div className="messenger-conversation-name">{displayName}</div>
						{profile?.displayName && (
							<div className="messenger-conversation-subtitle">
								{address.slice(0, 6)}...{address.slice(-4)}
							</div>
						)}
					</div>
				</div>

				<div className="messenger-conversation-header-spacer" aria-hidden="true" />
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
