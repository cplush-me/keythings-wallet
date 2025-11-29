import type { WalletMeta } from './wallet-store';

const normaliseName = (value: string): string => value.trim().toLowerCase();

export const isWalletNameDuplicate = (wallets: WalletMeta[], candidate: string): boolean => {
  if (!candidate.trim()) {
    return(false);
  }
  const candidateName = normaliseName(candidate);
  return(wallets.some((wallet) => normaliseName(wallet.name) === candidateName));
};

export const nextAvailableName = (wallets: WalletMeta[], base = 'Keythings Wallet'): string => {
  const existingNames = new Set(wallets.map((wallet) => wallet.name));
  if (!existingNames.has(base)) {
    return(base);
  }

  let suffix = 2;
  while (existingNames.has(`${base} ${suffix}`)) {
    suffix += 1;
  }
  return(`${base} ${suffix}`);
};
