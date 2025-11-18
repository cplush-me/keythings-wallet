import type { UserClient } from '@keetanetwork/keetanet-client';
import { SESSION_STORAGE_KEY } from '../lib/session-keys';
import type { KeetaNetworkName } from '../lib/wallet-provider';
import {
  getSessionSecretsSnapshot,
  recordSessionMismatch,
  sessionController,
} from './session-controller';
import type { SignerAccount } from '../lib/keeta-account-types';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import {
  createUserClientForSeed,
  destroyUserClient,
  type UserClientBootstrapResult,
} from '@keetanetwork/wallet-core';
import { secureLogger } from '../lib/secure-logger';

type SessionSnapshot = {
  accountAddress: string;
  network: KeetaNetworkName;
  isLocked: boolean;
};

export interface UserClientContext {
  client: UserClient;
  account: SignerAccount;
  accountAddress: string;
  network: KeetaNetworkName;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const resolveNetwork = (value: unknown): KeetaNetworkName => {
  return value === 'main' ? 'main' : 'test';
};

const readSessionSnapshot = async (): Promise<SessionSnapshot | null> => {
  try {
    const result = await chrome.storage.local.get([SESSION_STORAGE_KEY]);
    const rawSession = (result as Record<string, unknown>)[SESSION_STORAGE_KEY];

    if (!isRecord(rawSession)) {
      return null;
    }

    const accountAddress = normalizeAccountPublicKey(rawSession.account);
    if (!accountAddress) {
      return null;
    }

    const isLocked = Boolean(rawSession.isLocked);
    const network = resolveNetwork(rawSession.network);

    return { accountAddress, network, isLocked } satisfies SessionSnapshot;
  } catch (error) {
    secureLogger.warn('[KeetaWallet] Unable to read session snapshot:', error);
    return null;
  }
};

const createSessionKey = (session: SessionSnapshot): string =>
  `${session.accountAddress}:${session.network}:${session.isLocked ? 'locked' : 'unlocked'}`;

const buildContext = async (session: SessionSnapshot): Promise<UserClientContext> => {
  if (session.isLocked) {
    throw new Error('Wallet is locked');
  }

  const sessionState = await sessionController.getState();
  const secrets = getSessionSecretsSnapshot();

  if (!sessionState.hasMnemonic && !sessionState.hasUnlockedSeed) {
    throw new Error('Session expired. Please re-login to continue');
  }

  const unlockedSeed = secrets.unlockedSeed ? new Uint8Array(secrets.unlockedSeed) : null;
  
  // CRITICAL: Fail fast if mnemonic is missing when it should exist
  // This prevents using incorrectly-derived unlockedSeed
  if (!secrets.mnemonic && unlockedSeed) {
    if (sessionState.hasMnemonic) {
      // Session had mnemonic but lost it - corruption detected
      secureLogger.error('[UserClientRegistry] Session mnemonic lost - failing fast to prevent wrong key derivation');
      throw new Error('Session expired. Please re-login to continue');
    }
    // Only allow unlockedSeed for hex-only wallets (no mnemonic expected)
  }

  const seedInput = secrets.mnemonic ?? unlockedSeed;

  if (!seedInput) {
    throw new Error('Session expired. Please re-login to continue');
  }

  try {
    const bootstrap: UserClientBootstrapResult = await createUserClientForSeed(
      session.network,
      seedInput,
      { expectedAccountAddress: session.accountAddress },
    );

    const derivedAddress = normalizeAccountPublicKey(bootstrap.account);
    if (derivedAddress && derivedAddress !== session.accountAddress) {
      secureLogger.error('[KeetaWallet] Session address mismatch during client reconstruction');
      await recordSessionMismatch('account-mismatch');
      throw new Error('Session account mismatch detected. Wallet has been locked.');
    }

    return {
      client: bootstrap.client,
      account: bootstrap.account as SignerAccount,
      accountAddress: bootstrap.accountAddress,
      network: resolveNetwork(bootstrap.network),
    } satisfies UserClientContext;
  } finally {
    if (unlockedSeed) {
      unlockedSeed.fill(0);
    }
  }
};

class UserClientRegistry {
  private cache: { key: string; context: UserClientContext } | null = null;

  async getActiveClient(): Promise<UserClientContext> {
    const session = await readSessionSnapshot();
    if (!session || session.isLocked) {
      this.invalidate();
      throw new Error('Wallet session is locked or unavailable');
    }

    const key = createSessionKey(session);

    if (this.cache && this.cache.key === key && !this.cache.context.client.destroyed) {
      return this.cache.context;
    }

    this.invalidate();
    const context = await buildContext(session);
    this.cache = { key, context };
    return context;
  }

  invalidate(): void {
    if (!this.cache) {
      return;
    }

    try {
      const { client } = this.cache.context;
      void destroyUserClient(client);
    } catch {
      // Ignore cleanup errors.
    } finally {
      this.cache = null;
    }
  }
}

export const userClientRegistry = new UserClientRegistry();
