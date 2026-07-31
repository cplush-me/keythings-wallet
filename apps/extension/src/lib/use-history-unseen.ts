import { useCallback, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Either, Effect, Schema } from 'effect';
import {
	HISTORY_UNSEEN_STORAGE_KEY,
	HistoryUnseenStateSchema,
	buildHistoryUnseenScopeKey,
	defaultHistoryUnseenState,
	type HistoryUnseenState
} from '~/features/history/model/history-unseen';
import { secureLogger } from './secure-logger';
import { effectQueryFn, runUiEffect } from './query-effect';
import { queryKeys } from './query-keys';

export type HistoryUnseenScopeState = {
	count: number;
	lastSeenTimestamp: number | null;
};

type HistoryUnseenParams = {
	network: 'test' | 'main' | null;
	accountAddress: string | null;
};

const DEFAULT_SCOPE_STATE: HistoryUnseenScopeState = {
	count: 0,
	lastSeenTimestamp: null
};

const hasStorageAccess = (): boolean =>
	typeof chrome !== 'undefined' && typeof chrome.storage?.local?.get === 'function';

const hasStorageListener = (): boolean =>
	typeof chrome !== 'undefined' && typeof chrome.storage?.onChanged?.addListener === 'function';

const hasRuntimeMessaging = (): boolean =>
	typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function';

const resolveScopeState = (state: HistoryUnseenState, scopeKey: string): HistoryUnseenScopeState => {
	const scope = state.stateByScope[scopeKey];
	return({
		count: typeof scope?.count === 'number' ? scope.count : 0,
		lastSeenTimestamp:
			typeof scope?.lastSeenTimestamp === 'number' && Number.isFinite(scope.lastSeenTimestamp)
				? scope.lastSeenTimestamp
				: null
	});
};

const logHistoryUnseenFailure = (error: unknown, context: string): void => {
	const name = error instanceof Error ? error.name : 'UnknownError';
	const message = error instanceof Error ? error.message : String(error);
	secureLogger.warn('HistoryUnseen.loadFailed', { context, name, message });
};

const loadHistoryUnseenScope = async (scopeKey: string): Promise<HistoryUnseenScopeState> => {
	if (!hasStorageAccess()) {
		return(DEFAULT_SCOPE_STATE);
	}

	const raw = await new Promise<unknown>((resolve) => {
		chrome.storage.local.get([HISTORY_UNSEEN_STORAGE_KEY], (result) => {
			resolve(Reflect.get(result, HISTORY_UNSEEN_STORAGE_KEY));
		});
	});

	const parsed = Schema.validateEither(HistoryUnseenStateSchema)(raw ?? defaultHistoryUnseenState());
	if (Either.isLeft(parsed)) {
		secureLogger.debug('HistoryUnseen.invalidState');
		return (DEFAULT_SCOPE_STATE);
	}

	return (resolveScopeState(parsed.right, scopeKey));
};

const loadHistoryUnseenScopeEffect = (scopeKey: string): Effect.Effect<HistoryUnseenScopeState, never> =>
	Effect.tryPromise({
		try: () => loadHistoryUnseenScope(scopeKey),
		catch: (error) => error
	}).pipe(
		Effect.catchAll((error) =>
			Effect.sync(() => {
				logHistoryUnseenFailure(error, 'query');
			}).pipe(Effect.zipRight(Effect.succeed(DEFAULT_SCOPE_STATE)))
		)
	);

export type UseHistoryUnseenQueryOptions = {
	enabled?: boolean;
};

export function useHistoryUnseenQuery(
	params: HistoryUnseenParams,
	options: UseHistoryUnseenQueryOptions = {}
) {
	const { network, accountAddress } = params;
	const queryClient = useQueryClient();
	const scopeKey = useMemo(() => {
		if (!network || !accountAddress) {
			return(null);
		}

		return(buildHistoryUnseenScopeKey({ network, accountAddress }));
	}, [accountAddress, network]);
	const queryKey = useMemo(
		() => queryKeys.historyUnseen({ network, accountAddress }),
		[accountAddress, network]
	);
	const isEnabled = Boolean(options.enabled !== false && scopeKey);

	const query = useQuery<HistoryUnseenScopeState>({
		queryKey,
		queryFn: effectQueryFn(() => {
			if (!scopeKey) {
				return(Effect.succeed(DEFAULT_SCOPE_STATE));
			}
			return(loadHistoryUnseenScopeEffect(scopeKey));
		}, { operation: 'historyUnseen' }),
		enabled: isEnabled
	});

	const markHistorySeen = useCallback(() => {
		if (!network || !accountAddress || !scopeKey || !hasRuntimeMessaging()) {
			return;
		}

		const timestamp = Date.now();
		queryClient.setQueryData(queryKey, {
			count: 0,
			lastSeenTimestamp: timestamp
		});

		const effect = Effect.try(() => {
			chrome.runtime.sendMessage({
				type: 'MARK_HISTORY_SEEN',
				network,
				accountAddress
			}, () => {
				void chrome.runtime.lastError;
			});
		}).pipe(
			Effect.catchAll((error) =>
				Effect.sync(() => {
					logHistoryUnseenFailure(error, 'markSeen');
				})
			)
		);

		void runUiEffect(effect);
	}, [accountAddress, network, queryClient, queryKey, scopeKey]);

	useEffect(() => {
		if (!isEnabled || !scopeKey || !hasStorageListener()) {
			return;
		}

		const handleStorageChange = (
			changes: { [key: string]: chrome.storage.StorageChange },
			areaName: chrome.storage.AreaName
		) => {
			if (areaName !== 'local') {
				return;
			}

			const change = changes[HISTORY_UNSEEN_STORAGE_KEY];
			if (!change) {
				return;
			}

			const parsed = Schema.validateEither(HistoryUnseenStateSchema)(change.newValue ?? defaultHistoryUnseenState());
			if (Either.isLeft(parsed)) {
				queryClient.setQueryData(queryKey, DEFAULT_SCOPE_STATE);
				return;
			}

			queryClient.setQueryData(
				queryKey,
				resolveScopeState(parsed.right, scopeKey)
			);
		};

		chrome.storage.onChanged.addListener(handleStorageChange);
		return(() => {
			chrome.storage.onChanged.removeListener(handleStorageChange);
		});
	}, [isEnabled, queryClient, queryKey, scopeKey]);

	return({
		...query,
		markHistorySeen,
		scopeKey
	});
}
