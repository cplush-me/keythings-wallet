import React, { useEffect, useState, useCallback, useMemo } from 'react';
import type { UserClient } from '~/lib/platform/keetanet-client';
import { db, ConversationCacheDB } from '../lib/db';
import { PopupPageHeader } from './components/PopupPageHeader';
import { Plus, Search, MessageSquare, Users, Loader2 } from 'lucide-react';
import { Button } from '@keythings/extension-ui';
import { timeAgo } from '~/lib/history-types';
import { useUserClient } from '~/lib/use-user-client';
import { useContactProfile } from '~/lib/profile-cache';
import { getContacts, type ContactRecord } from '~/lib/contacts';
import { getNetworkIconUrl, NETWORK_ICONS } from './lib/assets';
import { MessagingService } from '../lib/messaging-service';

interface MessagesProps {
	onSelectConversation: (address: string) => void;
	onNewMessage: () => void;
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
}> = React.memo(({ client, conv, onClick }) => {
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

export const Messages: React.FC<MessagesProps> = ({ onSelectConversation, onNewMessage }) => {
	const { client, accountAddress } = useUserClient();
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
				setConversations(recs);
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
		if (!client || !accountAddress) return;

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

			const service = new MessagingService(
				client,
				db,
				accountAddress
			);

			await service.syncMessages(50);
			// Reload conversations after sync
			const recs = await db.conversationCache.orderBy('updatedAt').reverse().toArray();
			setConversations(recs);
		} catch (error) {
			// Failed to sync messages
		} finally {
			syncingRef.current = false;
			setSyncing(false);
		}
	}, [accountAddress, client]);

	useEffect(() => {
		loadData();
		if (activeTab === 'chats') {
			syncMessages();
		}
	}, [loadData, activeTab, syncMessages]);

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
			<PopupPageHeader title="Inbox">
				<Button
					type="button"
					variant="ghost"
					size="icon"
					onClick={onNewMessage}
					aria-label="New Message"
					className="rounded-full bg-surface-raised hover:bg-surface-overlay transition-colors"
				>
					<Plus size={20} />
				</Button>
			</PopupPageHeader>

			<div className="messenger-search-container">
				<div className="relative">
					<Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted h-4 w-4" />
					<input
						type="text"
						placeholder={`Search ${activeTab === 'chats' ? 'chats' : 'contacts'}...`}
						value={searchQuery}
						onChange={(e) => setSearchQuery(e.target.value)}
						className="messenger-search-input pl-10"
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
					{syncing && activeTab === 'chats' && (
						<Loader2 size={12} className="ml-1.5 animate-spin" />
					)}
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
						<div className="flex flex-col items-center justify-center h-[40vh] text-muted space-y-4 px-6">
							<div className="w-16 h-16 rounded-full bg-surface-raised flex items-center justify-center border border-glass-border shadow-sm text-muted/40">
								<MessageSquare size={32} />
							</div>
							<div className="text-center">
								<h3 className="font-semibold text-lg text-text mb-1">No chats yet</h3>
								<p className="text-xs opacity-70 leading-relaxed">
									Your messages will appear here after someone contacts you or you start a new conversation.
								</p>
							</div>
							<Button
								variant="primary"
								onClick={onNewMessage}
								className="px-6 rounded-full h-9 text-sm mt-2"
							>
								Start a Chat
							</Button>
						</div>
					) : filteredConversations.length === 0 ? (
						<div className="flex flex-col items-center justify-center h-[20vh] text-muted">
							<p className="text-sm">No matching chats</p>
						</div>
					) : (
						<div className="messenger-list">
							{filteredConversations.map((conv) => (
								<ChatListItem
									key={conv.participantAddress}
									client={client}
									conv={conv}
									onClick={onSelectConversation}
								/>
							))}
						</div>
					)
				) : (
					contacts.length === 0 ? (
						<div className="flex flex-col items-center justify-center h-[40vh] text-muted space-y-4 px-6">
							<div className="w-16 h-16 rounded-full bg-surface-raised flex items-center justify-center border border-glass-border shadow-sm text-muted/40">
								<Users size={32} />
							</div>
							<div className="text-center">
								<h3 className="font-semibold text-lg text-text mb-1">No contacts</h3>
								<p className="text-xs opacity-70 leading-relaxed">
									Add contacts to find them easily here.
								</p>
							</div>
							<Button variant="primary" onClick={onNewMessage} className="px-6 rounded-full h-9 text-sm mt-2">
								Add Contact
							</Button>
						</div>
					) : filteredContacts.length === 0 ? (
						<div className="flex flex-col items-center justify-center h-[20vh] text-muted">
							<p className="text-sm">No matching contacts</p>
						</div>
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
