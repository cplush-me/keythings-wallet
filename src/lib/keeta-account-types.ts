import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { GenericAccount, NonIdentifierAccount, TokenAccount } from '@keetanetwork/wallet-core';

type SignerAccount = NonIdentifierAccount;

const isSignerAccount = (account: GenericAccount | null | undefined): account is SignerAccount =>
  Boolean(account && !account.isIdentifier() && account.hasPrivateKey);

const assertSignerAccount = (account: GenericAccount | null | undefined): SignerAccount => {
  if (!account) {
    throw new Error('Signer account is required');
  }

  if (account.isIdentifier()) {
    throw new Error('Unsupported account type for signing operations');
  }

  return account.assertAccount() as SignerAccount;
};

const { Account } = KeetaNet.lib;
const { AccountKeyAlgorithm } = Account;

export type { GenericAccount, SignerAccount, TokenAccount };
export { AccountKeyAlgorithm, assertSignerAccount, isSignerAccount };
