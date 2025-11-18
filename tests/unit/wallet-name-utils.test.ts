import { describe, expect, it } from 'vitest';

import { isWalletNameDuplicate, nextAvailableName } from '~/lib/wallet-name-utils';
import type { WalletMeta } from '~/lib/wallet-store';

const sampleWallets: WalletMeta[] = [
  { id: '1', name: 'Keythings Wallet', address: 'keeta_address_1' },
  { id: '2', name: 'Keythings Wallet 2', address: 'keeta_address_2' },
  { id: '3', name: 'Personal Savings', address: 'keeta_address_3' },
];

describe('wallet-name-utils', () => {
  it('detects duplicates in a case-insensitive manner', () => {
    expect(isWalletNameDuplicate(sampleWallets, ' keythings wallet ')).toBe(true);
    expect(isWalletNameDuplicate(sampleWallets, 'PERSONAL SAVINGS')).toBe(true);
    expect(isWalletNameDuplicate(sampleWallets, 'brand new wallet')).toBe(false);
  });

  it('skips duplicate detection for blank input', () => {
    expect(isWalletNameDuplicate(sampleWallets, '   ')).toBe(false);
  });

  it('suggests the next available Keythings wallet name', () => {
    expect(nextAvailableName(sampleWallets)).toBe('Keythings Wallet 3');
  });

  it('supports alternate base names when calculating suggestions', () => {
    const customWallets: WalletMeta[] = [
      { id: 'A', name: 'Travel Wallet', address: 'keeta_travel' },
      { id: 'B', name: 'Travel Wallet 2', address: 'keeta_travel_2' },
    ];
    expect(nextAvailableName(customWallets, 'Travel Wallet')).toBe('Travel Wallet 3');
    expect(nextAvailableName(customWallets, 'Research Wallet')).toBe('Research Wallet');
  });
});
