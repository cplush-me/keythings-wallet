import {
  Account,
  accountFromSeed,
  deriveAccountPublicKeys,
  hexStringToBytes,
  normaliseBalances,
  seedBytesToString,
  seedToBytes,
  type GenericAccount,
  type TokenAddress
} from '@keetanetwork/wallet-core';

const { AccountKeyAlgorithm } = Account;

const isTokenAddress = (account: GenericAccount): account is TokenAddress =>
  account.keyType === AccountKeyAlgorithm.TOKEN;

export const isTokenPublicKeyString = (value: unknown): value is TokenAddress => {
  if (typeof value !== 'string') {
    return(false);
  }

  try {
    const account = Account.fromPublicKeyString(value);
    return(isTokenAddress(account));
  } catch {
    return(false);
  }
};

export function assertTokenPublicKeyString(value: string): TokenAddress {
  try {
    const account = Account.fromPublicKeyString(value);
    if (!isTokenAddress(account)) {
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


