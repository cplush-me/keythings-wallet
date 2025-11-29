import { useEffect, useState, useCallback } from 'react';
import type { BuilderNetworkFeeSummary } from '~/types/dapp-requests';
import { getCachedNetworkFee } from './network-fee-cache';
import { useUserClient } from './use-user-client';
import { secureLogger } from './secure-logger';

type NetworkKey = 'test' | 'main';

const hasRuntimeMessaging = (): boolean =>
  typeof chrome !== 'undefined' && typeof chrome.runtime?.onMessage?.addListener === 'function';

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
      if (!message || typeof message !== 'object') {
        return;
      }
      const { type, payload } = message as { type?: string; payload?: { network?: string }};
      if (
        (type === 'NETWORK_FEE_UPDATED' || type === 'NETWORK_FEE_INVALIDATED') &&
        payload?.network === targetNetwork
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
