/**
 * IndexedDB-backed management for blocked account names.
 *
 * Keeps local names for blocked addresses to avoid network lookups.
 */

import { z } from 'zod';
import { secureLogger } from './secure-logger';
import { db, type AccountNameDB } from './db';

export interface BlockedAccountName {
  address: string;
  name: string;
  createdAt: number;
}

const BlockedAccountNameSchema = z.object({
  address: z.string(),
  name: z.string(),
  createdAt: z.number()
});

const mapDb = (record: AccountNameDB): BlockedAccountName => ({
  address: record.address,
  name: record.name,
  createdAt: record.createdAt
});

/**
 * Get all blocked account names from IndexedDB
 */
export async function getBlockedAccountNames(): Promise<BlockedAccountName[]> {
  try {
    const records = await db.blockedAccountNames.toArray();
    return(records.map(mapDb));
  } catch (error) {
    secureLogger.error('Failed to load blocked account names from storage', error);
    return([]);
  }
}

/**
 * Save blocked account name to IndexedDB
 */
export async function saveBlockedAccountName(address: string, name: string): Promise<void> {
  const record: BlockedAccountName = {
    address,
    name: name.trim(),
    createdAt: Date.now()
  };

  const validation = BlockedAccountNameSchema.safeParse(record);
  if (!validation.success) {
    secureLogger.error('Invalid blocked account name payload', { issues: validation.error.issues });
    throw(new Error('Invalid blocked account name input'));
  }

  try {
    await db.blockedAccountNames.put(record);
    secureLogger.debug('Saved blocked account name', { address, name: record.name });
  } catch (error) {
    secureLogger.error('Failed to save blocked account name', error);
    throw(error);
  }
}

/**
 * Get name for a specific blocked account address
 */
export async function getBlockedAccountName(address: string): Promise<string | null> {
  try {
    const record = await db.blockedAccountNames.get(address);
    return(record ? record.name : null);
  } catch (error) {
    secureLogger.error('Failed to get blocked account name', error);
    return(null);
  }
}

/**
 * Remove blocked account name from IndexedDB
 */
export async function removeBlockedAccountName(address: string): Promise<void> {
  try {
    await db.blockedAccountNames.delete(address);
    secureLogger.debug('Removed blocked account name', { address });
  } catch (error) {
    secureLogger.error('Failed to remove blocked account name', error);
    throw(error);
  }
}

