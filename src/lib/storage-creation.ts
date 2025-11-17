import * as KeetaNet from '@keetanetwork/keetanet-client';

import { AccountKeyAlgorithm, assertSignerAccount } from './keeta-account-types';
import { toBaseFlagNames } from './permissions-utils';
import { secureLogger } from './secure-logger';

export interface CreateStorageAccountParams {
  client: KeetaNet.UserClient;
  name: string;
  description: string;
  metadata: string;
  permissions: string[];
}

const { Account, Permissions } = KeetaNet.lib;

export async function createStorageAccount({
  client,
  name,
  description,
  metadata,
  permissions,
}: CreateStorageAccountParams): Promise<string> {
  if (!client) {
    throw new Error('A connected wallet is required to create storage accounts.');
  }

  const signerAccount = assertSignerAccount(client.account);

  try {
    const builder = client.initBuilder();

    builder.updateAccounts({
      signer: signerAccount,
      account: signerAccount,
    });

    const pendingStorage = builder.generateIdentifier(AccountKeyAlgorithm.STORAGE, {
      signer: signerAccount,
      account: signerAccount,
    });

    await builder.computeBlocks();

    const storageAccountCandidate = (pendingStorage as { account?: unknown }).account ?? pendingStorage;

    if (!storageAccountCandidate) {
      throw new Error('Unable to resolve storage account identifier.');
    }

    const storageAddress = Account.toPublicKeyString(
      storageAccountCandidate as Parameters<typeof Account.toPublicKeyString>[0],
    );
    const resolvedStorageAccount = Account.fromPublicKeyString(storageAddress || '');

    const normalisedPermissions = toBaseFlagNames(permissions);
    const defaultPermissions = new Permissions(normalisedPermissions);

    builder.setInfo(
      {
        name,
        description,
        metadata,
        defaultPermission: defaultPermissions,
      },
      { account: resolvedStorageAccount },
    );

    await client.publishBuilder(builder);

    return storageAddress || '';
  } catch (error) {
    secureLogger.error('Failed to create storage account via user client', error);
    
    // Check for voting conflict error
    if (error instanceof Error && error.message && 
        (error.message.includes('we have an existing vote for a successor') || 
         error.message.includes('cannot vote for this block'))) {
      throw new Error('Voting Conflict Error: The network has conflicting votes. Please try again in a few moments.');
    }
    
    if (error instanceof Error) {
      throw new Error(`Failed to create storage account: ${error.message}`);
    }
    throw new Error('Failed to create storage account due to an unexpected error.');
  }
}

