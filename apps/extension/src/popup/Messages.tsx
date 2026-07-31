import React, { useEffect, useState, useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';

import type { UserClient } from '~/lib/platform/keetanet-client';
import type { ConversationCacheDB } from '../lib/db';
import { Search, MessageSquare, Users, Loader2, ShieldCheck, Coins, Gift, Lock } from 'lucide-react';
import { Schema, Either } from 'effect';
import { Button } from '@keythings/extension-ui';
import { getContacts, type ContactRecord } from '~/features/contacts/model';
import { useContactProfile } from '~/lib/profile-cache';
import { useUserClient } from '~/lib/use-user-client';
import { timeAgo } from '~/features/history/model';
import { isEncryptedMemo } from '~/features/messaging/model/messaging-crypto';
import { sendRuntimeMessage } from '../lib/runtime-messaging';
import {
	ConversationListResponseSchema,
	MutationResponseSchema,
	HIDDEN_MESSAGE_MARKER
} from '~/features/messaging/model/messaging-runtime';
import { getNetworkIconUrl, NETWORK_ICONS } from './lib/assets';
import { useI18n, type I18nKey } from '~/lib/i18n';
import { useProfileQuery } from '~/lib/use-profile-query';

interface MessagesProps {
	onSelectConversation: (address: string) => void;
	onNavigateToContacts: () => void;
	onNavigateToAddContact: () => void;
	messagingEnabled: boolean;
	messagingSessionId?: number;
	onSyncingChange?: (syncing: boolean) => void;
	onNavigateToProfile?: () => void;
}

const getContactNetworkIconUrl = (network?: string) => getNetworkIconUrl(network || '') ?? NETWORK_ICONS.keeta;

type InboxDebugDetails = { [key: string]: unknown };
type InboxDebugEntry = { ts: number; label: string; details?: InboxDebugDetails };
const inboxDebugSink = globalThis as typeof globalThis & { __inboxDebug?: InboxDebugEntry[] };
const logInboxDebug = (label: string, details?: InboxDebugDetails): void => {
	try {
		if (!Array.isArray(inboxDebugSink.__inboxDebug)) {
			inboxDebugSink.__inboxDebug = [];
		}
		inboxDebugSink.__inboxDebug.push({ ts: Date.now(), label, details });
	} catch {
		// Ignore debug sink errors.
	}
	try {
		globalThis.console?.log('[InboxDebug]', label, details ?? {});
	} catch {
		// Ignore console failures.
	}
};

const describeRuntimeResponse = (response: unknown): InboxDebugDetails => {
	if (response === undefined) {
		return { hasResponse: false };
	}
	if (response === null) {
		return { hasResponse: true, responseType: 'null' };
	}
	if (typeof response === 'object') {
		const keys = Object.keys(response as { [key: string]: unknown });
		return { hasResponse: true, responseType: 'object', keys };
	}
	return { hasResponse: true, responseType: typeof response };
};

// Format address for display - show keeta_ prefix nicely
const formatAddress = (address: string): string => {
	if (!address) return '';
	if (address.startsWith('keeta_')) {
		return `keeta_${address.slice(6, 14)}...${address.slice(-6)}`;
	}
	if (address.length > 20) {
		return `${address.slice(0, 10)}...${address.slice(-6)}`;
	}
	return address;
};

const ChatListItem: React.FC<{
	client: UserClient | null;
	conv: ConversationCacheDB;
	onClick: (address: string) => void;
	t: ReturnType<typeof useI18n>['t'];
}> = React.memo(({ client, conv, onClick, t }) => {
	const profile = useContactProfile(client, conv.participantAddress, 'keeta');
	const lastTimestamp = conv.lastTimestamp < 1_000_000_000_000
		? conv.lastTimestamp * 1000
		: conv.lastTimestamp;
	const previewText = conv.lastMessage === HIDDEN_MESSAGE_MARKER
		? t('messaging.hidden.placeholder')
		: isEncryptedMemo(conv.lastMessage)
			? t('messaging.preview.encrypted')
			: (conv.lastMessage || t('messaging.preview.empty'));

	const hasDisplayName = profile?.displayName && profile.displayName !== 'Anonymous';
	const displayName = hasDisplayName
		? profile.displayName
		: formatAddress(conv.participantAddress);

	const avatarUrl = profile?.avatar
		? (profile.avatar.format === 'svg'
			? `data:image/svg+xml;utf8,${encodeURIComponent(profile.avatar.data)}`
			: `data:image/webp;base64,${profile.avatar.data}`)
		: null;

	const initials = hasDisplayName
		? displayName.slice(0, 2).toUpperCase()
		: (conv.participantAddress.startsWith('keeta_') ? 'K' : displayName[0]?.toUpperCase() || '?');

	return (
		<div
			onClick={() => onClick(conv.participantAddress)}
			className="messenger-chat-item"
		>
			<div className="keeta-avatar messenger-avatar" aria-hidden="true">
				{avatarUrl ? (
					<img src={avatarUrl} alt="" />
				) : (
					<div className="avatar-placeholder">{initials}</div>
				)}
			</div>

			<div className="messenger-chat-content">
				<div className="messenger-chat-header">
					<h3 className="messenger-chat-name">
						{displayName}
					</h3>
					<span className="messenger-chat-time">
						{timeAgo(lastTimestamp)}
					</span>
				</div>
				<div className="messenger-chat-preview">
					<p className="messenger-chat-last-msg">
						{previewText}
					</p>
					{conv.unreadCount > 0 && (
						<div className="messenger-unread-badge">
							{conv.unreadCount > 9 ? '9+' : conv.unreadCount}
						</div>
					)}
				</div>
			</div>
		</div>
	);
});

const ContactListItem: React.FC<{
	client: UserClient | null;
	contact: ContactRecord;
	onClick: (address: string) => void;
}> = React.memo(({ client, contact, onClick }) => {
	const profile = useContactProfile(client, contact.address, contact.network);

	const hasDisplayName = profile?.displayName && profile.displayName !== 'Anonymous';
	const displayName = hasDisplayName
		? profile.displayName
		: contact.name || formatAddress(contact.address);

	const avatarUrl = profile?.avatar
		? (profile.avatar.format === 'svg'
			? `data:image/svg+xml;utf8,${encodeURIComponent(profile.avatar.data)}`
			: `data:image/webp;base64,${profile.avatar.data}`)
		: null;

	const initials = hasDisplayName
		? displayName.slice(0, 2).toUpperCase()
		: (contact.name?.[0]?.toUpperCase() || (contact.address.startsWith('keeta_') ? 'K' : '?'));

	return (
		<div
			onClick={() => onClick(contact.address)}
			className="messenger-chat-item"
		>
			<div className="messenger-avatar-wrap" aria-hidden="true">
				<div className="keeta-avatar messenger-avatar">
					{avatarUrl ? (
						<img src={avatarUrl} alt="" />
					) : (
						<div className="avatar-placeholder">{initials}</div>
					)}
				</div>
				<div className="messenger-avatar-indicator">
					<img src={getContactNetworkIconUrl(contact.network)} alt="" />
				</div>
			</div>

			<div className="messenger-chat-content">
				<div className="messenger-chat-header">
					<h3 className="messenger-chat-name">
						{displayName}
					</h3>
				</div>
				<div className="messenger-chat-preview">
					<p className="messenger-chat-last-msg">
						{formatAddress(contact.address)}
					</p>
				</div>
			</div>
		</div>
	);
});

const InboxEmptyState: React.FC<{
	icon: ReactNode;
	title: string;
	description: string;
	actionLabel?: string;
	onAction?: () => void;
}> = ({ icon, title, description, actionLabel, onAction }) => (
	<div className="empty-state messenger-empty-state">
		<div className="empty-state-icon messenger-empty-icon" aria-hidden="true">
			{icon}
		</div>
		<div className="messenger-empty-copy">
			<h3 className="empty-state-title">{title}</h3>
			<p className="empty-state-description">{description}</p>
		</div>
		{actionLabel && onAction ? (
			<Button variant="primary" onClick={onAction} className="empty-state-cta" size="sm">
				{actionLabel}
			</Button>
		) : null}
	</div>
);

/**
 * Shown instead of the chat list until the wallet has published an encryption
 * key. Without one nobody can reach the user, so the list would sit
 * permanently empty with no hint as to why — a single CTA that also explains
 * the mechanism is the whole page in that state.
 */
const MessagingSetupCta: React.FC<{
	t: (key: I18nKey) => string;
	onSetUpProfile?: () => void;
}> = ({ t, onSetUpProfile }) => (
	<div className="messenger-setup">
		<div className="messenger-setup-icon" aria-hidden="true">
			<ShieldCheck size={26} />
		</div>
		<h3 className="messenger-setup-title">{t('messaging.setup.title')}</h3>
		<p className="messenger-setup-body">{t('messaging.setup.body')}</p>

		<div className="messenger-setup-how">
			<div className="messenger-setup-how-title">{t('messaging.setup.how.title')}</div>
			<ul className="messenger-setup-how-list">
				<li>
					<Coins size={14} aria-hidden="true" />
					<span>{t('messaging.setup.how.transfer')}</span>
				</li>
				<li>
					<Gift size={14} aria-hidden="true" />
					<span>{t('messaging.setup.how.giftwrap')}</span>
				</li>
				<li>
					<Lock size={14} aria-hidden="true" />
					<span>{t('messaging.setup.how.e2e')}</span>
				</li>
			</ul>
		</div>

		{onSetUpProfile ? (
			<Button variant="primary" size="sm" className="messenger-setup-cta" onClick={onSetUpProfile}>
				{t('messaging.setup.action')}
			</Button>
		) : null}
	</div>
);

export const Messages: React.FC<MessagesProps> = ({
	onSelectConversation,
	onNavigateToContacts,
	onNavigateToAddContact,
	messagingEnabled,
	messagingSessionId = 0,
	onSyncingChange,
	onNavigateToProfile
}) => {
	const { client, accountAddress } = useUserClient();
	const { t } = useI18n();

	const [activeTab, setActiveTab] = useState<'chats' | 'contacts'>('chats');
	const [conversations, setConversations] = useState<ConversationCacheDB[]>([]);
	const [contacts, setContacts] = useState<ContactRecord[]>([]);
	const [searchQuery, setSearchQuery] = useState('');
	const [loading, setLoading] = useState(true);
	const [syncing, setSyncing] = useState(false);
	const syncingRef = React.useRef(false);
	const lastSyncAtRef = React.useRef(0);

	const loadData = useCallback(async () => {
		if (!accountAddress) {
			logInboxDebug('Messages:loadData:skipped', {
				reason: 'missing-account',
				tab: activeTab
			});
			return;
		}
		logInboxDebug('Messages:loadData:start', {
			tab: activeTab,
			hasAccount: true,
			messagingEnabled
		});
		setLoading(true);
		try {
			if (activeTab === 'chats') {
				const response = await sendRuntimeMessage({ type: 'CONVERSATION_LIST' });
				logInboxDebug('Messages:loadData:raw', describeRuntimeResponse(response));
				const parsed = Schema.validateEither(ConversationListResponseSchema)(response);
				let ok = false;
				let conversations: ConversationCacheDB[] = [];
				let error: string | undefined = undefined;
				if (Either.isRight(parsed)) {
					if (parsed.right.ok) {
						ok = true;
						conversations = [...parsed.right.conversations];
					} else {
						error = parsed.right.error ?? 'unknown';
					}
				} else {
					error = 'parse-failed';
				}
				const count = conversations.length;
				logInboxDebug('Messages:loadData:conversations', { ok, count, error });
				if (ok) {
					setConversations(conversations);
				} else {
					setConversations([]);
				}
			} else {
				const list = await getContacts(accountAddress);
				list.sort((a, b) => a.name.localeCompare(b.name));
				setContacts(list);
				logInboxDebug('Messages:loadData:contacts', { count: list.length });
			}
		} catch {
			logInboxDebug('Messages:loadData:error', { tab: activeTab });
			if (activeTab === 'chats') {
				setConversations([]);
			} else {
				setContacts([]);
			}
		} finally {
			setLoading(false);
		}
	}, [accountAddress, activeTab, messagingEnabled]);

	const syncMessages = useCallback(async () => {
		if (!client || !accountAddress || !messagingEnabled) {
			logInboxDebug('Messages:syncMessages:skipped', {
				hasClient: Boolean(client),
				hasAccount: Boolean(accountAddress),
				messagingEnabled
			});
			return;
		}

		const now = Date.now();
		if (now - lastSyncAtRef.current < 15000) {
			logInboxDebug('Messages:syncMessages:cooldown');
			return;
		}

		// Use a ref to prevent concurrent syncs without triggering re-renders
		if (syncingRef.current) {
			logInboxDebug('Messages:syncMessages:in-flight');
			return;
		}

		syncingRef.current = true;
		setSyncing(true);
		lastSyncAtRef.current = now;

		logInboxDebug('Messages:syncMessages:start');
		let syncError: string | undefined = undefined;
		try {
			const response = await sendRuntimeMessage({ type: 'MESSAGE_SYNC' });
			logInboxDebug('Messages:syncMessages:raw', describeRuntimeResponse(response));
			const parsed = Schema.validateEither(MutationResponseSchema)(response);
			const ok = Either.isRight(parsed) && parsed.right.ok;
			syncError = Either.isRight(parsed)
				? (parsed.right.ok ? undefined : (parsed.right.error ?? 'unknown'))
				: 'parse-failed';
			logInboxDebug('Messages:syncMessages:response', { ok, error: syncError });
		} catch (error) {
			syncError = 'request-failed';
			logInboxDebug('Messages:syncMessages:error', {
				error: error instanceof Error ? error.name : 'unknown'
			});
		}

		try {
			const maxListAttempts = 6;
			const listDelayMs = 1200;
			if (syncError !== 'rate-limited') {
				await new Promise((resolve) => setTimeout(resolve, 200));
			}

			for (let attempt = 1; attempt <= maxListAttempts; attempt += 1) {
				const listResponse = await sendRuntimeMessage({ type: 'CONVERSATION_LIST' });
				logInboxDebug('Messages:syncMessages:listRaw', {
					attempt,
					...describeRuntimeResponse(listResponse)
				});
				const listParsed = Schema.validateEither(ConversationListResponseSchema)(listResponse);
				let listOk = false;
				let listConversations: ConversationCacheDB[] = [];
				let listError: string | undefined = undefined;
				if (Either.isRight(listParsed)) {
					if (listParsed.right.ok) {
						listOk = true;
						listConversations = [...listParsed.right.conversations];
					} else {
						listError = listParsed.right.error ?? 'unknown';
					}
				} else {
					listError = 'parse-failed';
				}
				const listCount = listConversations.length;
				logInboxDebug('Messages:syncMessages:list', {
					attempt,
					ok: listOk,
					count: listCount,
					error: listError
				});
				if (listOk) {
					setConversations(listConversations);
					if (listCount > 0 || !messagingEnabled) {
						break;
					}
				}
				if (attempt < maxListAttempts) {
					await new Promise((resolve) => setTimeout(resolve, listDelayMs));
				}
			}
		} catch (error) {
			logInboxDebug('Messages:syncMessages:listError', {
				error: error instanceof Error ? error.name : 'unknown'
			});
		} finally {
			syncingRef.current = false;
			setSyncing(false);
			logInboxDebug('Messages:syncMessages:done');
		}
	}, [accountAddress, client, messagingEnabled]);

	useEffect(() => {
		onSyncingChange?.(syncing);
	}, [syncing, onSyncingChange]);

	useEffect(() => {
		if (!messagingEnabled) {
			setSyncing(false);
			onSyncingChange?.(false);
		}
		logInboxDebug('Messages:messagingEnabled', { messagingEnabled });
	}, [messagingEnabled, onSyncingChange]);

	useEffect(() => {
		loadData();
		if (activeTab === 'chats' && messagingEnabled) {
			lastSyncAtRef.current = 0; // reset debounce when re-enabling
			void syncMessages();
			const interval = setInterval(() => {
				void syncMessages();
			}, 10000);
			return () => clearInterval(interval);
		}
	}, [loadData, activeTab, syncMessages, messagingEnabled, messagingSessionId]);

	const searchLower = useMemo(() => searchQuery.toLowerCase(), [searchQuery]);

	const filteredConversations = useMemo(() => conversations.filter(conv => {
		const addr = (conv.participantAddress || '').toLowerCase();
		// Skip invalid conversations with no address
		if (!addr || addr.trim() === '') return false;

		const msg = (conv.lastMessage || '').toLowerCase();
		return addr.includes(searchLower) || msg.includes(searchLower);
	}), [conversations, searchLower]);

	const filteredContacts = useMemo(() => contacts.filter(contact => {
		const name = (contact.name || '').toLowerCase();
		const addr = (contact.address || '').toLowerCase();
		return name.includes(searchLower) || addr.includes(searchLower);
	}), [contacts, searchLower]);

	const showLoading = activeTab === 'chats'
		? (loading || (messagingEnabled && syncing && conversations.length === 0))
		: loading;

	// Without a published encryption key nobody can reach this wallet, so the
	// search, tabs and list would all be furniture around a permanently empty
	// page. Show the setup CTA as the entire page instead.
	const { data: ownProfile, isPending: ownProfilePending } = useProfileQuery(accountAddress);
	const needsEncryptionSetup = !ownProfilePending
		&& ownProfile !== undefined
		&& !ownProfile.encryptionKey;

	if (needsEncryptionSetup) {
		return (
			<div className="messenger-inbox bg-surface h-full flex flex-col">
				<MessagingSetupCta t={t} onSetUpProfile={onNavigateToProfile} />
			</div>
		);
	}

	return (
		<div className="messenger-inbox bg-surface h-full flex flex-col">
			<div className="messenger-search-container">
				<div className="messenger-search-field">
					<Search className="messenger-search-icon" />
					<input
						type="text"
						placeholder={`Search ${activeTab === 'chats' ? 'chats' : 'contacts'}...`}
						value={searchQuery}
						onChange={(e) => setSearchQuery(e.target.value)}
						className="messenger-search-input"
					/>
				</div>
			</div>

			<div className="messenger-tabs">
				<button
					type="button"
					className={`messenger-tab ${activeTab === 'chats' ? 'active' : ''}`}
					onClick={() => setActiveTab('chats')}
				>
					Chats
				</button>
				<button
					type="button"
					className={`messenger-tab ${activeTab === 'contacts' ? 'active' : ''}`}
					onClick={() => setActiveTab('contacts')}
				>
					Contacts
				</button>
			</div>

			<div className="flex-1 overflow-y-auto pb-4 scrollbar-hide">
				{showLoading ? (
					<div className="flex flex-col items-center justify-center h-[20vh] text-muted">
						<Loader2 size={24} className="animate-spin mb-2" />
						<span className="text-sm">Loading...</span>
					</div>
				) : activeTab === 'chats' ? (
					conversations.length === 0 ? (
						<InboxEmptyState
							icon={<MessageSquare size={28} />}
							title="No chats yet"
							description="Your messages will appear here after someone contacts you or you start a new conversation."
						/>
					) : filteredConversations.length === 0 ? (
						<InboxEmptyState
							icon={<Search size={24} />}
							title="No matching chats"
							description="Try a different name or address."
						/>
					) : (
						<div className="messenger-list">
							{filteredConversations.map((conv) => (
								<ChatListItem
									key={conv.participantAddress}
									client={client}
									conv={conv}
									onClick={onSelectConversation}
									t={t}
								/>
							))}
						</div>
					)
				) : (
					contacts.length === 0 ? (
						<InboxEmptyState
							icon={<Users size={28} />}
							title="No contacts"
							description="Add contacts so you can start conversations faster."
							actionLabel="Add Contact"
							onAction={onNavigateToAddContact}
						/>
					) : filteredContacts.length === 0 ? (
						<InboxEmptyState
							icon={<Search size={24} />}
							title="No matching contacts"
							description="No contacts matched your search."
						/>
					) : (
						<div className="messenger-list">
							{filteredContacts.map((contact) => (
								<ContactListItem
									key={contact.id}
									client={client}
									contact={contact}
									onClick={onSelectConversation}
								/>
							))}
						</div>
					)
				)}
			</div>
		</div>
	);
};
