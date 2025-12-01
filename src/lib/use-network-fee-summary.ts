import { useEffect, useState, useCallback } from 'react';
import type { BuilderNetworkFeeSummary } from '~/types/dapp-requests';
import { getCachedNetworkFee } from './network-fee-cache';
import { useUserClient } from './use-user-client';
import { secureLogger } from './secure-logger';

type NetworkKey = 'test' | 'main';

const hasRuntimeMessaging = (): boolean =>
  typeof chrome !== 'undefined' && typeof chrome.runtime?.onMessage?.addListener === 'function';

const isObject = (value: unknown): value is { [key: string]: unknown } =>
  typeof value === 'object' && value !== null;

const isNetworkFeeEventMessage = (
  value: unknown
): value is { type: string; payload?: { network?: string }} => {
  if (!isObject(value)) {
    return(false);
  }

  const type = value.type;
  const payload = value.payload;

  if (typeof type !== 'string') {
    return(false);
  }

  if (payload !== undefined) {
    if (!isObject(payload)) {
      return(false);
    }

    const network = payload.network;
    if (network !== undefined && typeof network !== 'string') {
      return(false);
    }
  }

  return(true);
};

export function useNetworkFeeSummary(networkOverride?: NetworkKey | null): BuilderNetworkFeeSummary | null {
  const { network: userNetwork } = useUserClient();
  const targetNetwork = networkOverride ?? userNetwork ?? null;
  const [summary, setSummary] = useState<BuilderNetworkFeeSummary | null>(null);

  const refresh = useCallback(async () => {
    if (!targetNetwork) {
      setSummary(null);
      return;
    }
    try {
      const cached = await getCachedNetworkFee(targetNetwork);
      setSummary(cached);
    } catch (error) {
      secureLogger.debug('useNetworkFeeSummary.refreshFailed', error);
    }
  }, [targetNetwork]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!targetNetwork || !hasRuntimeMessaging()) {
      return;
    }

    const listener = (message: unknown): void => {
      if (!isNetworkFeeEventMessage(message)) {
        return;
      }

      if (
        (message.type === 'NETWORK_FEE_UPDATED' || message.type === 'NETWORK_FEE_INVALIDATED') &&
        message.payload?.network === targetNetwork
      ) {
        void refresh();
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return(() => {
      chrome.runtime.onMessage.removeListener(listener);
    });
  }, [targetNetwork, refresh]);

  return(summary);
}
