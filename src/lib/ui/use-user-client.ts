import { useMemo } from 'react';
import type { UserClient } from '@keetanetwork/keetanet-client';
import type { GenericAccount } from '@keetanetwork/wallet-core';
import { useKeeta } from '../keeta-provider';
import { normalizeAccountPublicKey } from '../public-key-utils';
import { shallow } from 'zustand/vanilla/shallow';

type UseUserClientOptions = {
  /** When true, throw if no active client/account is available. */
  require?: boolean;
};

export interface UseUserClientResult {
  client: UserClient | null;
  account: GenericAccount | null;
  accountAddress: string | null;
  network: 'test' | 'main';
}

export function useUserClient(options: UseUserClientOptions = {}): UseUserClientResult {
  const { client, account, network } = useKeeta(
    state => ({ client: state.client, account: state.account, network: state.network }),
    shallow,
  );

  const value = useMemo<UseUserClientResult>(() => {
    const accountAddress = normalizeAccountPublicKey(account ?? null);
    return {
      client: client ?? null,
      account: account ?? null,
      accountAddress,
      network,
    };
  }, [account, client, network]);

  if (options.require && (!value.client || !value.account || !value.accountAddress)) {
    throw new Error('useUserClient requires an active, unlocked session.');
  }

  return value;
}



























































