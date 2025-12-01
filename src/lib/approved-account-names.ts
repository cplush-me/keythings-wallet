/**
 * Local storage management for approved account names
 *
 * Stores account names locally since they don't need to be on the blockchain.
 * Associates names with account addresses for display purposes.
 */

import { z } from 'zod';
import { secureLogger } from './secure-logger';
import { db, type AccountNameDB } from './db';

export interface ApprovedAccountName {
  address: string;
  name: string;
  createdAt: number;
}

const ApprovedAccountNameSchema = z.object({
  address: z.string(),
  name: z.string(),
  createdAt: z.number()
});

const mapDb = (record: AccountNameDB): ApprovedAccountName => ({
  address: record.address,
  name: record.name,
  createdAt: record.createdAt
});

/**
 * Get all approved account names from IndexedDB
 */
export async function getApprovedAccountNames(): Promise<ApprovedAccountName[]> {
  try {
    const records = await db.approvedAccountNames.toArray();
    return(records.map(mapDb));
  } catch (error) {
    secureLogger.error('Failed to load approved account names from storage', error);
    return([]);
  }
}

/**
 * Save approved account name to IndexedDB
 */
export async function saveApprovedAccountName(address: string, name: string): Promise<void> {
  const record: ApprovedAccountName = {
    address,
    name: name.trim(),
    createdAt: Date.now()
  };

  const validation = ApprovedAccountNameSchema.safeParse(record);
  if (!validation.success) {
    secureLogger.error('Invalid approved account name payload', { issues: validation.error.issues });
    throw(new Error('Invalid approved account name input'));
  }

  try {
    await db.approvedAccountNames.put(record);
    secureLogger.debug('Saved approved account name', { address, name: record.name });
  } catch (error) {
    secureLogger.error('Failed to save approved account name', error);
    throw(error);
  }
}

/**
 * Get name for a specific approved account address
 */
export async function getApprovedAccountName(address: string): Promise<string | null> {
  try {
    const record = await db.approvedAccountNames.get(address);
    return(record ? record.name : null);
  } catch (error) {
    secureLogger.error('Failed to get approved account name', error);
    return(null);
  }
}

/**
 * Remove approved account name from IndexedDB
 */
export async function removeApprovedAccountName(address: string): Promise<void> {
  try {
    await db.approvedAccountNames.delete(address);
    secureLogger.debug('Removed approved account name', { address });
  } catch (error) {
    secureLogger.error('Failed to remove approved account name', error);
    throw(error);
  }
}

