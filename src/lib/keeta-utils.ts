import {
  Account,
  accountFromSeed,
  deriveAccountPublicKeys,
  hexStringToBytes,
  normaliseBalances,
  seedBytesToString,
  seedToBytes,
  type GenericAccount,
  type TokenAccount
} from '@keetanetwork/wallet-core';

const { AccountKeyAlgorithm } = Account;

type TokenAddress = TokenAccount;

const isTokenAccount = (account: GenericAccount): account is TokenAccount =>
  account.keyType === AccountKeyAlgorithm.TOKEN;

export const isTokenPublicKeyString = (value: unknown): value is TokenAddress => {
  if (typeof value !== 'string') {
    return(false);
  }

  try {
    const account = Account.fromPublicKeyString(value);
    return(isTokenAccount(account));
  } catch {
    return(false);
  }
};

export function assertTokenPublicKeyString(value: string): TokenAddress {
  try {
    const account = Account.fromPublicKeyString(value);
    if (!isTokenAccount(account)) {
      throw(new Error('Invalid token public key string'));
    }
    return(account);
  } catch {
    throw(new Error('Invalid token public key string'));
  }
}

export { accountFromSeed, deriveAccountPublicKeys, hexStringToBytes, normaliseBalances, seedBytesToString, seedToBytes };

export function normaliseMnemonic(input: string): string {
  return(input.trim().toLowerCase().replace(/\s+/g, ' '));
}

export function normaliseSeedString(input: string): string {
  const bytes = hexStringToBytes(input);
  return(seedBytesToString(bytes));
}


