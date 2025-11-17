import { createStore } from 'zustand/vanilla';
import type { StoreApi } from 'zustand/vanilla';
import type { UserClient } from '@keetanetwork/keetanet-client';
import type { WalletMeta } from './wallet-store';
import type { NonIdentifierAccount } from '@keetanetwork/wallet-core';

type AccountInstance = NonIdentifierAccount;

export type KeetaStoreState = {
  client: UserClient | null;
  account: AccountInstance | null;
  network: 'test' | 'main';
  loading: boolean;
  isSessionLocked: boolean;
  isConnected: boolean;
  activeWallet: WalletMeta | null;
  isSessionInitialized: boolean;
};

const initialState: KeetaStoreState = {
  client: null,
  account: null,
  network: 'test',
  loading: false,
  isSessionLocked: false,
  isConnected: false,
  activeWallet: null,
  isSessionInitialized: false,
};

export const createKeetaStore = (
  state: Partial<KeetaStoreState> = {},
): StoreApi<KeetaStoreState> =>
  createStore<KeetaStoreState>(() => ({
    ...initialState,
    ...state,
  }));

export type KeetaStore = ReturnType<typeof createKeetaStore>;
