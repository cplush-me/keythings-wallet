import React, { useEffect, useState, useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';

import type { UserClient } from '~/lib/platform/keetanet-client';
import { db, type ConversationCacheDB } from '../lib/db';
import { safeParseConversationCacheEntries } from '../lib/messaging-cache';
import { Search, MessageSquare, Users, Loader2 } from 'lucide-react';
import { Button } from '@keythings/extension-ui';
import { getContacts, type ContactRecord } from '~/lib/contacts';
import { useContactProfile } from '~/lib/profile-cache';
import { useUserClient } from '~/lib/use-user-client';
import { timeAgo } from '~/lib/history-types';
import { MessagingService } from '../lib/messaging-service';
import { sendRuntimeMessage } from '../lib/runtime-messaging';
import { getNetworkIconUrl, NETWORK_ICONS } from './lib/assets';
import { useI18n } from '~/lib/i18n';

interface MessagesProps {
	onSelectConversation: (address: string) => void;
	onNavigateToContacts: () => void;
	onNavigateToAddContact: () => void;
	messagingEnabled: boolean;
	messagingSessionId?: number;
	onSyncingChange?: (syncing: boolean) => void;
}

const getContactNetworkIconUrl = (network?: string) => getNetworkIconUrl(network || '') ?? NETWORK_ICONS.keeta;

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
						{timeAgo(conv.updatedAt)}
					</span>
				</div>
				<div className="messenger-chat-preview">
					<p className="messenger-chat-last-msg">
						{conv.lastMessage || 'No messages yet'}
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

export const Messages: React.FC<MessagesProps> = ({
	onSelectConversation,
	onNavigateToContacts,
	onNavigateToAddContact,
	messagingEnabled,
	messagingSessionId = 0,
	onSyncingChange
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
		if (!accountAddress) return;
		setLoading(true);
		try {
			if (activeTab === 'chats') {
				const recs = await db.conversationCache.orderBy('updatedAt').reverse().toArray();
				setConversations(safeParseConversationCacheEntries(recs));
			} else {
				const list = await getContacts();
				list.sort((a, b) => a.name.localeCompare(b.name));
				setContacts(list);
			}
		} finally {
			setLoading(false);
		}
	}, [accountAddress, activeTab]);

	const syncMessages = useCallback(async () => {
		if (!client || !accountAddress || !messagingEnabled) return;

		const now = Date.now();
		if (now - lastSyncAtRef.current < 15000) {
			return;
		}

		// Use a ref to prevent concurrent syncs without triggering re-renders
		if (syncingRef.current) return;

		try {
			syncingRef.current = true;
			setSyncing(true);
			lastSyncAtRef.current = now;

			// Fetch seed for decryption support
			let ownerSeed: Uint8Array | undefined;
			try {
				const seedResponse = await sendRuntimeMessage<{ success: boolean; seed?: number[] }>({ type: 'GET_SEED' });
				if (seedResponse?.success && seedResponse.seed) {
					ownerSeed = new Uint8Array(seedResponse.seed);
				}
			} catch {
				// Seed fetch failed, continue without decryption
			}

			const service = new MessagingService(
				client,
				db,
				accountAddress,
				ownerSeed
			);

			await service.syncMessages(50);
			// Reload conversations after sync
			const recs = await db.conversationCache.orderBy('updatedAt').reverse().toArray();
			setConversations(safeParseConversationCacheEntries(recs));
		} catch (error) {
			// Failed to sync messages
		} finally {
			syncingRef.current = false;
			setSyncing(false);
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
				{loading ? (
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
