import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db, MessageCacheDB } from '../lib/db';
import { safeParseMessageCacheEntries } from '../lib/messaging-cache';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { useKeeta } from '../lib/keeta-provider';
import { useUserClient } from '../lib/use-user-client';
import { base64ToBytes } from '@keetanetwork/wallet-core';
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
	DropdownMenuTrigger,
	IconButton,
	HoverCard,
	HoverCardTrigger,
	HoverCardContent
} from '@keythings/extension-ui';
import { Send, Check, CheckCheck, X, RefreshCw, PanelRight, Minimize2, Loader2, Lock, LockOpen, MessageSquare, AlertCircle, ChevronDown } from 'lucide-react';
import { KeetaNet } from '../lib/platform/keetanet-client';
import { useContactProfile } from '../lib/profile-cache';
import { secureLogger } from '../lib/secure-logger';
import { KeetaAddressSchema } from '../lib/input-validation';
import { useI18n, type I18nKey } from '../lib/i18n';
import { sendRuntimeMessage } from '../lib/runtime-messaging';
import { createP2PMemo, ENCRYPTED_MEMO_MAX_PLAINTEXT, PLAINTEXT_MEMO_MAX_LENGTH } from '../lib/p2p-memo';
import { MessagingService } from '../lib/messaging-service';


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

const isPendingTxHash = (txHash: string): boolean => txHash.startsWith('pending_');

const isSameDay = (d1: Date, d2: Date): boolean =>
	d1.getFullYear() === d2.getFullYear() &&
	d1.getMonth() === d2.getMonth() &&
	d1.getDate() === d2.getDate();

const formatDateSeparator = (timestamp: number, t: (key: I18nKey) => string): string => {
	const date = new Date(timestamp);
	const now = new Date();
	const yesterday = new Date(now);
	yesterday.setDate(yesterday.getDate() - 1);

	if (isSameDay(date, now)) {
		return t('messaging.dateSeparator.today');
	}
	if (isSameDay(date, yesterday)) {
		return t('messaging.dateSeparator.yesterday');
	}
	return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatTime = (timestamp: number): string => {
	return new Date(timestamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
};

const debugSink = globalThis as typeof globalThis & { __keetaSendDebug?: Array<unknown> };
const debugLog = (...args: unknown[]) => {
	try {
		if (!Array.isArray(debugSink.__keetaSendDebug)) {
			debugSink.__keetaSendDebug = [];
		}
		debugSink.__keetaSendDebug.push({ ts: Date.now(), args });
	} catch {
		// ignore sink errors
	}
	// eslint-disable-next-line no-console
	console.log('[SendDebug]', ...args);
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
	onHeaderActionsChange?: (actions: React.ReactNode | null) => void;
	onToggleViewMode?: () => void;
	onMinimize?: () => void;
	isSidePanel?: boolean;
	messagingEnabled?: boolean;
	messagingSessionId?: number;
}

export const Conversation: React.FC<ConversationProps> = ({
	address,
	onHeaderActionsChange,
	onToggleViewMode,
	onMinimize,
	isSidePanel,
	messagingEnabled = true,
	messagingSessionId = 0
}) => {
	const { account } = useKeeta();
	const { client } = useUserClient();
	const { t } = useI18n();
	const [messages, setMessages] = useState<MessageCacheDB[]>([]);
	const [inputText, setInputText] = useState('');
	const [sending, setSending] = useState(false);
	const [contextMenuId, setContextMenuId] = useState<string | null>(null);
	const [deleteTarget, setDeleteTarget] = useState<MessageCacheDB | null>(null);
	const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
	const [isRefreshing, setIsRefreshing] = useState(false);
	const [isLoadingMessages, setIsLoadingMessages] = useState(true);
	const [showScrollButton, setShowScrollButton] = useState(false);
	const [toastMessage, setToastMessage] = useState<string | null>(null);
	const lastSyncRequestRef = useRef(0);
	const bottomRef = useRef<HTMLDivElement>(null);
	const bubblesContainerRef = useRef<HTMLDivElement>(null);
	const sleep = useCallback((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)), []);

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

	// Normalize address for DB queries and consistency
	const normalizedAddress = React.useMemo(() => {
		const normalised = normalizeAccountPublicKey(address);
		return normalised ?? address.trim();
	}, [address]);

	const updateExtensionUnreadBadge = useCallback(async () => {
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
	}, []);

	const markConversationRead = useCallback(async () => {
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
	}, [address, client, normalizedAddress, updateExtensionUnreadBadge]);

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
		if (target.isHidden) {
			return t('messaging.replying.hidden');
		}
		return target.content;
	}, [messageById, t]);

	const getDisplayContent = useCallback((message: MessageCacheDB): string => {
		return message.isHidden ? t('messaging.hidden.placeholder') : message.content;
	}, [t]);

	const updateMessageState = useCallback((txHash: string, update: Partial<MessageCacheDB>) => {
		setMessages((prev) =>
			prev.map((message) => (message.txHash === txHash ? { ...message, ...update } : message))
		);
	}, []);

	const handleCopyText = useCallback(async (message: MessageCacheDB) => {
		if (message.isHidden) {
			return;
		}
		try {
			await navigator.clipboard.writeText(message.content);
			setToastMessage(t('messaging.copy.success'));
			setTimeout(() => setToastMessage(null), 2000);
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

	const loadMessages = useCallback(async () => {
		if (!address) return;
		secureLogger.debug('[Conversation] Loading messages for:', address);
		secureLogger.debug('[Conversation] Normalized address:', normalizedAddress);

		setIsLoadingMessages(true);
		let msgs = safeParseMessageCacheEntries(await db.messageCache
			.where('participantAddress')
			.equals(address)
			.sortBy('timestamp'));

		secureLogger.debug('[Conversation] Messages found with original address:', msgs.length);

		if (msgs.length === 0 && normalizedAddress !== address) {
			msgs = safeParseMessageCacheEntries(await db.messageCache
				.where('participantAddress')
				.equals(normalizedAddress)
				.sortBy('timestamp'));
			secureLogger.debug('[Conversation] Messages found with normalized address:', msgs.length);
		}

		setMessages(msgs);
		await markConversationRead();
		setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
		setIsLoadingMessages(false);
	}, [address, normalizedAddress, markConversationRead]);

	const requestBackgroundSync = useCallback(
		async (options?: { force?: boolean }): Promise<'ok' | 'rate-limited' | 'error'> => {
			if (!messagingEnabled) {
				return 'error';
			}
			const now = Date.now();
			if (!options?.force && now - lastSyncRequestRef.current < 3000) {
				return 'rate-limited';
			}
			lastSyncRequestRef.current = now;

			let rateLimited = false;
			try {
				const resp = await sendRuntimeMessage<{ ok?: boolean; error?: string }>({ type: 'MESSAGE_SYNC' });
				if (resp && resp.ok === false && resp.error === 'rate-limited') {
					rateLimited = true;
				}
			} catch (error) {
				secureLogger.warn('[Conversation] Background message sync request failed', error);
				return 'error';
			}

			// Run a local sync as a fallback to ensure latest memos are ingested
			try {
				if (client && account?.publicKeyString) {
					const ownerAddress = normalizeAccountPublicKey(account.publicKeyString?.toString?.() || '') || '';
					if (ownerAddress) {
						// Fetch seed for decryption
						let ownerSeed: Uint8Array | undefined;
						try {
							const seedResponse = await sendRuntimeMessage<{ success: boolean; seed?: number[] }>({ type: 'GET_SEED' });
							if (seedResponse?.success && seedResponse.seed) {
								ownerSeed = new Uint8Array(seedResponse.seed);
							}
						} catch {
							// Seed fetch failed, continue without decryption support
						}
						const svc = new MessagingService(client, db, ownerAddress, ownerSeed);
						await svc.syncMessages(50);
					}
				}
			} catch (error) {
				secureLogger.warn('[Conversation] Local message sync failed', error);
				return rateLimited ? 'rate-limited' : 'error';
			}

			if (rateLimited) {
				return 'rate-limited';
			}
			return 'ok';
		},
		[account?.publicKeyString, client]
	);

	useEffect(() => {
		if (!address) return;
		if (!messagingEnabled) {
			setMessages([]);
			setIsLoadingMessages(false);
			return;
		}
		// reset rate-limit window on new enable session
		lastSyncRequestRef.current = 0;

		void (async () => {
			const syncResult = await requestBackgroundSync({ force: true });
			if (syncResult !== 'rate-limited') {
				await sleep(200);
			}
			await loadMessages();
		})();

		const intervalMs = 5000;
		const interval = setInterval(() => {
			void (async () => {
				const syncResult = await requestBackgroundSync();
				if (syncResult !== 'rate-limited') {
					await sleep(200);
				}
				await loadMessages();
			})();
		}, intervalMs);

		return () => clearInterval(interval);
	}, [address, loadMessages, messagingEnabled, messagingSessionId, requestBackgroundSync, sleep]);

	useEffect(() => {
		if (!address) return;
		void markConversationRead();
	}, [address, client, normalizedAddress]);

	useEffect(() => {
		setContextMenuId(null);
		setDeleteTarget(null);
		setReplyTargetId(null);
	}, [address]);

	const handleManualRefresh = useCallback(async () => {
		setIsRefreshing(true);
		try {
			const syncResult = await requestBackgroundSync({ force: true });
			if (syncResult !== 'rate-limited') {
				await sleep(200);
			}
			await loadMessages();
		} finally {
			setIsRefreshing(false);
		}
	}, [loadMessages, requestBackgroundSync, sleep]);

	useEffect(() => {
		if (!onHeaderActionsChange) return;

		const actions = (
			<div
				className="conversation-header-actions"
				style={{ display: 'flex', alignItems: 'center', gap: 10 }}
			>
				<IconButton
					size="sm"
					variant="ghost"
					className="h-auto w-auto p-1 bg-transparent border-0 shadow-none text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:outline-none focus-visible:ring-0"
					aria-label="Refresh messages"
					onClick={() => { void handleManualRefresh(); }}
					disabled={isRefreshing}
				>
					<RefreshCw size={16} className={isRefreshing ? 'animate-spin' : ''} />
				</IconButton>

				<IconButton
					size="sm"
					variant="ghost"
					className="h-auto w-auto p-1 bg-transparent border-0 shadow-none text-muted-foreground hover:bg-transparent hover:text-foreground focus-visible:outline-none focus-visible:ring-0"
					aria-label={isSidePanel ? 'Switch to popup' : 'Open side panel'}
					onClick={onToggleViewMode}
					disabled={!onToggleViewMode}
				>
					{isSidePanel ? <Minimize2 size={16} /> : <PanelRight size={16} />}
				</IconButton>

			</div>
		);

		onHeaderActionsChange(actions);
		return () => {
			onHeaderActionsChange(null);
		};
	}, [handleManualRefresh, isRefreshing, isSidePanel, onHeaderActionsChange, onMinimize, onToggleViewMode]);

	const handleSend = async () => {
		if (!messagingEnabled) {
			globalThis.console.log('[Conversation] Send blocked: messaging disabled');
			return;
		}
		globalThis.console.log('[Conversation] handleSend initiated');
		if (!inputText.trim() || !normalizedAddress || !client || !account) {
			debugLog('send:precheck-failed', {
				hasText: !!inputText.trim(),
				hasAddress: !!normalizedAddress,
				hasClient: !!client,
				hasAccount: !!account
			});
			return;
		}

		const messageText = inputText.trim();
		const timestamp = Date.now();
		const senderAddress = normaliseAddress(account.publicKeyString?.toString() || '');
		const replyToHash = replyTargetId && !isPendingTxHash(replyTargetId) ? replyTargetId : undefined;

		// 1. Validate Recipient Address
		const recipientValidation = KeetaAddressSchema.safeParse(normalizedAddress);
		if (!recipientValidation.success) {
			globalThis.console.warn('[Conversation] Invalid recipient address');
			secureLogger.warn('Invalid recipient address');
			return;
		}
		const recipientAddress = recipientValidation.data;

		// 2. Validate Message Length (based on encryption status)
		const isEncrypted = !!(receiverProfile?.encryptionKey);
		const maxBytes = isEncrypted ? ENCRYPTED_MEMO_MAX_PLAINTEXT : PLAINTEXT_MEMO_MAX_LENGTH;

		if (new TextEncoder().encode(messageText).length > maxBytes) {
			// TODO: Show UI error. For now, log and return.
			globalThis.console.warn(`[Conversation] Message too long: ${new TextEncoder().encode(messageText).length} > ${maxBytes}`);
			secureLogger.warn(`Message too long (max ${maxBytes} bytes)`);
			return;
		}

		const optimisticMsg: MessageCacheDB = {
			txHash: `pending_${timestamp}`,
			network: String(client.network) === 'mainnet' ? 'main' : 'test',
			participantAddress: normalizedAddress,
			senderAddress,
			content: messageText,
			timestamp,
			replyTo: replyToHash,
			isOwn: true,
			status: 'sending',
			isEncrypted
		};

		setSending(true);

		try {
			globalThis.console.log('[Conversation] Optimistic update applied, starting send...');
			await db.messageCache.put(optimisticMsg);
			setMessages((prev) => [...prev, optimisticMsg]);
			setInputText('');
			setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);

			debugLog('send:start', { recipient: normalizedAddress, timestamp, length: messageText.length });

			// Prepare recipient public key for encryption
			let recipientX25519Pub: Uint8Array | undefined;
			if (isEncrypted && receiverProfile?.encryptionKey) {
				try {
					recipientX25519Pub = base64ToBytes(receiverProfile.encryptionKey);
				} catch (err) {
					secureLogger.warn('Invalid encryption key for recipient', err);
				}
			}

			const recipientAccount = KeetaNet.lib.Account.fromPublicKeyString(recipientAddress);
			const memo = await createP2PMemo({
				sender: account,
				recipient: recipientAccount,
				plaintext: messageText,
				recipientX25519Pub
			});
			globalThis.console.log('[Conversation] Memo created:', { length: memo.length });
			await db.messageCache.update(optimisticMsg.txHash, {});

			const builder = client.initBuilder();
			if (!builder) {
				throw new Error('Builder not available');
			}
			builder.updateAccounts({
				account: client.account,
				signer: client.signer ?? undefined
			});

			const amount = BigInt(1); // 0.000000001 KTA
			const tokenAccount = client.baseToken;
			// Use external memo channel for P2P envelope; leave authenticated memo empty.
			builder.send(recipientAccount, amount, tokenAccount, memo);

			const publishResult = await client.publishBuilder(builder);
			const publishId = extractPublishIdentifier(publishResult);
			globalThis.console.log('[Conversation] Builder published:', publishId);
			debugLog('send:published', { publishId });

			await db.messageCache.update(optimisticMsg.txHash, { status: 'sent', txHash: publishId });
			setMessages((prev) =>
				prev.map((msg) =>
					msg.txHash === optimisticMsg.txHash ? { ...msg, status: 'sent', txHash: publishId } : msg
				)
			);

			void sendRuntimeMessage({ type: 'MESSAGE_SYNC' }).catch(() => { /* ignore sync failures */ });
		} catch (error) {
			globalThis.console.error('[Conversation] Send failed:', error);
			debugLog('send:error', { message: (error as Error)?.message, stack: (error as Error)?.stack });
			secureLogger.error('[Conversation] Send failed', error);
			await db.messageCache.update(optimisticMsg.txHash, { status: 'failed' });
			setMessages((prev) =>
				prev.map((msg) =>
					msg.txHash === optimisticMsg.txHash ? { ...msg, status: 'failed' } : msg
				)
			);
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

	const handleRetry = useCallback(async (message: MessageCacheDB) => {
		if (!message.isOwn || message.status !== 'failed') {
			return;
		}
		// Delete failed message and resubmit by setting input text
		try {
			await db.messageCache.delete(message.txHash);
			setMessages((prev) => prev.filter((m) => m.txHash !== message.txHash));
			setInputText(message.content);
		} catch {
			// Ignore deletion errors
		}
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

			<div
				ref={bubblesContainerRef}
				className="messenger-bubbles-container scrollbar-hide"
				onScroll={(e) => {
					const el = e.currentTarget;
					const isNearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
					setShowScrollButton(!isNearBottom);
				}}
				role="log"
				aria-label="Conversation messages"
				aria-live="polite"
			>
				{isLoadingMessages ? (
					<div className="flex flex-col items-center justify-center py-8 text-muted-foreground">
						<Loader2 size={20} className="animate-spin mb-2" />
						<span className="text-xs">Loading messages…</span>
					</div>
				) : null}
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
				{!isLoadingMessages && messages.length === 0 ? (
					<div className="messenger-empty-state">
						<MessageSquare className="messenger-empty-state-icon" />
						<div className="messenger-empty-state-title">{t('messaging.empty.title')}</div>
						<div className="messenger-empty-state-description">{t('messaging.empty.description')}</div>
					</div>
				) : null}
				{messages.map((msg, idx) => {
					const replySnippet = resolveReplySnippet(msg.replyTo);
					const displayContent = getDisplayContent(msg);
					const isPinned = Boolean(msg.pinnedAt);
					const isPending = isPendingTxHash(msg.txHash);
					const canDelete = msg.isOwn && !isPending;
					const canQuote = !msg.isOwn && !isPending;
					const canCopy = !msg.isHidden;
					const prevMsg = messages[idx - 1];
					const showDateSeparator = !prevMsg || !isSameDay(new Date(prevMsg.timestamp), new Date(msg.timestamp));
					const isFailed = msg.status === 'failed';

					return (
						<React.Fragment key={msg.txHash || msg.timestamp}>
							{showDateSeparator ? (
								<div className="messenger-date-separator">
									<span className="messenger-date-separator-text">
										{formatDateSeparator(msg.timestamp, t)}
									</span>
								</div>
							) : null}
							<DropdownMenu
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
											className={`messenger-bubble ${msg.isOwn ? 'messenger-bubble-me' : 'messenger-bubble-them'} ${getBubbleRounding(idx)}`}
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
											{/* Timestamp */}
											<span className="messenger-bubble-time">{formatTime(msg.timestamp)}</span>
											{/* Status row for own messages */}
											{msg.isOwn && (
												<div className="messenger-bubble-status-row">
													{msg.isEncrypted ? (
														<Lock size={10} aria-label={t('messaging.encrypted')} />
													) : (
														<LockOpen size={10} aria-label={t('messaging.plaintext')} />
													)}
													{msg.status === 'sending' && <Loader2 size={10} className="animate-spin" />}
													{msg.status === 'sent' && <Check size={10} />}
													{msg.status === 'delivered' && <CheckCheck size={10} />}
													{msg.status === 'failed' && <AlertCircle size={10} />}
												</div>
											)}
											{/* Failed indicator with retry */}
											{isFailed && (
												<div className="messenger-bubble-failed-indicator">
													<span>{t('messaging.status.failed')}</span>
													<button
														type="button"
														className="messenger-retry-btn"
														onClick={(e) => {
															e.stopPropagation();
															void handleRetry(msg);
														}}
													>
														{t('messaging.retry')}
													</button>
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
						</React.Fragment>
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
					{(() => {
						const isEncrypted = !!(receiverProfile?.encryptionKey);
						const maxBytes = isEncrypted ? ENCRYPTED_MEMO_MAX_PLAINTEXT : PLAINTEXT_MEMO_MAX_LENGTH;
						const byteLength = new TextEncoder().encode(inputText).length;
						const ratio = byteLength / maxBytes;
						const counterClass = ratio > 1 ? 'danger' : ratio > 0.8 ? 'warning' : '';
						return (
							<span className={`messenger-char-counter ${counterClass}`}>
								{byteLength}/{maxBytes}
							</span>
						);
					})()}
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
				modal={false} // avoid body scroll lock inline styles (CSP)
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
			{/* Scroll to bottom button */}
			{showScrollButton && (
				<button
					type="button"
					className="messenger-scroll-bottom-btn"
					aria-label="Scroll to newest messages"
					onClick={() => {
						bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
						setShowScrollButton(false);
					}}
				>
					<ChevronDown size={20} />
				</button>
			)}
			{/* Toast notification */}
			{toastMessage && (
				<div className="messenger-toast" role="status" aria-live="polite">
					{toastMessage}
				</div>
			)}
		</div>
	);
};
