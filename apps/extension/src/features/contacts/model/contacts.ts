import { Schema, Either } from 'effect';
import { NETWORK_ICONS } from '~/lib/network-icons';
import { secureLogger } from '~/lib/secure-logger';
import { generateSecureIdentifier } from '~/lib/secure-random';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';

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

export const getContactNetworkIconUrl = (network?: ContactRecord['network']): string => {
	if (network === 'base') { return (NETWORK_ICONS.base); }
	if (network === 'ethereum') { return (NETWORK_ICONS.ethereum); }
	return (NETWORK_ICONS.keeta);
};

// Legacy v1 key (global contacts - for migration only)
const CONTACTS_KEY_V1 = 'keeta.contacts.v1';

/**
 * Normalize an account address for use as a storage key part.
 * Returns lowercase trimmed address without 0x prefix.
 */
const normalizeAccountAddress = (accountAddress: string): string => {
	const normalized = normalizeAccountPublicKey(accountAddress);
	if (!normalized) {
		// Fallback: just lowercase and trim
		return (accountAddress.trim().toLowerCase());
	}
	return (normalized.toLowerCase());
};

// New v2 key format (per-account contacts)
const getContactsKeyV2 = (accountAddress: string): string => {
	const normalized = normalizeAccountAddress(accountAddress);
	return (`keeta.contacts.v2.${normalized}`);
};

type StoredContactsShape = {
	[key: string]: unknown;
};

const isChromeStorageAvailable = (): chrome.storage.LocalStorageArea | null => {
	const storageObj = typeof chrome !== 'undefined' ? chrome.storage : undefined;
	if (!storageObj?.local) {
		return (null);
	}
	return (storageObj.local);
};

const ContactRecordSchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	address: Schema.String,
	note: Schema.optional(Schema.String),
	network: Schema.optional(Schema.Union(Schema.Literal('keeta'), Schema.Literal('base'), Schema.Literal('ethereum'))),
	createdAt: Schema.optional(Schema.String),
	updatedAt: Schema.optional(Schema.String)
});

const normaliseContact = (candidate: unknown): ContactRecord | null => {
	if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
		return (null);
	}

	const validation = Schema.validateEither(ContactRecordSchema)(candidate);
	if (Either.isLeft(validation)) {
		return (null);
	}

	const record = validation.right;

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

/**
 * Read contacts from legacy v1 storage (global contacts).
 * Used for migration purposes only.
 */
const readContactsV1 = async (): Promise<ContactRecord[]> => {
	const storage = isChromeStorageAvailable();
	if (!storage) {
		return ([]);
	}

	try {
		const data = await storage.get<StoredContactsShape>(CONTACTS_KEY_V1);
		const rawList = data[CONTACTS_KEY_V1];
		if (!Array.isArray(rawList)) {
			return ([]);
		}

		return (rawList
			.map((entry) => normaliseContact(entry))
			.filter((entry): entry is ContactRecord => entry !== null));
	} catch (error) {
		secureLogger.warn('Failed to read legacy v1 contacts from storage', error);
		return ([]);
	}
};

/**
 * Read contacts for a specific account (v2 format).
 */
const readContactsV2 = async (accountAddress: string): Promise<ContactRecord[]> => {
	const storage = isChromeStorageAvailable();
	if (!storage) {
		return ([]);
	}

	const key = getContactsKeyV2(accountAddress);
	try {
		const data = await storage.get<StoredContactsShape>(key);
		const rawList = data[key];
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

/**
 * Save contacts for a specific account.
 */
const saveContacts = async (accountAddress: string, contacts: ContactRecord[]): Promise<void> => {
	const storage = isChromeStorageAvailable();
	if (!storage) {
		return;
	}

	const key = getContactsKeyV2(accountAddress);
	try {
		await storage.set({ [key]: contacts });
	} catch (error) {
		secureLogger.warn('Failed to persist contacts to storage', error);
		throw (error);
	}
};

/**
 * Migrate v1 contacts to v2 for a specific account if needed.
 * Only migrates if the v2 key is empty and v1 has contacts.
 */
const migrateV1ToV2IfNeeded = async (accountAddress: string): Promise<void> => {
	const storage = isChromeStorageAvailable();
	if (!storage) {
		return;
	}

	const key = getContactsKeyV2(accountAddress);

	// Check if v2 already has contacts for this account
	const v2Contacts = await readContactsV2(accountAddress);
	if (v2Contacts.length > 0) {
		// Already has v2 contacts, no migration needed
		return;
	}

	// Read v1 contacts
	const v1Contacts = await readContactsV1();
	if (v1Contacts.length === 0) {
		// No v1 contacts to migrate
		return;
	}

	// Migrate v1 contacts to this account's v2 storage
	try {
		await storage.set({ [key]: v1Contacts });
		secureLogger.debug(`Migrated ${v1Contacts.length} contacts from v1 to account ${accountAddress.slice(0, 8)}...`);
	} catch (error) {
		secureLogger.warn('Failed to migrate v1 contacts to v2', error);
	}
};

/**
 * Get all contacts for a specific account.
 * Automatically migrates from v1 format if needed.
 */
export const getContacts = async (accountAddress: string): Promise<ContactRecord[]> => {
	// Attempt migration from v1 if this account has no contacts yet
	await migrateV1ToV2IfNeeded(accountAddress);
	return (await readContactsV2(accountAddress));
};

/**
 * Add a new contact for a specific account.
 */
export const addContact = async (
	accountAddress: string,
	input: {
		name: string;
		address: string;
		note?: string;
		network?: ContactNetwork;
	}
): Promise<ContactRecord> => {
	const contacts = await readContactsV2(accountAddress);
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
	await saveContacts(accountAddress, contacts);
	return (contact);
};

/**
 * Update an existing contact for a specific account.
 */
export const updateContact = async (
	accountAddress: string,
	id: string,
	updates: Partial<Pick<ContactRecord, 'name' | 'address' | 'note' | 'network'>>
): Promise<ContactRecord | null> => {
	const contacts = await readContactsV2(accountAddress);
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
	await saveContacts(accountAddress, contacts);
	return (next);
};

/**
 * Remove a contact for a specific account.
 */
export const removeContact = async (accountAddress: string, id: string): Promise<boolean> => {
	const contacts = await readContactsV2(accountAddress);
	const next = contacts.filter((contact) => contact.id !== id);
	if (next.length === contacts.length) {
		return (false);
	}
	await saveContacts(accountAddress, next);
	return (true);
};
