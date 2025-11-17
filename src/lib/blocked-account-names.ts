/**
 * Local storage management for blocked account names
 * 
 * Stores account names locally since they don't need to be on the blockchain.
 * Associates names with account addresses for display purposes.
 */

import { z } from 'zod';
import { secureLogger } from './secure-logger';
import { safeParseJson } from './safe-json';

export interface BlockedAccountName {
  address: string;
  name: string;
  createdAt: number;
}

const BlockedAccountNameSchema = z.object({
  address: z.string(),
  name: z.string(),
  createdAt: z.number(),
});

const BlockedAccountNamesSchema = z.array(BlockedAccountNameSchema);

const STORAGE_KEY = 'keeta-blocked-account-names';

/**
 * Get all blocked account names from local storage
 */
export function getBlockedAccountNames(): BlockedAccountName[] {
  try {
    if (typeof window === 'undefined') {
      return [];
    }

    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) {
      return [];
    }

    const result = safeParseJson(stored, BlockedAccountNamesSchema, 'BlockedAccountNames.getBlockedAccountNames');
    if (!result.success) {
      return [];
    }

    return result.data;
  } catch (error) {
    secureLogger.error('Failed to load blocked account names from storage', error);
    return [];
  }
}

/**
 * Save blocked account name to local storage
 */
export function saveBlockedAccountName(address: string, name: string): void {
  try {
    if (typeof window === 'undefined') {
      return;
    }

    const existing = getBlockedAccountNames();
    const existingIndex = existing.findIndex(item => item.address === address);
    
    const newName: BlockedAccountName = {
      address,
      name: name.trim(),
      createdAt: existingIndex >= 0 ? existing[existingIndex].createdAt : Date.now()
    };

    if (existingIndex >= 0) {
      existing[existingIndex] = newName;
    } else {
      existing.push(newName);
    }

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
    secureLogger.debug('Saved blocked account name', { address, name: name.trim() });
  } catch (error) {
    secureLogger.error('Failed to save blocked account name', error);
  }
}

/**
 * Get name for a specific blocked account address
 */
export function getBlockedAccountName(address: string): string | null {
  try {
    const names = getBlockedAccountNames();
    const found = names.find(item => item.address === address);
    return found ? found.name : null;
  } catch (error) {
    secureLogger.error('Failed to get blocked account name', error);
    return null;
  }
}

/**
 * Remove blocked account name from local storage
 */
export function removeBlockedAccountName(address: string): void {
  try {
    if (typeof window === 'undefined') {
      return;
    }

    const existing = getBlockedAccountNames();
    const filtered = existing.filter(item => item.address !== address);
    
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
    secureLogger.debug('Removed blocked account name', { address });
  } catch (error) {
    secureLogger.error('Failed to remove blocked account name', error);
  }
}
