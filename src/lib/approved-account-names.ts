/**
 * Local storage management for approved account names
 * 
 * Stores account names locally since they don't need to be on the blockchain.
 * Associates names with account addresses for display purposes.
 */

import { z } from 'zod';
import { secureLogger } from './secure-logger';
import { safeParseJson } from './safe-json';

export interface ApprovedAccountName {
  address: string;
  name: string;
  createdAt: number;
}

const ApprovedAccountNameSchema = z.object({
  address: z.string(),
  name: z.string(),
  createdAt: z.number(),
});

const ApprovedAccountNamesSchema = z.array(ApprovedAccountNameSchema);

const STORAGE_KEY = 'keeta-approved-account-names';

/**
 * Get all approved account names from local storage
 */
export function getApprovedAccountNames(): ApprovedAccountName[] {
  try {
    if (typeof window === 'undefined') {
      return [];
    }

    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) {
      return [];
    }

    const result = safeParseJson(stored, ApprovedAccountNamesSchema, 'ApprovedAccountNames.getApprovedAccountNames');
    if (!result.success) {
      return [];
    }

    return result.data;
  } catch (error) {
    secureLogger.error('Failed to load approved account names from storage', error);
    return [];
  }
}

/**
 * Save approved account name to local storage
 */
export function saveApprovedAccountName(address: string, name: string): void {
  try {
    if (typeof window === 'undefined') {
      return;
    }

    const existing = getApprovedAccountNames();
    const existingIndex = existing.findIndex(item => item.address === address);
    
    const newName: ApprovedAccountName = {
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
    secureLogger.debug('Saved approved account name', { address, name: name.trim() });
  } catch (error) {
    secureLogger.error('Failed to save approved account name', error);
  }
}

/**
 * Get name for a specific approved account address
 */
export function getApprovedAccountName(address: string): string | null {
  try {
    const names = getApprovedAccountNames();
    const found = names.find(item => item.address === address);
    return found ? found.name : null;
  } catch (error) {
    secureLogger.error('Failed to get approved account name', error);
    return null;
  }
}

/**
 * Remove approved account name from local storage
 */
export function removeApprovedAccountName(address: string): void {
  try {
    if (typeof window === 'undefined') {
      return;
    }

    const existing = getApprovedAccountNames();
    const filtered = existing.filter(item => item.address !== address);
    
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
    secureLogger.debug('Removed approved account name', { address });
  } catch (error) {
    secureLogger.error('Failed to remove approved account name', error);
  }
}
