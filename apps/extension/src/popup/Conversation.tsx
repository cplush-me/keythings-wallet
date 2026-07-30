import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateTokenBalancesQueries } from '~/lib/use-token-balance';
import type { MessageCacheDB } from '../lib/db';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { useKeeta } from '../lib/keeta-provider';
import { useUserClient } from '../lib/use-user-client';
import { base64ToBytes } from '@keetanetwork/wallet-core';
import { queryKeys } from '../lib/query-keys';
import { Schema, Either } from 'effect';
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
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
	IconButton,
	Input
} from '@keythings/extension-ui';
import { Send, Check, CheckCheck, X, RefreshCw, PanelRight, Minimize2, Loader2, Lock, LockOpen, MessageSquare, AlertCircle, ChevronDown, Trash2, Copy, Pin, PinOff, Eye, EyeOff, Quote } from 'lucide-react';
import { KeetaNet } from '../lib/platform/keetanet-client';
import { useContactProfile } from '../lib/profile-cache';
import { secureLogger } from '../lib/secure-logger';
import { KeetaAddressSchema } from '../lib/input-validation';
import { useI18n, type I18nKey } from '../lib/i18n';
import { sendRuntimeMessage } from '../lib/runtime-messaging';
import {
	MessageListResponseSchema,
	MutationResponseSchema,
	HIDDEN_MESSAGE_MARKER
} from '../lib/messaging-runtime';
import { createP2PMemo, ENCRYPTED_MEMO_MAX_PLAINTEXT, PLAINTEXT_MEMO_MAX_LENGTH } from '../lib/p2p-memo';
import { isEncryptedMemo } from '../lib/messaging-crypto';
import { getWalletSettings } from '../lib/settings';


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

const REPLAY_WINDOW_MS = 300_000;

const RecipientEncryptionKeySchema = Schema.String.pipe(Schema.minLength(1));

const X25519PublicKeySchema = Schema.instanceOf(Uint8Array).pipe(
	Schema.filter((value: Uint8Array) => value.length === 32, { message: () => 'X25519 public key must be 32 bytes' })
);

type RecipientEncryptionResult =
	| { status: 'ok'; key: Uint8Array }
	| { status: 'missing' }
	| { status: 'invalid' };

export type ComposerBlocker = 'missingKey' | 'invalidKey' | 'tooLong';

/**
 * Why the composer cannot send, or null when it can.
 *
 * Each of these was previously a bare `return` inside handleSend, so the send
 * button looked live and did nothing. Messaging itself is always on — the
 * auto-send toggle only decides whether a send needs confirmation first.
 */
export const composerBlocker = (input: {
	readonly encryptionStatus: RecipientEncryptionResult['status'];
	readonly isOverMemoLimit: boolean;
}): ComposerBlocker | null => {
	if (input.encryptionStatus === 'missing') {
		return ('missingKey');
	}
	if (input.encryptionStatus === 'invalid') {
		return ('invalidKey');
	}
	if (input.isOverMemoLimit) {
		return ('tooLong');
	}
	return (null);
};

const COMPOSER_BLOCKER_MESSAGE: Record<ComposerBlocker, I18nKey> = {
	missingKey: 'messaging.encryption.missingKey',
	invalidKey: 'messaging.encryption.invalidKey',
	tooLong: 'messaging.composer.tooLong'
};

export type MessageSendGate = 'send' | 'confirm' | 'confirm-password';

/**
 * What pressing send does. With auto-send on, the message publishes
 * immediately — the historical behaviour. With it off, every send is
 * confirmed like a transaction, including the wallet password when the
 * password-per-transaction setting is on.
 */
export const messageSendGate = (input: {
	readonly autoSend: boolean;
	readonly requirePassword: boolean;
}): MessageSendGate => {
	if (input.autoSend) {
		return ('send');
	}
	return (input.requirePassword ? 'confirm-password' : 'confirm');
};

const parseRecipientEncryptionKey = (raw: string | null | undefined): RecipientEncryptionResult => {
	if (!raw) {
		return ({ status: 'missing' });
	}

	const parsed = Schema.validateEither(RecipientEncryptionKeySchema)(raw);
	if (Either.isLeft(parsed)) {
		return ({ status: 'invalid' });
	}

	try {
		const bytes = base64ToBytes(parsed.right);
		const keyParsed = Schema.validateEither(X25519PublicKeySchema)(bytes);
		if (Either.isLeft(keyParsed)) {
			return ({ status: 'invalid' });
		}
		return ({ status: 'ok', key: keyParsed.right });
	} catch {
		return ({ status: 'invalid' });
	}
};

const isPendingTxHash = (txHash: string): boolean => txHash.startsWith('pending_');

const matchesRemoteMessage = (candidate: MessageCacheDB, remote: MessageCacheDB[]): boolean => {
	for (const msg of remote) {
		if (msg.txHash === candidate.txHash) {
			return (true);
		}
		if (!candidate.isOwn || !msg.isOwn) {
			continue;
		}
		if (msg.content !== candidate.content) {
			continue;
		}
		if (Math.abs(msg.timestamp - candidate.timestamp) <= REPLAY_WINDOW_MS) {
			return (true);
		}
	}
	return (false);
};

const reconcileOptimisticMessages = (
	optimistic: MessageCacheDB[],
	remote: MessageCacheDB[]
): MessageCacheDB[] => optimistic.filter((candidate) => !matchesRemoteMessage(candidate, remote));

const mergeMessages = (remote: MessageCacheDB[], optimistic: MessageCacheDB[]): MessageCacheDB[] => {
	const merged = [...remote];
	for (const candidate of optimistic) {
		if (matchesRemoteMessage(candidate, remote)) {
			continue;
		}
		merged.push(candidate);
	}
	return (merged.sort((a, b) => a.timestamp - b.timestamp));
};

const isMessageHidden = (message: MessageCacheDB): boolean =>
	Boolean(message.isHidden || message.content === HIDDEN_MESSAGE_MARKER);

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
	/** Off routes every send through a transaction-style confirmation. */
	autoSendMessages?: boolean;
}

export const Conversation: React.FC<ConversationProps> = ({
	address,
	onHeaderActionsChange,
	onToggleViewMode,
	onMinimize,
	isSidePanel,
	messagingEnabled = true,
	messagingSessionId = 0,
	autoSendMessages = true
}) => {
	const { account, unlockSession } = useKeeta();
	const { client } = useUserClient();
	const { t } = useI18n();
	const queryClient = useQueryClient();
	const [messages, setMessages] = useState<MessageCacheDB[]>([]);
	const [optimisticMessages, setOptimisticMessages] = useState<MessageCacheDB[]>([]);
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
	const mergedMessages = useMemo(
		() => mergeMessages(messages, optimisticMessages),
		[messages, optimisticMessages]
	);

	// Revalidate on open: the recipient's encryption key is read from this, and
	// a cached profile from before they published one blocks sending entirely.
	const receiverProfile = useContactProfile(client, address, 'keeta', { revalidateOnMount: true });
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

	const recipientEncryption = useMemo(
		() => parseRecipientEncryptionKey(receiverProfile?.encryptionKey),
		[receiverProfile?.encryptionKey]
	);
	const isEncryptionReady = recipientEncryption.status === 'ok';
	const maxMemoBytes = isEncryptionReady ? ENCRYPTED_MEMO_MAX_PLAINTEXT : PLAINTEXT_MEMO_MAX_LENGTH;
	/** Set when a send is refused after the button was pressed. */
	const [sendError, setSendError] = useState<string | null>(null);

	/** A validated message waiting on the user's confirmation (auto-send off). */
	const [confirmTarget, setConfirmTarget] = useState<{
		messageText: string;
		recipientAddress: string;
		replyToHash?: string;
	} | null>(null);
	const [confirmPassword, setConfirmPassword] = useState('');
	const [confirmError, setConfirmError] = useState<string | null>(null);
	const [confirming, setConfirming] = useState(false);
	const [requirePasswordPerTransaction, setRequirePasswordPerTransaction] = useState(false);

	useEffect(() => {
		let active = true;
		getWalletSettings()
			.then((settings) => {
				if (active) {
					setRequirePasswordPerTransaction(settings.requirePasswordPerTransaction);
				}
			})
			.catch(() => {
				// Confirmation still happens without the password step.
			});
		return (() => {
			active = false;
		});
	}, []);

	const messageByteLength = new TextEncoder().encode(inputText).length;
	const isOverMemoLimit = messageByteLength > maxMemoBytes;

	const blocker = composerBlocker({
		encryptionStatus: recipientEncryption.status,
		isOverMemoLimit
	});
	const sendBlockedReason = blocker === null ? null : t(COMPOSER_BLOCKER_MESSAGE[blocker]);
	const composerNotice = sendError ?? sendBlockedReason;

	// Normalize address for DB queries and consistency
	const normalizedAddress = React.useMemo(() => {
		const normalised = normalizeAccountPublicKey(address);
		return normalised ?? address.trim();
	}, [address]);

	const markConversationRead = useCallback(async () => {
		if (!messagingEnabled) {
			return;
		}
		try {
			const response = await sendRuntimeMessage({
				type: 'MESSAGE_MARK_READ',
				participantAddress: normalizedAddress
			});
			const parsed = Schema.validateEither(MutationResponseSchema)(response);
			if (Either.isLeft(parsed) || !parsed.right.ok) {
				return;
			}
		} catch {
			// Ignore mark-read failures
		}
	}, [messagingEnabled, normalizedAddress]);

	const messageById = useMemo(() => {
		const map = new Map<string, MessageCacheDB>();
		for (const msg of mergedMessages) {
			map.set(msg.txHash, msg);
		}
		return map;
	}, [mergedMessages]);

	const replyTarget = replyTargetId ? messageById.get(replyTargetId) ?? null : null;

	const pinnedMessage = useMemo(() => {
		let pinned: MessageCacheDB | null = null;
		for (const msg of mergedMessages) {
			if (typeof msg.pinnedAt !== 'number') {
				continue;
			}
			if (!pinned || (msg.pinnedAt ?? 0) > (pinned.pinnedAt ?? 0)) {
				pinned = msg;
			}
		}
		return pinned;
	}, [mergedMessages]);

	const resolveReplySnippet = useCallback((replyTo?: string): string | null => {
		if (!replyTo) {
			return null;
		}
		const target = messageById.get(replyTo);
		if (!target) {
			return t('messaging.replying.unavailable');
		}
		if (isMessageHidden(target)) {
			return t('messaging.replying.hidden');
		}
		return target.content;
	}, [messageById, t]);

	const getDisplayContent = useCallback((message: MessageCacheDB): string => {
		if (isMessageHidden(message)) {
			return (t('messaging.hidden.placeholder'));
		}
		// Content that is still a raw chain envelope could not be decrypted —
		// for own messages that means the local plaintext copy is gone (the
		// on-chain copy is ECIES to the recipient and unrecoverable by the
		// sender). A placeholder beats rendering the v7m blob.
		if (isEncryptedMemo(message.content)) {
			return (t('messaging.content.unreadable'));
		}
		return (message.content);
	}, [t]);

	const updateMessageState = useCallback((txHash: string, update: Partial<MessageCacheDB>) => {
		setMessages((prev) =>
			prev.map((message) => (message.txHash === txHash ? { ...message, ...update } : message))
		);
		setOptimisticMessages((prev) =>
			prev.map((message) => (message.txHash === txHash ? { ...message, ...update } : message))
		);
	}, []);

	const handleCopyText = useCallback(async (message: MessageCacheDB) => {
		if (isMessageHidden(message)) {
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
		if (message.isOwn || isPendingTxHash(message.txHash)) {
			return;
		}
		const nextHidden = !isMessageHidden(message);
		try {
			const response = await sendRuntimeMessage({
				type: 'MESSAGE_TOGGLE_HIDDEN',
				txHash: message.txHash
			});
			const parsed = Schema.validateEither(MutationResponseSchema)(response);
			if (Either.isLeft(parsed) || !parsed.right.ok) {
				return;
			}
			updateMessageState(message.txHash, { isHidden: nextHidden });
		} catch {
			// Ignore hide failures to keep UI responsive.
		}
	}, [updateMessageState]);

	const handleSetReaction = useCallback(async (message: MessageCacheDB, reaction: string | null) => {
		if (message.isOwn || isPendingTxHash(message.txHash)) {
			return;
		}
		const nextReaction = reaction && message.reaction === reaction ? null : reaction;
		try {
			const response = await sendRuntimeMessage({
				type: 'MESSAGE_SET_REACTION',
				txHash: message.txHash,
				reaction: nextReaction
			});
			const parsed = Schema.validateEither(MutationResponseSchema)(response);
			if (Either.isLeft(parsed) || !parsed.right.ok) {
				return;
			}
			updateMessageState(message.txHash, { reaction: nextReaction });
		} catch {
			// Ignore reaction failures to keep UI responsive.
		}
	}, [updateMessageState]);

	const handleTogglePinned = useCallback(async (message: MessageCacheDB) => {
		if (isPendingTxHash(message.txHash)) {
			return;
		}
		const shouldPin = !message.pinnedAt;
		const pinnedAt = shouldPin ? Date.now() : null;
		try {
			const response = await sendRuntimeMessage({
				type: 'MESSAGE_TOGGLE_PIN',
				txHash: message.txHash
			});
			const parsed = Schema.validateEither(MutationResponseSchema)(response);
			if (Either.isLeft(parsed) || !parsed.right.ok) {
				return;
			}

			const applyPinnedUpdate = (candidate: MessageCacheDB) => {
				if (candidate.txHash === message.txHash) {
					return { ...candidate, pinnedAt };
				}
				if (shouldPin && candidate.pinnedAt && candidate.participantAddress === message.participantAddress) {
					return { ...candidate, pinnedAt: null };
				}
				return candidate;
			};

			setMessages((prev) => prev.map(applyPinnedUpdate));
			setOptimisticMessages((prev) => prev.map(applyPinnedUpdate));
		} catch {
			// Ignore pin failures to keep UI responsive.
		}
	}, []);

	const loadMessages = useCallback(async (options?: { scrollToBottom?: boolean; showLoading?: boolean }) => {
		if (!normalizedAddress) return;
		// Only show loading spinner on initial load, not during background polling
		if (options?.showLoading) {
			setIsLoadingMessages(true);
		}
		try {
			const response = await sendRuntimeMessage({
				type: 'MESSAGE_LIST',
				participantAddress: normalizedAddress
			});
			const parsed = Schema.validateEither(MessageListResponseSchema)(response);
			if (Either.isRight(parsed) && parsed.right.ok) {
				const nextMessages = [...parsed.right.messages] as MessageCacheDB[];
				setMessages(nextMessages);
				setOptimisticMessages((prev) => reconcileOptimisticMessages(prev, nextMessages));
			} else {
				setMessages([]);
			}
			await markConversationRead();
			// Only scroll to bottom on initial load or when explicitly requested
			if (options?.scrollToBottom) {
				setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
			}
		} catch {
			setMessages([]);
		} finally {
			setIsLoadingMessages(false);
		}
	}, [markConversationRead, normalizedAddress]);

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

			try {
				const resp = await sendRuntimeMessage({ type: 'MESSAGE_SYNC' });
				const parsed = Schema.validateEither(MutationResponseSchema)(resp);
				if (Either.isRight(parsed)) {
					if (parsed.right.ok) {
						return 'ok';
					}
					if ('error' in parsed.right && parsed.right.error === 'rate-limited') {
						return 'rate-limited';
					}
				}
			} catch (error) {
				secureLogger.warn('[Conversation] Background message sync request failed', error);
				return 'error';
			}
			return 'error';
		},
		[messagingEnabled]
	);

	useEffect(() => {
		if (!address) return;
		if (!messagingEnabled) {
			setMessages([]);
			setOptimisticMessages([]);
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
			await loadMessages({ scrollToBottom: true, showLoading: true });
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
	}, [address, markConversationRead]);

	useEffect(() => {
		setContextMenuId(null);
		setDeleteTarget(null);
		setReplyTargetId(null);
		setOptimisticMessages([]);
	}, [address]);

	const handleManualRefresh = useCallback(async () => {
		setIsRefreshing(true);
		try {
			// Invalidate profile cache to fetch latest encryption key
			const profileKey = queryKeys.contactProfile({ network: 'keeta', address: normalizedAddress });
			void queryClient.invalidateQueries({ queryKey: profileKey });

			const syncResult = await requestBackgroundSync({ force: true });
			if (syncResult !== 'rate-limited') {
				await sleep(200);
			}
			await loadMessages();
		} finally {
			setIsRefreshing(false);
		}
	}, [loadMessages, normalizedAddress, queryClient, requestBackgroundSync, sleep]);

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

	/**
	 * Validate the composer, or explain the refusal. Publishing is separate so
	 * the confirmation dialog can run between the two when auto-send is off.
	 */
	const validateOutgoingMessage = (): { messageText: string; recipientAddress: string; replyToHash?: string } | null => {
		setSendError(null);

		if (!inputText.trim() || !normalizedAddress) {
			return (null);
		}
		if (!client || !account) {
			setSendError(t('messaging.composer.walletLocked'));
			return (null);
		}

		const messageText = inputText.trim();
		const replyToHash = replyTargetId && !isPendingTxHash(replyTargetId) ? replyTargetId : undefined;

		const recipientValidation = Schema.validateEither(KeetaAddressSchema)(normalizedAddress);
		if (Either.isLeft(recipientValidation)) {
			secureLogger.warn('Invalid recipient address');
			setSendError(t('messaging.composer.invalidRecipient'));
			return (null);
		}

		if (new TextEncoder().encode(messageText).length > maxMemoBytes) {
			secureLogger.warn(`Message too long (max ${maxMemoBytes} bytes)`);
			setSendError(t('messaging.composer.tooLong'));
			return (null);
		}

		return ({ messageText, recipientAddress: recipientValidation.right, replyToHash });
	};

	const handleSend = () => {
		const prepared = validateOutgoingMessage();
		if (!prepared) {
			return;
		}

		const gate = messageSendGate({
			autoSend: autoSendMessages,
			requirePassword: requirePasswordPerTransaction
		});
		if (gate === 'send') {
			void performSend(prepared);
			return;
		}

		setConfirmPassword('');
		setConfirmError(null);
		setConfirmTarget(prepared);
	};

	const performSend = async (prepared: { messageText: string; recipientAddress: string; replyToHash?: string }) => {
		if (!client || !account) {
			setSendError(t('messaging.composer.walletLocked'));
			return;
		}

		const { messageText, recipientAddress, replyToHash } = prepared;
		const timestamp = Date.now();
		const senderAddress = normaliseAddress(account.publicKeyString?.toString() || '');

		// Note: If encryption is not available, we still allow sending as plaintext
		// The createP2PMemo function will handle the fallback automatically
		const isEncrypted = isEncryptionReady;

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

		const persistOutgoingStatus = async (status: 'sending' | 'sent' | 'failed') => {
			try {
				const response = await sendRuntimeMessage({
					type: 'MESSAGE_STORE_OUTGOING',
					txHash: optimisticMsg.txHash,
					participantAddress: normalizedAddress,
					content: messageText,
					timestamp,
					replyTo: replyToHash,
					status,
					isEncrypted
				});
				const parsed = Schema.validateEither(MutationResponseSchema)(response);
				if (Either.isLeft(parsed) || !parsed.right.ok) {
					return;
				}
			} catch {
				// Ignore persistence failures to avoid blocking sends.
			}
		};

		void persistOutgoingStatus('sending');

		setSending(true);

		try {
			setOptimisticMessages((prev) => [...prev, optimisticMsg]);
			setInputText('');
			setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 100);
			// Pass encryption key if available, otherwise undefined for plaintext fallback
			const recipientX25519Pub = recipientEncryption.status === 'ok' ? recipientEncryption.key : undefined;

			const recipientAccount = KeetaNet.lib.Account.fromPublicKeyString(recipientAddress);
			const memo = await createP2PMemo({
				sender: account,
				recipient: recipientAccount,
				plaintext: messageText,
				recipientX25519Pub
			});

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

			// A message is a real send: one base unit plus the fee.
			await invalidateTokenBalancesQueries(queryClient);

			const resolvedTxHash = publishId !== 'pending' ? publishId : optimisticMsg.txHash;
			setOptimisticMessages((prev) =>
				prev.map((msg) =>
					msg.txHash === optimisticMsg.txHash ? { ...msg, status: 'sent', txHash: resolvedTxHash } : msg
				)
			);
			void persistOutgoingStatus('sent');

			void (async () => {
				const syncResult = await requestBackgroundSync({ force: true });
				if (syncResult !== 'rate-limited') {
					await sleep(200);
				}
				await loadMessages();
			})().catch(() => { /* ignore sync failures */ });
		} catch (error) {
			secureLogger.error('[Conversation] Send failed', error);
			setOptimisticMessages((prev) =>
				prev.map((msg) =>
					msg.txHash === optimisticMsg.txHash ? { ...msg, status: 'failed' } : msg
				)
			);
			void persistOutgoingStatus('failed');
		} finally {
			setSending(false);
		}
	};

	const handleConfirmSend = async () => {
		if (!confirmTarget || confirming) {
			return;
		}
		setConfirmError(null);

		if (requirePasswordPerTransaction) {
			if (!confirmPassword.trim()) {
				setConfirmError(t('messaging.confirm.passwordRequired'));
				return;
			}
			setConfirming(true);
			try {
				const result = await unlockSession(confirmPassword.trim());
				if (!result.success) {
					setConfirmError(result.error || t('messaging.confirm.passwordInvalid'));
					return;
				}
			} catch (error) {
				secureLogger.error('[Conversation] Failed to unlock for send confirmation', error);
				setConfirmError(t('messaging.confirm.passwordInvalid'));
				return;
			} finally {
				setConfirming(false);
			}
		}

		const target = confirmTarget;
		setConfirmTarget(null);
		setConfirmPassword('');
		void performSend(target);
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
		try {
			const response = await sendRuntimeMessage({
				type: 'MESSAGE_DELETE',
				txHash: message.txHash
			});
			const parsed = Schema.validateEither(MutationResponseSchema)(response);
			if (Either.isLeft(parsed) || !parsed.right.ok) {
				return;
			}
			setMessages((prev) => prev.filter((m) => m.txHash !== message.txHash));
			setOptimisticMessages((prev) => prev.filter((m) => m.txHash !== message.txHash));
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

		try {
			const response = await sendRuntimeMessage({
				type: 'MESSAGE_DELETE',
				txHash: deleteTarget.txHash
			});
			const parsed = Schema.validateEither(MutationResponseSchema)(response);
			if (Either.isLeft(parsed) || !parsed.right.ok) {
				return;
			}

			if (deleteTarget.status === 'failed') {
				setMessages((prev) => prev.filter((message) => message.txHash !== deleteTarget.txHash));
				setOptimisticMessages((prev) => prev.filter((message) => message.txHash !== deleteTarget.txHash));
			} else {
				updateMessageState(deleteTarget.txHash, {
					content: HIDDEN_MESSAGE_MARKER,
					isHidden: true
				});
			}
		} catch {
			alert(t('messaging.dialog.delete.error'));
		} finally {
			setDeleteTarget(null);
		}
	}, [deleteTarget, t, updateMessageState]);

	// Helper to determine bubble rounding classes based on neighbors
	const getBubbleRounding = (index: number): string => {
		const msg = mergedMessages[index];
		const prev = mergedMessages[index - 1];
		const next = mergedMessages[index + 1];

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
				{!isLoadingMessages && mergedMessages.length === 0 ? (
					<div className="messenger-empty-state">
						<MessageSquare className="messenger-empty-state-icon" />
						<div className="messenger-empty-state-title">{t('messaging.empty.title')}</div>
						<div className="messenger-empty-state-description">{t('messaging.empty.description')}</div>
					</div>
				) : null}
				{mergedMessages.map((msg, idx) => {
					const replySnippet = resolveReplySnippet(msg.replyTo);
					const displayContent = getDisplayContent(msg);
					const isPinned = Boolean(msg.pinnedAt);
					const isPending = isPendingTxHash(msg.txHash);
					const isHiddenMessage = isMessageHidden(msg);
					const canDelete = msg.isOwn && !isPending;
					const canQuote = !msg.isOwn && !isPending;
					const canCopy = !isHiddenMessage;
					const canReact = !msg.isOwn && !isPending;
					const prevMsg = mergedMessages[idx - 1];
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
								modal={false}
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
											<div className={isHiddenMessage ? 'messenger-bubble-hidden' : undefined}>{displayContent}</div>
											{msg.reaction ? (
												<div
													className="messenger-bubble-reaction"
													aria-label={t('messaging.reaction.label')}
												>
													{msg.reaction}
												</div>
											) : null}
											{/* Status row with timestamp, encryption, and delivery status */}
											<div className="messenger-bubble-status-row">
												<span className="messenger-bubble-time">{formatTime(msg.timestamp)}</span>
												{/* Encryption indicator for all messages */}
												{msg.isEncrypted ? (
													<Lock size={10} aria-label={t('messaging.encrypted')} />
												) : (
													<LockOpen size={10} aria-label={t('messaging.plaintext')} />
												)}
												{/* Delivery status only for own messages */}
												{msg.isOwn && (
													<>
														{msg.status === 'sending' && <Loader2 size={10} className="animate-spin" />}
														{msg.status === 'sent' && <Check size={10} />}
														{msg.status === 'delivered' && <CheckCheck size={10} />}
														{msg.status === 'failed' && <AlertCircle size={10} />}
													</>
												)}
											</div>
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
								<DropdownMenuContent sideOffset={6} className="messenger-context-menu">
									{msg.isOwn ? (
										<>
											<DropdownMenuItem
												className="messenger-context-item messenger-context-item--danger"
												disabled={!canDelete}
												onSelect={() => {
													handleRequestDelete(msg);
												}}
											>
												<Trash2 size={16} />
												{t('messaging.context.delete')}
											</DropdownMenuItem>
											<DropdownMenuSeparator className="messenger-context-separator" />
											<DropdownMenuItem
												className="messenger-context-item"
												disabled={!canCopy}
												onSelect={() => {
													setContextMenuId(null);
													void handleCopyText(msg);
												}}
											>
												<Copy size={16} />
												{t('messaging.context.copy')}
											</DropdownMenuItem>
											<DropdownMenuItem
												className="messenger-context-item"
												onSelect={() => {
													setContextMenuId(null);
													void handleTogglePinned(msg);
												}}
											>
												{isPinned ? <PinOff size={16} /> : <Pin size={16} />}
												{isPinned ? t('messaging.context.unpin') : t('messaging.context.pin')}
											</DropdownMenuItem>
										</>
									) : (
										<>
											{canReact ? (
												<>
													<DropdownMenuGroup
														className="messenger-context-reaction-row"
														aria-label={t('messaging.context.react')}
													>
														{EMOJI_OPTIONS.map((option) => (
															<DropdownMenuItem
																key={option.value}
																className="messenger-context-item messenger-context-item--emoji"
																onSelect={() => {
																	setContextMenuId(null);
																	void handleSetReaction(msg, option.value);
																}}
																aria-label={t(option.labelKey)}
															>
																<span aria-hidden="true">{option.value}</span>
															</DropdownMenuItem>
														))}
													</DropdownMenuGroup>
													{msg.reaction ? (
														<DropdownMenuItem
															className="messenger-context-item"
															onSelect={() => {
																setContextMenuId(null);
																void handleSetReaction(msg, null);
															}}
														>
															{t('messaging.context.clearReaction')}
														</DropdownMenuItem>
													) : null}
													<DropdownMenuSeparator className="messenger-context-separator" />
												</>
											) : null}
											<DropdownMenuItem
												className="messenger-context-item"
												onSelect={() => {
													setContextMenuId(null);
													void handleToggleHidden(msg);
												}}
											>
												{msg.isHidden ? <Eye size={16} /> : <EyeOff size={16} />}
												{msg.isHidden ? t('messaging.context.unhide') : t('messaging.context.hide')}
											</DropdownMenuItem>
											<DropdownMenuItem
												className="messenger-context-item"
												disabled={!canQuote}
												onSelect={() => {
													handleQuoteReply(msg);
												}}
											>
												<Quote size={16} />
												{t('messaging.context.quote')}
											</DropdownMenuItem>
											<DropdownMenuItem
												className="messenger-context-item"
												disabled={!canCopy}
												onSelect={() => {
													setContextMenuId(null);
													void handleCopyText(msg);
												}}
											>
												<Copy size={16} />
												{t('messaging.context.copy')}
											</DropdownMenuItem>
											<DropdownMenuItem
												className="messenger-context-item"
												onSelect={() => {
													setContextMenuId(null);
													void handleTogglePinned(msg);
												}}
											>
												{isPinned ? <PinOff size={16} /> : <Pin size={16} />}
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
				{composerNotice !== null ? (
					<div className="flex items-center gap-2 text-xs text-danger" role="status" aria-live="polite">
						<AlertCircle size={12} />
						<span>{composerNotice}</span>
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
						const ratio = messageByteLength / maxMemoBytes;
						const counterClass = ratio > 1 ? 'danger' : ratio > 0.8 ? 'warning' : '';
						return (
							<span className={`messenger-char-counter ${counterClass}`}>
								{messageByteLength}/{maxMemoBytes}
							</span>
						);
					})()}
					<Button
						type="submit"
						variant="ghost"
						size="icon"
						disabled={sending || !inputText.trim() || sendBlockedReason !== null}
						className="messenger-send-btn"
						aria-label={sendBlockedReason ?? 'Send message'}
						title={sendBlockedReason ?? undefined}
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
			<Dialog
				modal={false} // avoid body scroll lock inline styles (CSP)
				open={Boolean(confirmTarget)}
				onOpenChange={(open) => {
					if (!open && !confirming) {
						setConfirmTarget(null);
						setConfirmPassword('');
						setConfirmError(null);
					}
				}}
			>
				<DialogContent>
					<DialogHeader>
						<DialogTitle>{t('messaging.confirm.title')}</DialogTitle>
						<DialogDescription>{t('messaging.confirm.body')}</DialogDescription>
					</DialogHeader>
					{confirmTarget ? (
						<div className="messenger-confirm-preview">
							<div className="messenger-confirm-recipient font-mono text-xs text-muted">
								{`${confirmTarget.recipientAddress.slice(0, 12)}...${confirmTarget.recipientAddress.slice(-6)}`}
							</div>
							<div className="messenger-confirm-message text-sm">
								{confirmTarget.messageText}
							</div>
						</div>
					) : null}
					{requirePasswordPerTransaction ? (
						<form
							onSubmit={(event) => {
								event.preventDefault();
								void handleConfirmSend();
							}}
						>
							<Input
								type="password"
								autoComplete="current-password"
								placeholder={t('messaging.confirm.passwordLabel')}
								aria-label={t('messaging.confirm.passwordLabel')}
								value={confirmPassword}
								onChange={(event) => setConfirmPassword(event.target.value)}
								disabled={confirming}
								autoFocus
							/>
						</form>
					) : null}
					{confirmError ? (
						<div className="flex items-center gap-2 text-xs text-danger" role="alert">
							<AlertCircle size={12} />
							<span>{confirmError}</span>
						</div>
					) : null}
					<DialogFooter>
						<Button
							type="button"
							variant="ghost"
							disabled={confirming}
							onClick={() => {
								setConfirmTarget(null);
								setConfirmPassword('');
								setConfirmError(null);
							}}
						>
							{t('messaging.confirm.cancel')}
						</Button>
						<Button
							type="button"
							variant="primary"
							disabled={confirming}
							onClick={() => { void handleConfirmSend(); }}
						>
							{confirming ? <Loader2 size={14} className="animate-spin" /> : t('messaging.confirm.send')}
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
