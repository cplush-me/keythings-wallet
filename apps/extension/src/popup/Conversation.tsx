import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db, MessageCacheDB } from '../lib/db';
import { safeParseMessageCacheEntries } from '../lib/messaging-cache';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { useKeeta } from '../lib/keeta-provider';
import { useUserClient } from '../lib/use-user-client';
import {
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger
} from '@keythings/extension-ui';
import { Send, Check, CheckCheck, X } from 'lucide-react';
import {
	buildSendMessageBundle,
	applyBuilderPlanAsync
} from '@keetanetwork/wallet-core';
import { assertSignerAccount } from '../lib/keeta-account-types';
import { useContactProfile } from '../lib/profile-cache';
import { secureLogger } from '../lib/secure-logger';
import { KeetaAddressSchema } from '../lib/input-validation';
import { useI18n } from '../lib/i18n';
import { sendRuntimeMessage } from '../lib/runtime-messaging';
import { z } from 'zod';


const normaliseAddress = (value: string): string => {
	let clean = value.trim().toLowerCase();
	if (clean.startsWith('0x')) clean = clean.slice(2);
	return (clean);
};

const EMOJI_OPTIONS = [
	{ value: '\u{1F44D}', labelKey: 'messaging.emoji.thumbsUp' },
	{ value: '\u2764\uFE0F', labelKey: 'messaging.emoji.heart' },
	{ value: '\u{1F602}', labelKey: 'messaging.emoji.laugh' },
	{ value: '\u{1F389}', labelKey: 'messaging.emoji.party' }
] as const;

const PackV4ResponseSchema = z.object({
	ok: z.boolean(),
	memo: z.string().optional(),
	error: z.string().optional()
});

const isPendingTxHash = (txHash: string): boolean => txHash.startsWith('pending_');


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
	const { t } = useI18n();
	const [messages, setMessages] = useState<MessageCacheDB[]>([]);
	const [inputText, setInputText] = useState('');
	const [sending, setSending] = useState(false);
	const [contextMenuId, setContextMenuId] = useState<string | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<MessageCacheDB | null>(null);
	const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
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
		const normalised = normalizeAccountPublicKey(address);
		return normalised ?? address.trim();
	}, [address]);

	const messageById = useMemo(() => {
		const map = new Map<string, MessageCacheDB>();
		for (const msg of messages) {
			map.set(msg.txHash, msg);
		}
		return map;
	}, [messages]);

	const replyTarget = replyTargetId ? messageById.get(replyTargetId) ?? null : null;

	const pinnedMessage = useMemo(() => {
		let pinned: MessageCacheDB | null = null;
		for (const msg of messages) {
			if (typeof msg.pinnedAt !== 'number') {
				continue;
			}
			if (!pinned || (msg.pinnedAt ?? 0) > (pinned.pinnedAt ?? 0)) {
				pinned = msg;
			}
		}
		return pinned;
	}, [messages]);

	const resolveReplySnippet = useCallback((replyTo?: string): string | null => {
		if (!replyTo) {
			return null;
		}
		const target = messageById.get(replyTo);
		if (!target) {
			return t('messaging.replying.unavailable');
		}
		if (target.integrityStatus === 'failed') {
			return t('messaging.integrity.failed');
		}
		if (target.isHidden) {
			return t('messaging.replying.hidden');
		}
		return target.content;
	}, [messageById, t]);

	const getDisplayContent = useCallback((message: MessageCacheDB): string => {
		if (message.integrityStatus === 'failed') {
			return t('messaging.integrity.failed');
		}
		return message.isHidden ? t('messaging.hidden.placeholder') : message.content;
	}, [t]);

	const updateMessageState = useCallback((txHash: string, update: Partial<MessageCacheDB>) => {
		setMessages((prev) =>
			prev.map((message) => (message.txHash === txHash ? { ...message, ...update } : message))
		);
	}, []);

	const handleCopyText = useCallback(async (message: MessageCacheDB) => {
		if (message.isHidden || message.integrityStatus === 'failed') {
			return;
		}
		try {
			await navigator.clipboard.writeText(message.content);
		} catch {
			alert(t('messaging.copy.error'));
		}
	}, [t]);

	const handleToggleHidden = useCallback(async (message: MessageCacheDB) => {
		if (message.isOwn) {
			return;
		}
		const nextHidden = !message.isHidden;
		try {
			await db.messageCache.update(message.txHash, { isHidden: nextHidden });
			updateMessageState(message.txHash, { isHidden: nextHidden });
		} catch {
			// Ignore hide failures to keep UI responsive.
		}
	}, [updateMessageState]);

	const handleSetReaction = useCallback(async (message: MessageCacheDB, reaction: string | null) => {
		if (message.isOwn) {
			return;
		}
		const nextReaction = reaction && message.reaction === reaction ? null : reaction;
		try {
			await db.messageCache.update(message.txHash, { reaction: nextReaction });
			updateMessageState(message.txHash, { reaction: nextReaction });
		} catch {
			// Ignore reaction failures to keep UI responsive.
		}
	}, [updateMessageState]);

	const handleTogglePinned = useCallback(async (message: MessageCacheDB) => {
		const shouldPin = !message.pinnedAt;
		const pinnedAt = shouldPin ? Date.now() : null;
		try {
			await db.transaction('rw', db.messageCache, async () => {
				if (shouldPin) {
					const pinnedMessages = messages.filter(
						(candidate) => candidate.pinnedAt && candidate.txHash !== message.txHash
					);
					for (const pinned of pinnedMessages) {
						await db.messageCache.update(pinned.txHash, { pinnedAt: null });
					}
				}
				await db.messageCache.update(message.txHash, { pinnedAt });
			});

			setMessages((prev) =>
				prev.map((candidate) => {
					if (candidate.txHash === message.txHash) {
						return { ...candidate, pinnedAt };
					}
					if (shouldPin && candidate.pinnedAt) {
						return { ...candidate, pinnedAt: null };
					}
					return candidate;
				})
			);
		} catch {
			// Ignore pin failures to keep UI responsive.
		}
	}, [messages]);

	useEffect(() => {
		// The address from conversationCache is already normalized, so we use it directly
		// But also try the normalized version as a fallback in case of any inconsistencies
		if (!address) return;

		const load = async () => {
			secureLogger.debug('[Conversation] Loading messages for:', address);
			secureLogger.debug('[Conversation] Normalized address:', normalizedAddress);

			// First try with the original address (already from DB)
			let msgs = safeParseMessageCacheEntries(await db.messageCache
				.where('participantAddress')
				.equals(address)
				.sortBy('timestamp'));

			secureLogger.debug('[Conversation] Messages found with original address:', msgs.length);

			// If no messages found, try with the normalized address as fallback
			if (msgs.length === 0 && normalizedAddress !== address) {
				msgs = safeParseMessageCacheEntries(await db.messageCache
					.where('participantAddress')
					.equals(normalizedAddress)
					.sortBy('timestamp'));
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

	useEffect(() => {
		setContextMenuId(null);
		setDeleteTarget(null);
		setReplyTargetId(null);
	}, [address]);

	const handleSend = async () => {
		if (!inputText.trim() || !normalizedAddress || !client || !account) return;

		setSending(true);
		const messageText = inputText.trim();
		const timestamp = Date.now();
		const senderAddress = normaliseAddress(account.publicKeyString?.toString() || '');
		const replyToHash = replyTargetId && !isPendingTxHash(replyTargetId) ? replyTargetId : undefined;

		const optimisticMsg: MessageCacheDB = {
			txHash: 'pending_' + timestamp,
			network: String(client.network) === 'mainnet' ? 'main' : 'test',
			participantAddress: normalizedAddress,
			senderAddress,
			content: messageText,
			timestamp,
			replyTo: replyToHash,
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

			// Secure Message Hard Limit Check (V4/V5/V6)
			// V6 allows up to ~148 characters (256B memo limit).
			if (new TextEncoder().encode(messageText).length > 148) {
				throw new Error('Message is too long (max 148 bytes).');
			}

			const signerAccount = assertSignerAccount(client.account);

			const packResponse = await sendRuntimeMessage({
				type: 'PACK_V4_MEMO',
				payload: {
					recipientAddress,
					chainId: String(client.network),
					plaintext: messageText
				}
			}, { timeoutMs: 5000 });

			const parsedPack = PackV4ResponseSchema.safeParse(packResponse);
			if (!parsedPack.success || !parsedPack.data.ok) {
				const errorMessage = parsedPack.success
					? parsedPack.data.error ?? 'Unable to pack message'
					: 'Runtime response invalid';
				throw new Error(errorMessage);
			}

			if (!parsedPack.data.memo) {
				throw new Error('Missing memo payload');
			}

			const memoVerified = parsedPack.data.memo;

			await db.messageCache.update(optimisticMsg.txHash, { ciphertext: memoVerified });

			const baseTokenAddress =
				(client.baseToken?.publicKeyString?.toString?.() as string | undefined) ??
				(client.baseToken?.publicKeyString?.get?.() as string | undefined) ??
				'';
			if (!baseTokenAddress.trim()) {
				throw new Error('Base token is unavailable. Please reconnect your wallet and try again.');
			}

			const bundle = buildSendMessageBundle({
				recipientAddress: recipientAddress,
				baseTokenAddress,
				memoOverride: memoVerified
			});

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
				ciphertext: memoVerified,
				status: 'sent'
			};

			await db.transaction('rw', db.messageCache, async () => {
				await db.messageCache.delete(optimisticMsg.txHash);
				await db.messageCache.put(sentMsg);
			});

			setMessages(prev => prev.map(m =>
				m.txHash === optimisticMsg.txHash ? sentMsg : m
			));
			setReplyTargetId(null);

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

	const handleContextMenuOpen = useCallback((event: React.MouseEvent, message: MessageCacheDB) => {
		event.preventDefault();
		setContextMenuId(message.txHash);
	}, []);

	const handleQuoteReply = useCallback((message: MessageCacheDB) => {
		if (message.isOwn) {
			return;
		}
		if (isPendingTxHash(message.txHash)) {
			return;
		}
		setReplyTargetId(message.txHash);
		setContextMenuId(null);
	}, []);

	const handleRequestDelete = useCallback((message: MessageCacheDB) => {
		if (!message.isOwn) {
			return;
		}
		if (isPendingTxHash(message.txHash)) {
			return;
		}
		setDeleteTarget(message);
		setContextMenuId(null);
	}, []);

	const handleConfirmDelete = useCallback(async () => {
		if (!deleteTarget) {
			setDeleteTarget(null);
			return;
		}

		if (!deleteTarget.isOwn) {
			setDeleteTarget(null);
			return;
		}

		if (isPendingTxHash(deleteTarget.txHash)) {
			setDeleteTarget(null);
			return;
		}

		const placeholder = t('messaging.hidden.placeholder');

		try {
			await db.transaction('rw', db.messageCache, db.conversationCache, async () => {
				await db.messageCache.update(deleteTarget.txHash, {
					content: placeholder,
					isHidden: true
				});

				const conversationKey: [MessageCacheDB['network'], string] = [
					deleteTarget.network,
					normalizedAddress
				];
				const conversation = await db.conversationCache.get(conversationKey);
				if (conversation && conversation.lastTimestamp === deleteTarget.timestamp) {
					await db.conversationCache.update(conversationKey, { lastMessage: placeholder });
				}
			});

			updateMessageState(deleteTarget.txHash, {
				content: placeholder,
				isHidden: true
			});
		} catch {
			alert(t('messaging.dialog.delete.error'));
		} finally {
			setDeleteTarget(null);
		}
	}, [deleteTarget, normalizedAddress, t, updateMessageState]);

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
				{pinnedMessage ? (
					<div className="messenger-pinned-bar">
						<div className="messenger-pinned-body">
							<span className="messenger-pinned-label">{t('messaging.pinned.label')}</span>
							<span className="messenger-pinned-content">{getDisplayContent(pinnedMessage)}</span>
						</div>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className="messenger-pinned-action"
							aria-label={t('messaging.pinned.unpin')}
							onClick={() => { void handleTogglePinned(pinnedMessage); }}
						>
							<X size={14} />
						</Button>
					</div>
				) : null}
				{messages.map((msg, idx) => {
					const replySnippet = resolveReplySnippet(msg.replyTo);
					const displayContent = getDisplayContent(msg);
					const isPinned = Boolean(msg.pinnedAt);
					const isPending = isPendingTxHash(msg.txHash);
					const isIntegrityFailure = msg.integrityStatus === 'failed';
					const canDelete = msg.isOwn && !isPending;
					const canQuote = !msg.isOwn && !isPending;
					const canCopy = !msg.isHidden && !isIntegrityFailure;

					return (
						<DropdownMenu
							key={msg.txHash || msg.timestamp}
							open={contextMenuId === msg.txHash}
							onOpenChange={(open) => {
								if (!open) {
									setContextMenuId(null);
								}
							}}
						>
							<DropdownMenuTrigger asChild>
								<div
									className={`messenger-bubble-row ${msg.isOwn ? 'is-own' : 'is-them'}`}
									onContextMenu={(event) => handleContextMenuOpen(event, msg)}
								>
									<div
										className={`messenger-bubble ${msg.isOwn ? 'messenger-bubble-me' : 'messenger-bubble-them'} ${getBubbleRounding(idx)}${isIntegrityFailure ? ' messenger-bubble-integrity' : ''}`}
										title={new Date(msg.timestamp).toLocaleString()}
									>
										{replySnippet ? (
											<div className="messenger-reply-snippet">
												<span className="messenger-reply-label">{t('messaging.replying.label')}</span>
												<span className="messenger-reply-text">{replySnippet}</span>
											</div>
										) : null}
										<div className={msg.isHidden ? 'messenger-bubble-hidden' : undefined}>{displayContent}</div>
										{msg.reaction ? (
											<div
												className="messenger-bubble-reaction"
												aria-label={t('messaging.reaction.label')}
											>
												{msg.reaction}
											</div>
										) : null}
										{msg.isOwn && idx === messages.length - 1 && (
											<div className="messenger-bubble-status">
												{msg.status === 'sent' && <Check size={10} />}
												{msg.status === 'delivered' && <CheckCheck size={10} />}
											</div>
										)}
									</div>
								</div>
							</DropdownMenuTrigger>
							<DropdownMenuContent sideOffset={6}>
								{msg.isOwn ? (
									<>
										<DropdownMenuItem
											disabled={!canDelete}
											onSelect={() => {
												handleRequestDelete(msg);
											}}
										>
											{t('messaging.context.delete')}
										</DropdownMenuItem>
										<DropdownMenuSeparator />
										<DropdownMenuItem
											disabled={!canCopy}
											onSelect={() => {
												setContextMenuId(null);
												void handleCopyText(msg);
											}}
										>
											{t('messaging.context.copy')}
										</DropdownMenuItem>
										<DropdownMenuItem
											onSelect={() => {
												setContextMenuId(null);
												void handleTogglePinned(msg);
											}}
										>
											{isPinned ? t('messaging.context.unpin') : t('messaging.context.pin')}
										</DropdownMenuItem>
									</>
								) : (
									<>
										<DropdownMenuSub>
											<DropdownMenuSubTrigger>{t('messaging.context.react')}</DropdownMenuSubTrigger>
											<DropdownMenuSubContent>
												{EMOJI_OPTIONS.map((option) => (
													<DropdownMenuItem
														key={option.value}
														onSelect={() => {
															setContextMenuId(null);
															void handleSetReaction(msg, option.value);
														}}
														aria-label={t(option.labelKey)}
													>
														<span aria-hidden="true">{option.value}</span>
													</DropdownMenuItem>
												))}
												{msg.reaction ? (
													<>
														<DropdownMenuSeparator />
														<DropdownMenuItem
															onSelect={() => {
																setContextMenuId(null);
																void handleSetReaction(msg, null);
															}}
														>
															{t('messaging.context.clearReaction')}
														</DropdownMenuItem>
													</>
												) : null}
											</DropdownMenuSubContent>
										</DropdownMenuSub>
										<DropdownMenuItem
											onSelect={() => {
												setContextMenuId(null);
												void handleToggleHidden(msg);
											}}
										>
											{msg.isHidden ? t('messaging.context.unhide') : t('messaging.context.hide')}
										</DropdownMenuItem>
										<DropdownMenuItem
											disabled={!canQuote}
											onSelect={() => {
												handleQuoteReply(msg);
											}}
										>
											{t('messaging.context.quote')}
										</DropdownMenuItem>
										<DropdownMenuItem
											disabled={!canCopy}
											onSelect={() => {
												setContextMenuId(null);
												void handleCopyText(msg);
											}}
										>
											{t('messaging.context.copy')}
										</DropdownMenuItem>
										<DropdownMenuItem
											onSelect={() => {
												setContextMenuId(null);
												void handleTogglePinned(msg);
											}}
										>
											{isPinned ? t('messaging.context.unpin') : t('messaging.context.pin')}
										</DropdownMenuItem>
									</>
								)}
							</DropdownMenuContent>
						</DropdownMenu>
					);
				})}
				<div ref={bottomRef} />
			</div>

			<div className="messenger-input-bar">
				{replyTargetId ? (
					<div className="messenger-reply-bar">
						<div className="messenger-reply-body">
							<span className="messenger-reply-label">{t('messaging.replying.label')}</span>
							<span className="messenger-reply-preview">
								{replyTarget ? getDisplayContent(replyTarget) : t('messaging.replying.unavailable')}
							</span>
						</div>
						<Button
							type="button"
							variant="ghost"
							size="icon"
							className="messenger-reply-action"
							aria-label={t('messaging.replying.clear')}
							onClick={() => setReplyTargetId(null)}
						>
							<X size={14} />
						</Button>
					</div>
				) : null}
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
			<Dialog
				open={Boolean(deleteTarget)}
				onOpenChange={(open) => {
					if (!open) {
						setDeleteTarget(null);
					}
				}}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t('messaging.dialog.delete.title')}</DialogTitle>
						<DialogDescription>{t('messaging.dialog.delete.body')}</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button
							type="button"
							variant="ghost"
							onClick={() => setDeleteTarget(null)}
						>
							{t('messaging.dialog.delete.cancel')}
						</Button>
						<Button
							type="button"
							variant="primary"
							onClick={() => { void handleConfirmDelete(); }}
						>
							{t('messaging.dialog.delete.confirm')}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
};
