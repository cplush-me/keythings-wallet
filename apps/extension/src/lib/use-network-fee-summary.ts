import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Schema, Either, Effect } from 'effect';
import type { BuilderNetworkFeeSummary } from '~/types/dapp-requests';
import { getCachedNetworkFeeEffect, provideNetworkFeeCache } from './network-fee-cache-effect';
import { useUserClient } from './use-user-client';
import { secureLogger } from './secure-logger';
import { effectQueryFn, runUiEffect } from './query-effect';
import { queryKeys } from './query-keys';

type NetworkKey = 'test' | 'main';
const NETWORK_FEE_STALE_MS = 5 * 60 * 1000;

const hasRuntimeMessaging = (): boolean =>
	typeof chrome !== 'undefined' && typeof chrome.runtime?.onMessage?.addListener === 'function';

const NetworkFeeEventSchema = Schema.Struct({
	type: Schema.Union(Schema.Literal('NETWORK_FEE_UPDATED'), Schema.Literal('NETWORK_FEE_INVALIDATED')),
	payload: Schema.optional(
		Schema.Struct({
			network: Schema.optional(Schema.Union(Schema.Literal('test'), Schema.Literal('main')))
		})
	)
});

const NetworkFeeSummarySchema = Schema.Struct({
	amount: Schema.String,
	formatted: Schema.String,
	token: Schema.NullOr(Schema.String),
	decimalPlaces: Schema.Number,
	fieldType: Schema.Literal('decimalPlaces'),
	ticker: Schema.String
});

type NetworkFeeEventMessage = Schema.Schema.Type<typeof NetworkFeeEventSchema>;

const parseNetworkFeeEventMessage = (value: unknown): NetworkFeeEventMessage | null => {
	const result = Schema.decodeUnknownEither(NetworkFeeEventSchema)(value);
	return (Either.isRight(result) ? result.right : null);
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

const loadNetworkFeeSummaryEffect = (network: NetworkKey | null) => {
	if (!network) {
		return (Effect.succeed<BuilderNetworkFeeSummary | null>(null));
	}

	const effect = provideNetworkFeeCache(getCachedNetworkFeeEffect(network)).pipe(
		Effect.catchAll(() =>
			Effect.sync(() => {
				secureLogger.debug('useNetworkFeeSummary.queryFailed');
			}).pipe(Effect.zipRight(Effect.succeed(null)))
		)
	);

	return (effect);
};

const validateNetworkFeeSummary = (
	summary: BuilderNetworkFeeSummary | null
): BuilderNetworkFeeSummary | null => {
	if (!summary) {
		return (null);
	}

	const result = Schema.decodeUnknownEither(NetworkFeeSummarySchema)(summary);
	if (Either.isLeft(result)) {
		secureLogger.debug('useNetworkFeeSummary.cacheValidationFailed');
		return (null);
	}

	return (result.right);
};

export function useNetworkFeeSummary(networkOverride?: NetworkKey | null): BuilderNetworkFeeSummary | null {
	const { network: userNetwork } = useUserClient();
	const targetNetwork = networkOverride ?? userNetwork ?? null;
	const queryClient = useQueryClient();
	const queryKey = useMemo(() => queryKeys.networkFeeSummary(targetNetwork), [targetNetwork]);
	const isEnabled = targetNetwork === 'test' || targetNetwork === 'main';

	const { data } = useQuery({
		queryKey,
		queryFn: effectQueryFn(() => loadNetworkFeeSummaryEffect(targetNetwork), {
			operation: 'networkFeeSummary'
		}),
		enabled: isEnabled,
		staleTime: NETWORK_FEE_STALE_MS
	});

	useEffect(() => {
		if (!isEnabled) {
			return;
		}

		const effect = Effect.gen(function* () {
			if (!targetNetwork) {
				return;
			}

			const existing = queryClient.getQueryData<BuilderNetworkFeeSummary | null>(queryKey);
			if (existing !== null && typeof existing !== 'undefined') {
				return;
			}

			const cached = yield* loadNetworkFeeSummaryEffect(targetNetwork);
			const validated = validateNetworkFeeSummary(cached);
			if (!validated) {
				return;
			}

			yield* Effect.sync(() => {
				queryClient.setQueryData(queryKey, validated);
			});
		});

		void runUiEffect(effect);
	}, [isEnabled, queryClient, queryKey, targetNetwork]);

	useEffect(() => {
		if (!isEnabled || !hasRuntimeMessaging()) {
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

			if (parsed.payload?.network === targetNetwork) {
				void queryClient.invalidateQueries({ queryKey, refetchType: 'active' });
			}
		};

		chrome.runtime.onMessage.addListener(listener);
		return (() => {
			chrome.runtime.onMessage.removeListener(listener);
		});
	}, [isEnabled, queryClient, queryKey, targetNetwork]);

	return (data ?? null);
}
