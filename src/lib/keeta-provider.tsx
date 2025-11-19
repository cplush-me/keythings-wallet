import React, { createContext, useContext, useEffect, useState, useCallback, useRef, useMemo } from 'react';
import type { ReactNode } from 'react';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { UserClient } from '@keetanetwork/keetanet-client';
import { useStore } from 'zustand';
import { assertSignerAccount } from './keeta-account-types';
import {
  accountFromSeed,
  deriveAccountPublicKeys,
  fetchHistoryPage,
  hexStringToBytes,
  seedBytesToString,
  seedToBytes,
  recoverFromVotingConflict,
  type HistoryPageOptions as SdkHistoryPageOptions,
  type HistoryPageResult as SdkHistoryPageResult,
  type HistoryRecord as SdkHistoryRecord,
  type GenericAccount,
  type NonIdentifierAccount,
  type TokenAccount,
} from '@keetanetwork/wallet-core';
import { normaliseSeedString, normaliseBalances } from './keeta-utils';
import { extractDecimalsAndFieldTypeFromMetadata, getTokenDisplayName, getTokenTicker } from './keeta-amount-utils';
import { sessionManager } from './session-manager';
import { loadWallets, getActiveId, type WalletMeta } from './wallet-store';
import { mapNetworkToSDK } from './network-utils';
import { secureLogger } from './secure-logger';
import { invalidateCachedNetworkFee } from './network-fee-cache';
import { createKeetaStore, type KeetaStore } from './keeta-store';
import type { KeetaStoreState } from './keeta-store';

export type TokenMetadata = {
  decimals: number;
  fieldType: 'decimalPlaces' | 'decimals';
  name: string;
  ticker: string;
  fullMetadata?: string;
};

export interface RawBalanceRecord extends Record<string, unknown> {
  balance?: unknown;
  amount?: unknown;
  token?: unknown;
  metadata?: unknown;
}

type AccountInstance = NonIdentifierAccount;

export interface NormalizedBalance {
  token: string;
  balance: bigint;
  tokenAccount?: GenericAccount;
  metadata?: string;
  raw: RawBalanceRecord;
}

export type HistoryRecord = SdkHistoryRecord;
export type HistoryPageOptions = SdkHistoryPageOptions;
export type HistoryPageResult = SdkHistoryPageResult;


const hasAllBalances = (
  candidate: UserClient,
): candidate is UserClient & { allBalances: () => unknown } =>
  typeof (candidate as unknown as Record<string, unknown>).allBalances === 'function';

const isGenericAccountInstance = (value: unknown): value is GenericAccount =>
  KeetaNet.lib.Account.isInstance?.(value) ?? false;

const mapHistoryToNormalizedBalances = (records: HistoryRecord[]): NormalizedBalance[] => {
  const normalized: NormalizedBalance[] = [];

  records.forEach((record) => {
    const data = record as Record<string, unknown>;
    const { token, balance, raw } = data;

    if (typeof token !== 'string' || typeof balance !== 'bigint' || typeof raw !== 'object' || raw === null) {
      return;
    }

    const metadata = typeof data.metadata === 'string' ? data.metadata : undefined;
    const tokenAccount = isGenericAccountInstance(data.tokenAccount) ? data.tokenAccount : undefined;

    normalized.push({
      token,
      balance,
      tokenAccount,
      metadata,
      raw: raw as RawBalanceRecord,
    });
  });

  return normalized;
};

// Map internal network values to KeetaNet SDK expected values
type KeetaActions = {
  setNetwork: (net: 'test' | 'main') => Promise<void>;
  connect: (seed?: string | Uint8Array, options?: { walletId?: string | null }) => Promise<void>;
  disconnect: () => void;
  deriveAccounts: (count?: number, startIndex?: number) => Promise<string[]>;
  getBalance: () => Promise<bigint | null>;
  allBalances?: () => Promise<NormalizedBalance[]>;
  history?: (options?: HistoryPageOptions) => Promise<HistoryPageResult>;
  sendTokens?: (
    to: string | GenericAccount,
    amount: bigint | number,
    token?: string | TokenAccount,
    memo?: string,
    externalData?: string
  ) => Promise<unknown>;
  getTokenMetadata?: (tokenAddress: string) => Promise<TokenMetadata | null>;
  isSessionActive: () => boolean;
  lockSession: () => void;
  unlockSession: (
    password: string,
  ) => Promise<{ success: boolean; error: string; remainingAttempts?: number }>;
  recoverFromVotingConflict?: () => Promise<void>;
};

export type KeetaView = KeetaStoreState & KeetaActions;

type KeetaContextValue = {
  store: KeetaStore;
  actions: KeetaActions;
};

const KeetaContext = createContext<KeetaContextValue | undefined>(undefined);

export const KeetaProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const storeRef = useRef<KeetaStore | undefined>(undefined);
  if (!storeRef.current) {
    storeRef.current = createKeetaStore();
  }

  const store = storeRef.current;

  // Use refs to access current state without causing re-renders
  const clientRef = useRef<UserClient | null>(store.getState().client);
  const accountRef = useRef<AccountInstance | null>(store.getState().account);
  const [seedBytes, setSeedBytesState] = useState<Uint8Array | null>(null);
  const networkRef = useRef<'test' | 'main'>(store.getState().network);
  const tokenInfoCache = useRef<Record<string, TokenMetadata>>({});

  const setClient = useCallback(
    (value: UserClient | null) => {
      clientRef.current = value;
      store.setState({ client: value });
    },
    [store],
  );

  const setAccount = useCallback(
    (value: AccountInstance | null) => {
      accountRef.current = value;
      store.setState({ account: value });
    },
    [store],
  );

  const setNetworkState = useCallback(
    (value: 'test' | 'main') => {
      networkRef.current = value;
      store.setState({ network: value });
    },
    [store],
  );

  const setLoading = useCallback(
    (value: boolean) => {
      store.setState({ loading: value });
    },
    [store],
  );

  const setIsSessionLocked = useCallback(
    (value: boolean) => {
      store.setState({ isSessionLocked: value });
    },
    [store],
  );

  const setIsConnected = useCallback(
    (value: boolean) => {
      store.setState({ isConnected: value });
    },
    [store],
  );

  const setActiveWallet = useCallback(
    (value: WalletMeta | null) => {
      store.setState({ activeWallet: value });
    },
    [store],
  );

  const setIsSessionInitialized = useCallback(
    (value: boolean) => {
      store.setState({ isSessionInitialized: value });
    },
    [store],
  );

  const seedBytesRef = useRef<Uint8Array | null>(null);

  const replaceSeedBytes = useCallback((next: Uint8Array | null) => {
    if (seedBytesRef.current) {
      seedBytesRef.current.fill(0);
    }

    const normalised = next ? new Uint8Array(next) : null;
    seedBytesRef.current = normalised;
    setSeedBytesState(normalised);
  }, []);

  useEffect(() => {
    return () => {
      if (seedBytesRef.current) {
        seedBytesRef.current.fill(0);
        seedBytesRef.current = null;
      }
    };
  }, []);

  const refreshActiveWalletMeta = useCallback(
    async (): Promise<{ activeWallet: WalletMeta | null; hasStoredWallets: boolean }> => {
      try {
        const [wallets, storedActiveId] = await Promise.all([loadWallets(), getActiveId()]);
        const sessionWalletId = sessionManager.getSessionData()?.walletId ?? null;
        const targetId = sessionWalletId ?? storedActiveId;

        if (!targetId) {
          setActiveWallet(null);
          return { activeWallet: null, hasStoredWallets: wallets.length > 0 };
        }

        const wallet = wallets.find((entry) => entry.id === targetId) ?? null;
        setActiveWallet(wallet ?? null);
        return { activeWallet: wallet ?? null, hasStoredWallets: wallets.length > 0 };
      } catch (error) {
        secureLogger.warn('Failed to refresh active wallet metadata:', error);
        setActiveWallet(null);
        return { activeWallet: null, hasStoredWallets: false };
      }
    },
    [setActiveWallet],
  );

  useEffect(() => {
    let cancelled = false;

    const restoreSession = async () => {
      try {
        await sessionManager.waitForInitialLoad();
        if (cancelled) {
          return;
        }

        const sessionData = sessionManager.getSessionData();

        if (!sessionData) {
          if (cancelled) {
            return;
          }
          setAccount(null);
          setClient(null);
          replaceSeedBytes(null);
          setIsSessionLocked(false);
          setIsConnected(false);
          await refreshActiveWalletMeta();
          return;
        }

        if (sessionManager.isSessionActive()) {
          const { mnemonic, unlockedSeed } = await sessionManager.getSessionSecrets();

          try {
            let acc: AccountInstance | null = null;

            if (mnemonic) {
              acc = await accountFromSeed(mnemonic, 0);
            } else if (unlockedSeed) {
              // CRITICAL: Fail fast if mnemonic is missing when it should exist
              // This prevents using incorrectly-derived unlockedSeed
              const sessionState = sessionManager.getState();
              if (sessionState.hasMnemonic) {
                // Session had mnemonic but lost it - corruption detected
                secureLogger.error('[KeetaProvider] Session mnemonic lost - forcing re-login');
                sessionManager.clearSession();
                setAccount(null);
                setClient(null);
                replaceSeedBytes(null);
                setIsSessionLocked(true);
                setIsConnected(false);
                throw new Error('Session expired. Please re-login');
              }
              // Only use unlockedSeed for hex-only wallets (no mnemonic expected)
              acc = await accountFromSeed(unlockedSeed, 0);
            }

            if (!acc) {
              if (!cancelled) {
                setAccount(null);
                setClient(null);
                replaceSeedBytes(null);
                setIsSessionLocked(true);
                setIsConnected(false);
              }
              return;
            }

            const c = KeetaNet.UserClient.fromNetwork(mapNetworkToSDK(sessionData.network), acc);

            if (cancelled) {
              return;
            }

            setAccount(acc);
            setClient(c);
            replaceSeedBytes(unlockedSeed ?? null);
            setNetworkState(sessionData.network);
            setIsSessionLocked(false);
            setIsConnected(true);
            await refreshActiveWalletMeta();
            sessionManager.updateActivity();
          } finally {
            if (unlockedSeed) {
              unlockedSeed.fill(0);
            }
          }
        } else {
          if (cancelled) {
            return;
          }
          setAccount(null);
          setClient(null);
          replaceSeedBytes(null);
          setIsSessionLocked(true);
          setIsConnected(false);
          await refreshActiveWalletMeta();
        }
      } catch (error) {
        // Properly serialize error for logging
        const errorMessage = error instanceof Error ? error.message : String(error);
        const errorName = error instanceof Error ? error.name : 'Unknown';
        
        secureLogger.error('Failed to restore session on startup:', errorMessage);
        secureLogger.error('Error type:', errorName);
        
        if (error instanceof Error && error.stack) {
          secureLogger.error('Stack trace:', error.stack.split('\n').slice(0, 5).join('\n'));
        }
        if (cancelled) {
          return;
        }
        setAccount(null);
        setClient(null);
        replaceSeedBytes(null);
        const snapshot = sessionManager.getSessionData();
        const { activeWallet, hasStoredWallets } = await refreshActiveWalletMeta();
        const shouldShowLocked = Boolean(snapshot?.isLocked) || hasStoredWallets || Boolean(activeWallet);
        setIsSessionLocked(shouldShowLocked);
        setIsConnected(false);
      } finally {
        if (!cancelled) {
          setIsSessionInitialized(true);
        }
      }
    };

    void restoreSession();

    return () => {
      cancelled = true;
    };
  }, [
    refreshActiveWalletMeta,
    replaceSeedBytes,
    setAccount,
    setClient,
    setIsConnected,
    setIsSessionInitialized,
    setIsSessionLocked,
    setNetworkState,
  ]);

  const sanitiseSeedInput = (seed: string | Uint8Array): Uint8Array => {
    if (seed instanceof Uint8Array) {
      return new Uint8Array(seed);
    }
    return hexStringToBytes(seed);
  };

  const connect = useCallback(
    async (seed?: string | Uint8Array, options?: { walletId?: string | null }) => {
      setLoading(true);
      try {
        let acc: AccountInstance;
        let normalisedSeed: string | null = null;

        if (seed) {
          if (typeof seed === 'string') {
            // Prefer SDK passphrase flow for string seeds (mnemonic/passphrase)
            acc = await accountFromSeed(seed, 0);
            try {
              const bytes = await seedToBytes(seed);
              normalisedSeed = seedBytesToString(bytes);
              replaceSeedBytes(bytes);
              bytes.fill(0);
            } catch {
              normalisedSeed = null;
              replaceSeedBytes(null);
            }
          } else {
            const seedBuffer = sanitiseSeedInput(seed);
            const normalised = seedBytesToString(seedBuffer);
            acc = KeetaNet.lib.Account.fromSeed(normalised, 0);
            normalisedSeed = normalised;
            replaceSeedBytes(seedBuffer);
            seedBuffer.fill(0);
          }
        } else {
          const generated = KeetaNet.lib.Account.generateRandomSeed({ asString: true }) as string;
          const normalised = normaliseSeedString(generated);
          acc = KeetaNet.lib.Account.fromSeed(normalised, 0);
          normalisedSeed = null;
          replaceSeedBytes(null);
        }

        const c = KeetaNet.UserClient.fromNetwork(mapNetworkToSDK(networkRef.current), acc);

        setAccount(acc);
        setClient(c);
        setIsSessionLocked(false);
        setIsConnected(true);

        // Only save session for imported wallets (with seed), not for new wallets
        if (normalisedSeed) {
          // Pass the original mnemonic if available
          const mnemonic = typeof seed === 'string' ? seed : undefined;
          sessionManager.saveSession(
            acc as unknown as Parameters<typeof sessionManager.saveSession>[0],
            normalisedSeed,
            networkRef.current,
            mnemonic,
            options?.walletId ?? undefined,
          );
        }
      } catch (error) {
        secureLogger.error('Keeta connect failed', error);
        throw error;
      } finally {
        setLoading(false);
      }

      await refreshActiveWalletMeta();
    },
    [
      refreshActiveWalletMeta,
      replaceSeedBytes,
      setAccount,
      setClient,
      setIsConnected,
      setIsSessionLocked,
      setLoading,
    ],
  );
  const disconnect = useCallback(() => {
    setClient(null);
    setAccount(null);
    replaceSeedBytes(null);
    setIsSessionLocked(false);
    setIsConnected(false);
    setActiveWallet(null);
    sessionManager.clearSession();
  }, [replaceSeedBytes, setAccount, setActiveWallet, setClient, setIsConnected, setIsSessionLocked]);

  const setNetwork = useCallback(async (net: 'test' | 'main') => {
    const previousNetwork = networkRef.current;
    try {
      if (previousNetwork) {
        await invalidateCachedNetworkFee(previousNetwork);
      }
      await invalidateCachedNetworkFee(net);
    } catch (error) {
      secureLogger.debug('Failed to invalidate cached network fees during network switch', error);
    }

    setNetworkState(net);
    if (accountRef.current) {
      // rebuild client for new network using existing signer
      const c = KeetaNet.UserClient.fromNetwork(mapNetworkToSDK(net), accountRef.current);
      setClient(c);
      
      // Save network preference to session
      const sessionData = sessionManager.getSessionData();
      if (sessionData) {
        const { mnemonic, unlockedSeed } = await sessionManager.getSessionSecrets();
        const walletId = sessionData.walletId ?? null;

        if (unlockedSeed) {
          sessionManager.saveSession(
            accountRef.current as unknown as Parameters<typeof sessionManager.saveSession>[0],
            seedBytesToString(unlockedSeed),
            net,
            mnemonic ?? undefined,
            walletId,
          );
          unlockedSeed.fill(0);
        } else if (mnemonic) {
          try {
            const seedBytes = await seedToBytes(mnemonic);
            sessionManager.saveSession(
              accountRef.current as unknown as Parameters<typeof sessionManager.saveSession>[0],
              seedBytesToString(seedBytes),
              net,
              mnemonic,
              walletId,
            );
            seedBytes.fill(0);
          } catch (error) {
            secureLogger.warn('Failed to derive seed bytes from mnemonic during network switch:', error);
            sessionManager.saveSession(
              accountRef.current as unknown as Parameters<typeof sessionManager.saveSession>[0],
              null,
              net,
              mnemonic,
              walletId,
            );
          }
        }
      }
    }
  }, [setClient, setNetworkState]);

  const deriveAccounts = useCallback(async (count = 1, startIndex = 0) => {
    if (!seedBytes) return [];
    return deriveAccountPublicKeys(seedBytes, count, startIndex);
  }, [seedBytes]);

  const getBalance = useCallback(async (): Promise<bigint | null> => {
    try {
      if (!clientRef.current) return null;
      if (!clientRef.current.baseToken) return null;
      const bal = await clientRef.current.balance(clientRef.current.baseToken);
      return bal as bigint;
    } catch {
      return null;
    }
  }, []);

  const allBalances = useCallback(async (): Promise<NormalizedBalance[]> => {
    try {
      if (!clientRef.current) return [];

      if (hasAllBalances(clientRef.current)) {
        const response = await clientRef.current.allBalances();
        const parsed = mapHistoryToNormalizedBalances(normaliseBalances(response));
        if (parsed.length > 0) {
          return parsed;
        }
      }

      const bal = await clientRef.current.balance(clientRef.current.baseToken);
      const fallbackRecord: RawBalanceRecord = { balance: bal, token: clientRef.current.baseToken };
      return mapHistoryToNormalizedBalances(normaliseBalances([fallbackRecord]));
    } catch (e) {
      secureLogger.warn('allBalances error', e);
      return [];
    }
  }, []);

  const history = useCallback(async (options?: HistoryPageOptions): Promise<HistoryPageResult> => {
    if (!clientRef.current) {
      return { records: [], cursor: null, hasMore: false };
    }

    try {
      const historyPage = await fetchHistoryPage(clientRef.current, {
        depth: 40,
        cursor: options?.cursor,
      });

      // Enrich history records with token metadata fetched alongside balances
      historyPage.records = historyPage.records.map((record) => {
        if (!record.token || record.tokenMetadata) {
          return record;
        }

        const tokenInfo = tokenInfoCache.current?.[record.token as string];
        if (!tokenInfo) {
          return record;
        }

        const enrichedMetadata = {
          ticker: tokenInfo.ticker ?? '',
          name: tokenInfo.name ?? '',
          decimals: tokenInfo.decimals ?? undefined,
          fieldType: tokenInfo.fieldType ?? undefined,
          metadata: tokenInfo.fullMetadata ?? undefined,
        } satisfies Record<string, unknown>;

        return {
          ...record,
          tokenMetadata: {
            ticker: enrichedMetadata.ticker,
            decimals: enrichedMetadata.decimals,
            name: enrichedMetadata.name,
            fieldType: enrichedMetadata.fieldType,
            metadata: enrichedMetadata.metadata,
          },
        };
      });

      return historyPage;
    } catch (error) {
      secureLogger.warn('Keeta history error', error);
      return { records: [], cursor: null, hasMore: false };
    }
  }, []);

  const sendTokens = useCallback(async (
    to: string | GenericAccount,
    amount: bigint | number,
    token?: string | TokenAccount,
    memo?: string,
    externalData?: string,
  ) => {
    if (!clientRef.current) throw new Error('No client available');
    const client = clientRef.current;
    // Ensure amount is bigint
    const amt = typeof amount === 'bigint' ? amount : BigInt(amount);
    const recipient = typeof to === 'string' ? KeetaNet.lib.Account.fromPublicKeyString(to) : to;
    const tokenAccount: TokenAccount = (() => {
      if (typeof token === 'string') {
        const parsed = KeetaNet.lib.Account.fromPublicKeyString(token);
        if (parsed.keyType !== KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN) {
          throw new Error('Provided token identifier is not a token account');
        }
        return parsed as TokenAccount;
      }

      if (token) {
        return token;
      }

      return client.baseToken;
    })();
    const builder = client.initBuilder();

    // CRITICAL: Update accounts context to establish proper permission checks
    const signerAccount = assertSignerAccount(client.account);
    const accountOptions: Parameters<typeof builder.updateAccounts>[0] = {
      signer: signerAccount as Parameters<typeof builder.updateAccounts>[0]['signer'],
      account: client.account,
    };
    builder.updateAccounts(accountOptions);

    builder.send(recipient, amt, tokenAccount, externalData);
    if (memo) {
      // The builder memo helper is not typed in the current SDK definition.
      const maybeSetMemo = (builder as { setMemo?: (value: string) => void }).setMemo;
      if (typeof maybeSetMemo === 'function') {
        maybeSetMemo.call(builder, memo);
      }
    }
    return client.publishBuilder(builder);
  }, []);

  const getTokenMetadata = useCallback(async (tokenAddress: string): Promise<TokenMetadata | null> => {
    try {
      if (!clientRef.current || !tokenAddress) return null;
      const client = clientRef.current;
      
      // Validate token address format - should be a valid Keeta account string
      if (typeof tokenAddress !== 'string' || tokenAddress.length < 10) {
        secureLogger.warn('Invalid token address format:', tokenAddress);
        return null;
      }
      
      // Handle different token address formats
      let tokenAccount: GenericAccount;
      try {
        tokenAccount = KeetaNet.lib.Account.fromPublicKeyString(tokenAddress);
      } catch (parseError) {
        secureLogger.warn('Failed to parse token address as public key string:', tokenAddress, parseError);
        return null;
      }

      let tokenInfo;
      try {
        tokenInfo = await client.state({ account: tokenAccount });
        
        // Debug specific token
        if (tokenAddress === 'keeta_apekny3rwbh5hhpigcvn4wxorbageyxopezaoryds627u7mncuf3ktob4snz4') {

          // Try to log the full result without JSON.stringify to avoid BigInt issues
        }
      } catch (error) {
        secureLogger.warn('getTokenMetadata - client.state failed:', error);
        return null;
      }
      
      // Check for name and description in info fields first
      const infoName = tokenInfo.info?.name || '';
      const infoDescription = tokenInfo.info?.description || '';
      
      if (tokenInfo.info?.metadata) {
        const metadataResult = extractDecimalsAndFieldTypeFromMetadata(tokenInfo.info.metadata);
        const metadataName = getTokenDisplayName(tokenInfo.info.metadata);
        const metadataTicker = getTokenTicker(tokenInfo.info.metadata);
        
        // Use info fields as fallback if metadata doesn't have name/ticker
        // Note: info.name is typically the ticker/symbol, info.description is the full name
        const finalName = metadataName || infoDescription || '';
        const finalTicker = metadataTicker || infoName || '';
        
        if (import.meta.env.DEV) {
          secureLogger.warn('Token metadata parsed:', {
            address: tokenAddress,
            decimals: metadataResult.decimals,
            fieldType: metadataResult.fieldType,
            name: finalName,
            ticker: finalTicker,
            infoName,
            infoDescription,
            metadataName,
            metadataTicker
          });
        }
        
        return {
          decimals: metadataResult.decimals,
          fieldType: metadataResult.fieldType,
          name: finalName,
          ticker: finalTicker,
          fullMetadata: tokenInfo.info.metadata
        };
      } else if (infoName || infoDescription) {
        // If no metadata but we have info fields, use those
        // Note: info.name is typically the ticker/symbol, info.description is the full name
        return {
          decimals: 0,
          fieldType: 'decimals',
          name: infoDescription,
          ticker: infoName,
          fullMetadata: ''
        };
      }
    } catch (e) {
      secureLogger.warn('getTokenMetadata error for address:', tokenAddress, e);
    }
    return null;
  }, []);

  // Session management methods
  const handleLockSession = useCallback(() => {
    sessionManager.lockSession();
    setAccount(null);
    setClient(null);
    replaceSeedBytes(null);
    setIsConnected(false);
    setIsSessionLocked(true);
  }, [replaceSeedBytes, setAccount, setClient, setIsConnected, setIsSessionLocked]);

  const handleUnlockSession = useCallback(
    async (
      password: string,
    ): Promise<{ success: boolean; error: string; remainingAttempts?: number }> => {
      const result = await sessionManager.unlockSession(password);
    if (result.success) {
      // Restore the session
      const sessionData = sessionManager.getSessionData();
      const { mnemonic, unlockedSeed } = await sessionManager.getSessionSecrets();
      if (sessionData && (mnemonic || unlockedSeed)) {
        try {
          // CRITICAL: Fail fast if mnemonic is missing when it should exist
          if (!mnemonic && unlockedSeed) {
            const sessionState = sessionManager.getState();
            if (sessionState.hasMnemonic) {
              // Session had mnemonic but lost it - corruption detected
              secureLogger.error('[KeetaProvider] Session unlock: mnemonic lost - forcing re-login');
              sessionManager.clearSession();
              return { success: false, error: 'Session expired. Please re-login' };
            }
          }
          
          // Use mnemonic if available, otherwise fall back to seed bytes (hex-only wallets)
          const acc = mnemonic
            ? await accountFromSeed(mnemonic, 0)
            : await accountFromSeed(unlockedSeed!, 0);
          const c = KeetaNet.UserClient.fromNetwork(mapNetworkToSDK(sessionData.network), acc);

          setAccount(acc);
          setClient(c);
          replaceSeedBytes(unlockedSeed ?? null);
          setNetworkState(sessionData.network);
          setIsSessionLocked(false);
          setIsConnected(true);
          await refreshActiveWalletMeta();
          sessionManager.updateActivity();
        } catch (error) {
          secureLogger.error('Failed to restore session after unlock:', error);
          // Clear the session if restoration fails
          sessionManager.clearSession();
          return { success: false, error: 'Failed to restore session. Please try logging in again.' };
        } finally {
          if (unlockedSeed) {
            unlockedSeed.fill(0);
          }
        }
      } else {
        secureLogger.warn('No unlocked session data available after successful unlock');
        return { success: false, error: 'Session data not found' };
      }
    }
    return result;
  }, [refreshActiveWalletMeta, replaceSeedBytes, setAccount, setClient, setIsConnected, setIsSessionLocked, setNetworkState]);

  // Check connection status
  const checkConnectionStatus = useCallback(async () => {
    if (clientRef.current) {
      try {
        // Try to get balance as a simple connection test
        await clientRef.current.balance(clientRef.current.baseToken);
        setIsConnected(true);
      } catch (error) {
        secureLogger.warn('Connection check failed:', error);
        setIsConnected(false);
      }
    } else {
      setIsConnected(false);
    }
  }, [setIsConnected]);

  // Update connection status when client changes
  useEffect(() => {
    void checkConnectionStatus();
  }, [checkConnectionStatus]);


  const actions = useMemo<KeetaActions>(
    () => ({
      setNetwork,
      connect,
      disconnect,
      deriveAccounts,
      getBalance,
      allBalances,
      history,
      sendTokens,
      getTokenMetadata,
      isSessionActive: sessionManager.isSessionActive,
      lockSession: handleLockSession,
      unlockSession: handleUnlockSession,
      recoverFromVotingConflict: clientRef.current ? () => recoverFromVotingConflict(clientRef.current!) : undefined,
    }),
    [
      allBalances,
      connect,
      deriveAccounts,
      disconnect,
      getBalance,
      getTokenMetadata,
      handleLockSession,
      handleUnlockSession,
      history,
      sendTokens,
      setNetwork,
    ],
  );

  const contextValue = useMemo<KeetaContextValue>(
    () => ({
      store,
      actions,
    }),
    [actions, store],
  );

  return <KeetaContext.Provider value={contextValue}>{children}</KeetaContext.Provider>;
};

export function useKeeta<T = KeetaView>(
  selector?: (state: KeetaView) => T,
  _equalityFn?: (left: T, right: T) => boolean,
): T {
  const ctx = useContext(KeetaContext);
  if (!ctx) throw new Error('useKeeta must be used within KeetaProvider');

  const { store, actions } = ctx;

  // Select state without actions to avoid creating new objects on every subscription update
  const state = useStore(store, useCallback((s) => s, []));

  // Memoize the combined view to prevent recreating it on every render
  const view = useMemo(() => ({ ...state, ...actions }) as KeetaView, [state, actions]);

  // Apply the user's selector if provided
  return useMemo(() => {
    if (selector) {
      return selector(view);
    }
    return view as unknown as T;
  }, [view, selector])  ;
}



