import * as KeetaNet from '@keetanetwork/keetanet-client';

import { AccountKeyAlgorithm, assertSignerAccount } from './keeta-account-types';
import { toBaseFlagNames } from './permissions-utils';
import { secureLogger } from './secure-logger';
import { safeParseJsonSimple } from './safe-json';

export interface CreateStorageAccountParams {
  client: KeetaNet.UserClient;
  name: string;
  description: string;
  metadata: string;
  permissions: string[];
}

const { Account, Permissions } = KeetaNet.lib;

const normaliseErrorMessage = (error: unknown): string => {
  if (error instanceof Error && error.message) {
    return (error.message);
  }

  if (typeof error === 'string' && error.trim().length > 0) {
    return (error);
  }

  if (error && typeof error === 'object') {
    const maybeMessage = (error as { message?: unknown }).message;
    if (typeof maybeMessage === 'string' && maybeMessage.trim().length > 0) {
      return (maybeMessage);
    }

    // Attempt to surface meaningful fields without leaking secrets
    const serialised = safeParseJsonSimple(JSON.stringify(error));
    if (serialised) {
      return (typeof serialised === 'string' ? serialised : JSON.stringify(serialised));
    }
  }

  return ('Unknown error');
};

const normaliseStorageName = (value: string): string => {
  const trimmed = (value ?? '').trim();
  if (!trimmed) {
    return ('STORAGE_ACCOUNT');
  }

  // SDK constraint: ^[A-Z_]*$ length <= 50. Mirror token override by coercing to uppercase
  // and replacing unsupported characters, while keeping a readable fallback in description.
  const upper = trimmed.toUpperCase();
  const cleaned = upper.replace(/[^A-Z_]/g, '_');
  const squashed = cleaned.replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  const limited = squashed.slice(0, 50);

  return (limited.length > 0 ? limited : 'STORAGE_ACCOUNT');
};

export async function createStorageAccount({
  client,
  name,
  description,
  metadata,
  permissions
}: CreateStorageAccountParams): Promise<string> {
  if (!client) {
    throw (new Error('A connected wallet is required to create storage accounts.'));
  }

  const signerAccount = assertSignerAccount(client.account);

  try {
    const builder = client.initBuilder();

    builder.updateAccounts({
      signer: signerAccount,
      account: signerAccount
    });

    const pendingStorage = builder.generateIdentifier(AccountKeyAlgorithm.STORAGE, {
      signer: signerAccount,
      account: signerAccount
    });

    await builder.computeBlocks();

    const storageAccountCandidate = (pendingStorage as { account?: unknown }).account ?? pendingStorage;

    if (!storageAccountCandidate) {
      throw (new Error('Unable to resolve storage account identifier.'));
    }

    const storageAddress = Account.toPublicKeyString(
      storageAccountCandidate as Parameters<typeof Account.toPublicKeyString>[0]
    );
    const resolvedStorageAccount = Account.fromPublicKeyString(storageAddress ?? '');

    const onChainName = normaliseStorageName(name);
    const infoDescription = description?.trim() || name;
    const infoMetadata = metadata?.trim() || '';

    const normalisedPermissions = toBaseFlagNames(permissions);
    const defaultPermissions = new Permissions(normalisedPermissions);

    builder.setInfo(
      {
        name: onChainName,
        description: infoDescription,
        metadata: infoMetadata,
        defaultPermission: defaultPermissions
      },
      { account: resolvedStorageAccount }
    );

    await client.publishBuilder(builder);

    return (storageAddress ?? '');
  } catch (error) {
    const message = normaliseErrorMessage(error);
    secureLogger.error('Failed to create storage account via user client', { message });

    // Check for voting conflict error
    if (message.includes('we have an existing vote for a successor') ||
      message.includes('cannot vote for this block')) {
      throw (new Error('Voting Conflict Error: The network has conflicting votes. Please try again in a few moments.'));
    }

    throw (new Error(`Failed to create storage account: ${message}`));
  }
}
