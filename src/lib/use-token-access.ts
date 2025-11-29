/**
 * React Hook for Token Access Control
 *
 * Provides a React hook interface for managing token access permissions
 * using the Keeta SDK directly.
 */

import { useState, useCallback } from 'react';
import { useKeeta } from './keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { BaseFlagNames } from '@keetanetwork/keetanet-client/lib/permissions';
import type { GenericAccount, TokenAccount } from './keeta-account-types';
import { secureLogger } from './secure-logger';
import {
  setTokenAccess,
  getTokenAccess,
  grantTokenAccess,
  revokeTokenAccess,
  listTokenAccess,
  hasTokenAccess,
  type TokenAccessMode,
  type TokenAccessInfo
} from './token-access-control';
import { assertTokenPublicKeyString, isTokenPublicKeyString } from './keeta-utils';
import { toBaseFlagNames } from './permissions-utils';

export interface UseTokenAccessOptions {
  tokenAddress?: string;
}

export interface UseTokenAccessReturn {
  // State
  currentAccess: TokenAccessInfo | null;
  isLoading: boolean;
  error: string | null;

  // Actions
  setAccess: (mode: TokenAccessMode) => Promise<string>;
  grantAccess: (targetAddress: string, permissions?: string[]) => Promise<string>;
  revokeAccess: (targetAddress: string, permissions?: string[]) => Promise<string>;
  refreshAccess: () => Promise<void>;
  checkAccess: (targetAddress: string) => Promise<boolean>;
  listAccess: () => Promise<{ account: string, permissions: string[] }[]>;
}

/**
 * Hook for managing token access permissions
 *
 * @param options - Configuration options
 * @returns UseTokenAccessReturn - Hook interface
 */
export function useTokenAccess(options: UseTokenAccessOptions = {}): UseTokenAccessReturn {
  const { client, account: _account } = useKeeta(
    state => ({ client: state.client, account: state.account }),
    shallow
  );
  const [currentAccess, setCurrentAccess] = useState<TokenAccessInfo | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getTokenAccount = useCallback(async (tokenAddress: string): Promise<TokenAccount> => {
    if (!client) {
      throw(new Error('User client not available'));
    }
    if (!isTokenPublicKeyString(tokenAddress)) {
      throw(new Error('Invalid token address'));
    }

    return(assertTokenPublicKeyString(tokenAddress));
  }, [client]);

  const refreshAccess = useCallback(async (): Promise<void> => {
    if (!client || !options.tokenAddress) {
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      const tokenAccount = await getTokenAccount(options.tokenAddress);
      const accessInfo = await getTokenAccess(client, tokenAccount);
      setCurrentAccess(accessInfo);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to refresh token access';
      setError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  }, [client, options.tokenAddress, getTokenAccount]);

  const setAccess = useCallback(async (mode: TokenAccessMode): Promise<string> => {
    if (!client || !options.tokenAddress) {
      throw(new Error('User client or token address not available'));
    }

    secureLogger.info('useTokenAccess: setting access', {
      mode,
      tokenAddress: options.tokenAddress
    });
    setIsLoading(true);
    setError(null);

    try {
      const tokenAccount = await getTokenAccount(options.tokenAddress);
      secureLogger.debug('useTokenAccess: obtained token account and invoking setTokenAccess');
      const transactionHash = await setTokenAccess(client, tokenAccount, mode);
      secureLogger.debug('useTokenAccess: setTokenAccess completed; refreshing access');

      // Refresh the access info after setting
      await refreshAccess();
      secureLogger.debug('useTokenAccess: access refreshed successfully');

      return(transactionHash);
    } catch (err) {
      secureLogger.error('useTokenAccess: failed to set access', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to set token access';
      setError(errorMessage);
      throw(err);
    } finally {
      setIsLoading(false);
    }
  }, [client, options.tokenAddress, getTokenAccount, refreshAccess]);

  const grantAccess = useCallback(async (targetAddress: string, permissions: string[] = ['ACCESS']): Promise<string> => {
    if (!client || !options.tokenAddress) {
      throw(new Error('User client or token address not available'));
    }

    setIsLoading(true);
    setError(null);

    try {
      const tokenAccount = await getTokenAccount(options.tokenAddress);
      const targetAccount: GenericAccount = KeetaNet.lib.Account.fromPublicKeyString(targetAddress);
      const normalizedPermissions: BaseFlagNames = toBaseFlagNames(permissions);
      const transactionHash = await grantTokenAccess(client, tokenAccount, targetAccount, normalizedPermissions);

      // Refresh the access info after granting
      await refreshAccess();

      return(transactionHash);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to grant token access';
      setError(errorMessage);
      throw(err);
    } finally {
      setIsLoading(false);
    }
  }, [client, options.tokenAddress, getTokenAccount, refreshAccess]);

  const revokeAccess = useCallback(async (targetAddress: string, permissions: string[] = ['ACCESS']): Promise<string> => {
    if (!client || !options.tokenAddress) {
      throw(new Error('User client or token address not available'));
    }

    setIsLoading(true);
    setError(null);

    try {
      const tokenAccount = await getTokenAccount(options.tokenAddress);
      const targetAccount: GenericAccount = KeetaNet.lib.Account.fromPublicKeyString(targetAddress);
      const normalizedPermissions: BaseFlagNames = toBaseFlagNames(permissions);
      const transactionHash = await revokeTokenAccess(client, tokenAccount, targetAccount, normalizedPermissions);

      // Refresh the access info after revoking
      await refreshAccess();

      return(transactionHash);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to revoke token access';
      setError(errorMessage);
      throw(err);
    } finally {
      setIsLoading(false);
    }
  }, [client, options.tokenAddress, getTokenAccount, refreshAccess]);

  const checkAccess = useCallback(async (targetAddress: string): Promise<boolean> => {
    if (!client || !options.tokenAddress) {
      throw(new Error('User client or token address not available'));
    }

    try {
      const tokenAccount = await getTokenAccount(options.tokenAddress);
      const targetAccount: GenericAccount = KeetaNet.lib.Account.fromPublicKeyString(targetAddress);
      return(await hasTokenAccess(client, tokenAccount, targetAccount));
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to check token access';
      setError(errorMessage);
      throw(err);
    }
  }, [client, options.tokenAddress, getTokenAccount]);

  const listAccess = useCallback(async (): Promise<{ account: string, permissions: string[] }[]> => {
    if (!client || !options.tokenAddress) {
      throw(new Error('User client or token address not available'));
    }

    try {
      const tokenAccount = await getTokenAccount(options.tokenAddress);
      return(await listTokenAccess(client, tokenAccount));
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to list token access';
      setError(errorMessage);
      throw(err);
    }
  }, [client, options.tokenAddress, getTokenAccount]);

  return({
    currentAccess,
    isLoading,
    error,
    setAccess,
    grantAccess,
    revokeAccess,
    refreshAccess,
    checkAccess,
    listAccess
  });
}
