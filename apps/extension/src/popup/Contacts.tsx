import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Loader2, Plus, Trash2, UserRoundPlus } from 'lucide-react';
import { Button } from '@keythings/extension-ui';
import { PopupPageHeader } from './components/PopupPageHeader';
import { getContacts, removeContact, type ContactRecord } from '~/features/contacts/model';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { secureLogger } from '~/lib/secure-logger';
import { useUserClient } from '~/lib/use-user-client';
import { useContactProfile } from '~/lib/profile-cache';
import { useKeeta } from '~/lib/keeta-provider';
import { showToast } from '~/lib/ui-store';

const short = (value: string): string => (value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value);

import { getNetworkIconUrl, NETWORK_ICONS } from './lib/assets';
const getContactNetworkIconUrl = (network?: string) => getNetworkIconUrl(network || '') ?? NETWORK_ICONS.keeta;

type ContactsProps = {
	onAddContact?: () => void;
};

type RemoveState = {
	contactId: string | null;
	processing: boolean;
};

const ContactRow: React.FC<{
	contact: ContactRecord;
	onRemove: (contact: ContactRecord) => void;
	removing: boolean;
}> = ({ contact, onRemove, removing }) => {
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		if (!copied) {
			return;
		}
		const timeout = window.setTimeout(() => setCopied(false), 1200);
		return () => window.clearTimeout(timeout);
	}, [copied]);

	const { client } = useUserClient();
	const profile = useContactProfile(client, contact.address, contact.network);

	const displayName = (profile?.displayName && profile.displayName !== 'Anonymous')
		? profile.displayName
		: contact.name;

	const avatarUrl = profile?.avatar
		? (profile.avatar.format === 'svg'
			? `data:image/svg+xml;utf8,${encodeURIComponent(profile.avatar.data)}`
			: `data:image/webp;base64,${profile.avatar.data}`)
		: null;

	return (
		<div className="contacts-row">
			<div className="contacts-row-avatar" aria-hidden="true">
				{avatarUrl ? (
					<img src={avatarUrl} alt="" className="contacts-row-avatar-image" />
				) : (
					<UserRoundPlus size={18} />
				)}
				<div className="contacts-row-avatar-indicator">
					<img
						src={getContactNetworkIconUrl(contact.network)}
						alt=""
						className="contacts-row-avatar-indicator-image"
					/>
				</div>
			</div>
			<div className="contacts-row-info">
				<div className="contacts-row-name">{displayName}</div>
				<div className="contacts-row-address" title={contact.address}>
					{short(contact.address)}
				</div>
			</div>
			<div className="contacts-row-actions">
				<button
					type="button"
					className={`contacts-row-action ${copied ? 'contacts-row-action--success' : ''}`}
					onClick={async () => {
						try {
							await copyTextToClipboardSecure(contact.address);
							setCopied(true);
						} catch (error) {
							secureLogger.warn('Failed to copy contact address', error);
						}
					}}
					aria-label={`Copy ${contact.name} address`}
				>
					<Copy size={16} />
				</button>
				<button
					type="button"
					className="contacts-row-action contacts-row-action--danger"
					onClick={() => onRemove(contact)}
					aria-label={`Remove ${contact.name}`}
					disabled={removing}
				>
					{removing ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
				</button>
			</div>
		</div>
	);
};

const Contacts: React.FC<ContactsProps> = ({ onAddContact }) => {
	const { account } = useKeeta();
	const accountAddress = account?.publicKeyString?.toString() ?? '';
	const [loading, setLoading] = useState(true);
	const [contacts, setContacts] = useState<ContactRecord[]>([]);
	const [removeState, setRemoveState] = useState<RemoveState>({ contactId: null, processing: false });

	const sortedContacts = useMemo(
		() =>
			[...contacts].sort((a, b) => {
				const nameCompare = a.name.localeCompare(b.name);
				if (nameCompare !== 0) {
					return nameCompare;
				}
				return a.address.localeCompare(b.address);
			}),
		[contacts]
	);

	const loadContacts = useCallback(async () => {
		if (!accountAddress) {
			setContacts([]);
			setLoading(false);
			return;
		}
		setLoading(true);
		try {
			const list = await getContacts(accountAddress);
			setContacts(list);
		} catch (error) {
			secureLogger.warn('Unable to load contacts', error);
		} finally {
			setLoading(false);
		}
	}, [accountAddress]);

	useEffect(() => {
		void loadContacts();
	}, [loadContacts]);



	const handleRemoveContact = async (contact: ContactRecord) => {
		if (removeState.processing || !accountAddress) {
			return;
		}
		setRemoveState({ contactId: contact.id, processing: true });
		try {
			await removeContact(accountAddress, contact.id);
			showToast('Contact removed successfully!', 'success');
			await loadContacts();
		} catch (error) {
			secureLogger.error('Failed to remove contact', error);
			showToast('Failed to remove contact. Please try again.', 'error');
		} finally {
			setRemoveState({ contactId: null, processing: false });
		}
	};

	return (
		<>
			<PopupPageHeader
				title="Contacts"
				subtitle="Manage your saved Keeta addresses and contacts"
			/>
			<div className="contacts-content">
				<div className="unified-section-header">
					<h3>Saved addresses</h3>
					<Button
						type="button"
						className="contacts-add-text"
						onClick={onAddContact}
						variant="ghost"

					>
						<Plus size={14} />
						Add a new contact
					</Button>
				</div>
				<div className="virtualized-contacts-list">
					<div className="contacts-list" aria-live="polite">
						{loading ? (
							<div className="contacts-empty">
								<Loader2 size={18} className="animate-spin" />
								<span>Loading contacts...</span>
							</div>
						) : sortedContacts.length === 0 ? (
							<div className="contacts-empty">
								<UserRoundPlus size={18} />
								<p>No contacts saved yet.</p>
							</div>
						) : (
							sortedContacts.map((contact) => (
								<ContactRow
									key={contact.id}
									contact={contact}
									onRemove={handleRemoveContact}
									removing={removeState.processing && removeState.contactId === contact.id}
								/>
							))
						)}
					</div>
				</div>
			</div>
		</>
	);
};

export default Contacts;
