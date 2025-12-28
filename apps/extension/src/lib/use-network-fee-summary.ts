import { useEffect, useState, useCallback } from 'react';
import { z } from 'zod';
import type { BuilderNetworkFeeSummary } from '~/types/dapp-requests';
import { getCachedNetworkFeeEffect, runNetworkFeeCacheEffect } from './network-fee-cache-effect';
import { useUserClient } from './use-user-client';
import { secureLogger } from './secure-logger';

type NetworkKey = 'test' | 'main';

const hasRuntimeMessaging = (): boolean =>
	typeof chrome !== 'undefined' && typeof chrome.runtime?.onMessage?.addListener === 'function';

const NetworkFeeEventSchema = z.object({
	type: z.enum(['NETWORK_FEE_UPDATED', 'NETWORK_FEE_INVALIDATED']),
	payload: z.object({
		network: z.enum(['test', 'main']).optional()
	}).optional()
}).strip();

type NetworkFeeEventMessage = z.infer<typeof NetworkFeeEventSchema>;

const parseNetworkFeeEventMessage = (value: unknown): NetworkFeeEventMessage | null => {
	const parsed = NetworkFeeEventSchema.safeParse(value);
	return (parsed.success ? parsed.data : null);
};

const resolveExtensionOrigin = (): string | null => {
	try {
		const runtimeUrl = chrome.runtime.getURL('/');
		return (new URL(runtimeUrl).origin);
	} catch {
		return (null);
	}
};

const extensionOrigin = resolveExtensionOrigin();

const isTrustedRuntimeSender = (sender?: chrome.runtime.MessageSender): boolean => {
	if (!sender || sender.id !== chrome.runtime.id) {
		return (false);
	}

	if (!extensionOrigin) {
		return (true);
	}

	if (typeof sender.origin === 'string') {
		return (sender.origin === extensionOrigin);
	}

	if (typeof sender.url === 'string') {
		return (sender.url.startsWith(extensionOrigin));
	}

	return (false);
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
			const cached = await runNetworkFeeCacheEffect(getCachedNetworkFeeEffect(targetNetwork));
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

		const listener = (message: unknown, sender: chrome.runtime.MessageSender): void => {
			if (!isTrustedRuntimeSender(sender)) {
				return;
			}

			const parsed = parseNetworkFeeEventMessage(message);
			if (!parsed) {
				return;
			}

			if (
				parsed.payload?.network === targetNetwork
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
