import { z } from 'zod';
import { secureLogger } from './secure-logger';
import { generateSecureIdentifier } from './secure-random';
export type ContactNetwork = 'keeta' | 'base' | 'ethereum';

export type ContactRecord = {
	id: string;
	name: string;
	address: string;
	note?: string;
	network?: ContactNetwork;
	createdAt: string;
	updatedAt?: string;
};

const KEETA_NETWORK_ICON_URL = new URL('../../../../icons/keeta-logo.jpg', import.meta.url).href;
const BASE_NETWORK_ICON_URL = new URL('../../../../icons/base-network-logo.png', import.meta.url).href;
const ETHEREUM_NETWORK_ICON_URL = new URL('../../../../icons/ethereum-logo.png', import.meta.url).href;

export const getContactNetworkIconUrl = (network?: ContactRecord['network']): string => {
	if (network === 'base') {return (BASE_NETWORK_ICON_URL);}
	if (network === 'ethereum') {return (ETHEREUM_NETWORK_ICON_URL);}
	return (KEETA_NETWORK_ICON_URL);
};

const CONTACTS_KEY = 'keeta.contacts.v1';

type StoredContactsShape = {
	[CONTACTS_KEY]?: unknown;
};

const isChromeStorageAvailable = (): chrome.storage.LocalStorageArea | null => {
	const storageObj = typeof chrome !== 'undefined' ? chrome.storage : undefined;
	if (!storageObj?.local) {
		return (null);
	}
	return (storageObj.local);
};

const ContactRecordSchema = z.object({
	id: z.string(),
	name: z.string(),
	address: z.string(),
	note: z.string().optional(),
	network: z.enum(['keeta', 'base', 'ethereum']).optional(),
	createdAt: z.string().optional(),
	updatedAt: z.string().optional()
});

const normaliseContact = (candidate: unknown): ContactRecord | null => {
	if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
		return (null);
	}

	const validation = ContactRecordSchema.safeParse(candidate);
	if (!validation.success) {
		return (null);
	}

	const record = validation.data;

	const note = record.note && record.note.trim().length > 0 ? record.note.trim() : undefined;
	const createdAt = record.createdAt ?? new Date().toISOString();
	const updatedAt = record.updatedAt;
	const rawNetwork = record.network;
	const network: ContactNetwork | undefined =
		rawNetwork === 'keeta' || rawNetwork === 'base' || rawNetwork === 'ethereum' ? rawNetwork : 'keeta';

	return ({
		id: record.id,
		name: record.name.trim(),
		address: record.address.trim(),
		note,
		network,
		createdAt,
		updatedAt
	});
};

const generateContactId = (): string => {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return (crypto.randomUUID());
	}

	return (generateSecureIdentifier('contact', 12));
};

const readContactsRaw = async (): Promise<ContactRecord[]> => {
	const storage = isChromeStorageAvailable();
	if (!storage) {
		return ([]);
	}

	try {
		const data = await storage.get<StoredContactsShape>(CONTACTS_KEY);
		const rawList = Array.isArray(data[CONTACTS_KEY]) ? data[CONTACTS_KEY] : [];
		if (!Array.isArray(rawList)) {
			return ([]);
		}

		return (rawList
			.map((entry) => normaliseContact(entry))
			.filter((entry): entry is ContactRecord => entry !== null));
	} catch (error) {
		secureLogger.warn('Failed to read contacts from storage', error);
		return ([]);
	}
};

const saveContacts = async (contacts: ContactRecord[]): Promise<void> => {
	const storage = isChromeStorageAvailable();
	if (!storage) {
		return;
	}

	try {
		await storage.set({ [CONTACTS_KEY]: contacts });
	} catch (error) {
		secureLogger.warn('Failed to persist contacts to storage', error);
		throw (error);
	}
};

export const getContacts = async (): Promise<ContactRecord[]> => await readContactsRaw();

export const addContact = async (input: {
	name: string;
	address: string;
	note?: string;
	network?: ContactNetwork;
}): Promise<ContactRecord> => {
	const contacts = await readContactsRaw();
	const now = new Date().toISOString();
	const rawNote = input.note?.trim();
	const normalisedNote = rawNote && rawNote.length > 0 ? rawNote : undefined;
	const contact: ContactRecord = {
		id: generateContactId(),
		name: input.name.trim(),
		address: input.address.trim(),
		note: normalisedNote,
		network: input.network ?? 'keeta',
		createdAt: now,
		updatedAt: now
	};
	contacts.push(contact);
	await saveContacts(contacts);
	return (contact);
};

export const updateContact = async (
	id: string,
	updates: Partial<Pick<ContactRecord, 'name' | 'address' | 'note' | 'network'>>
): Promise<ContactRecord | null> => {
	const contacts = await readContactsRaw();
	const index = contacts.findIndex((contact) => contact.id === id);
	if (index === -1) {
		return (null);
	}
	const existing = contacts[index];
	const next: ContactRecord = {
		...existing,
		...('name' in updates && updates.name ? { name: updates.name.trim() } : {}),
		...('address' in updates && updates.address ? { address: updates.address.trim() } : {}),
		...('note' in updates
			? {
				note: (() => {
					const raw = updates.note;
					if (typeof raw !== 'string') { return (undefined); }
					const trimmed = raw.trim();
					return (trimmed.length > 0 ? trimmed : undefined);
				})()
			}
			: {}),
		...('network' in updates && updates.network
			? { network: updates.network }
			: {}),
		updatedAt: new Date().toISOString()
	};
	contacts[index] = next;
	await saveContacts(contacts);
	return (next);
};

export const removeContact = async (id: string): Promise<boolean> => {
	const contacts = await readContactsRaw();
	const next = contacts.filter((contact) => contact.id !== id);
	if (next.length === contacts.length) {
		return (false);
	}
	await saveContacts(next);
	return (true);
};
