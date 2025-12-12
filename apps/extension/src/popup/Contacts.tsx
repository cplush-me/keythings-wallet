import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Loader2, Plus, Trash2, UserRoundPlus } from 'lucide-react';
import { Button } from '~/components/shadcn';
import { PopupPageHeader } from './components/PopupPageHeader';
import './components/contacts-row.css';
import { getContacts, removeContact, type ContactRecord } from '~/lib/contacts';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { secureLogger } from '~/lib/secure-logger';

const short = (value: string): string => (value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value);

const KEETA_NETWORK_ICON_URL = new URL('../../../../icons/keeta-logo.jpg', import.meta.url).href;
const BASE_NETWORK_ICON_URL = new URL('../../../../icons/base-network-logo.png', import.meta.url).href;
const ETHEREUM_NETWORK_ICON_URL = new URL('../../../../icons/ethereum-logo.png', import.meta.url).href;

const getContactNetworkIconUrl = (network?: ContactRecord['network']): string => {
	if (network === 'base') return BASE_NETWORK_ICON_URL;
	if (network === 'ethereum') return ETHEREUM_NETWORK_ICON_URL;
	return KEETA_NETWORK_ICON_URL;
};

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

	return (
		<div className="contacts-row">
			<div className="contacts-row-avatar" aria-hidden="true">
				<UserRoundPlus size={18} />
				<div className="contacts-row-avatar-indicator">
					<img
						src={getContactNetworkIconUrl(contact.network)}
						alt=""
						className="contacts-row-avatar-indicator-image"
					/>
				</div>
			</div>
			<div className="contacts-row-info">
				<div className="contacts-row-name">{contact.name}</div>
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
		setLoading(true);
		try {
			const list = await getContacts();
			setContacts(list);
		} catch (error) {
			secureLogger.warn('Unable to load contacts', error);
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void loadContacts();
	}, [loadContacts]);



	const handleRemoveContact = async (contact: ContactRecord) => {
		if (removeState.processing) {
			return;
		}
		setRemoveState({ contactId: contact.id, processing: true });
		try {
			await removeContact(contact.id);
			await loadContacts();
		} catch (error) {
			secureLogger.error('Failed to remove contact', error);
		} finally {
			setRemoveState({ contactId: null, processing: false });
		}
	};

	return (
		<div className="contacts-page">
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
						variant="surface"
						size="compact"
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
		</div>
	);
};

export default Contacts;
