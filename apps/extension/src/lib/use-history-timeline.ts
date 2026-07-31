import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Dexie from 'dexie';
import { Schema, Either, Effect } from 'effect';
import { db, type HistoryEntryDB, type HistorySyncState } from './db';
import { HistoryEntryDbSchema } from '~/features/history/model/history-types';
import { secureLogger } from './secure-logger';
import { effectQueryFn } from './query-effect';
import { queryKeys } from './query-keys';

export type HistoryTimelineData = {
	history: HistoryEntryDB[];
	totalCount: number;
	syncState?: HistorySyncState;
};

type HistoryTimelineParams = {
	network: 'test' | 'main' | null;
	accountAddress: string | null;
	limit: number;
};

const HistorySyncStateSchema = Schema.Struct({
	id: Schema.optional(Schema.Number.pipe(Schema.int())),
	network: Schema.Union(Schema.Literal('test'), Schema.Literal('main')),
	accountAddress: Schema.String.pipe(Schema.minLength(1)),
	lastSyncTimestamp: Schema.Number.pipe(Schema.int()),
	lastCursor: Schema.NullOr(Schema.String),
	hasMore: Schema.Boolean
});

const EMPTY_TIMELINE: HistoryTimelineData = {
	history: [],
	totalCount: 0,
	syncState: undefined
};

const normalizeLimit = (limit: number): number => {
	if (!Number.isFinite(limit) || limit <= 0) {
		return (0);
	}
	return (Math.max(0, Math.trunc(limit)));
};

const logHistoryTimelineFailure = (error: unknown): void => {
	const name = error instanceof Error ? error.name : 'UnknownError';
	const message = error instanceof Error ? error.message : String(error);
	secureLogger.warn('HistoryTimeline.loadFailed', { name, message });
};

const loadHistoryTimeline = async (params: HistoryTimelineParams): Promise<HistoryTimelineData> => {
	const { network, accountAddress } = params;
	const limit = normalizeLimit(params.limit);

	if (!network || !accountAddress || limit === 0) {
		return (EMPTY_TIMELINE);
	}

	const [history, totalCount, syncState] = await Promise.all([
		db.history
			.where('[network+accountAddress+timestamp]')
			.between([network, accountAddress, Dexie.minKey], [network, accountAddress, Dexie.maxKey], true, true)
			.reverse()
			.limit(limit)
			.toArray(),
		db.history
			.where('[network+accountAddress]')
			.equals([network, accountAddress])
			.count(),
		db.syncState
			.where('[network+accountAddress]')
			.equals([network, accountAddress])
			.first()
	]);

	const validatedHistory: HistoryEntryDB[] = [];

	for (const entry of history) {
		const result = Schema.decodeUnknownEither(HistoryEntryDbSchema)(entry);
		if (Either.isLeft(result)) {
			secureLogger.warn('HistoryTimeline.invalidHistoryEntry', { issues: result.left });
			continue;
		}
		validatedHistory.push(result.right);
	}

	const syncStateResult = Schema.decodeUnknownEither(HistorySyncStateSchema)(syncState);
	const validatedSyncState = Either.isRight(syncStateResult) ? syncStateResult.right : undefined;
	const normalizedCount = Number.isFinite(totalCount) && totalCount > 0 ? Math.trunc(totalCount) : 0;

	return ({
		history: validatedHistory,
		totalCount: normalizedCount,
		syncState: validatedSyncState
	});
};

const loadHistoryTimelineEffect = (
	params: HistoryTimelineParams
): Effect.Effect<HistoryTimelineData, never> =>
	Effect.tryPromise({
		try: () => loadHistoryTimeline(params),
		catch: (error) => error
	}).pipe(
		Effect.catchAll((error) =>
			Effect.sync(() => {
				logHistoryTimelineFailure(error);
			}).pipe(Effect.zipRight(Effect.succeed(EMPTY_TIMELINE)))
		)
	);

const safeLoadHistoryTimeline = async (params: HistoryTimelineParams): Promise<HistoryTimelineData> => {
	try {
		return (await loadHistoryTimeline(params));
	} catch (error) {
		logHistoryTimelineFailure(error);
		return (EMPTY_TIMELINE);
	}
};

export type UseHistoryTimelineQueryOptions = {
	enabled?: boolean;
};

export function useHistoryTimelineQuery(
	params: HistoryTimelineParams,
	options: UseHistoryTimelineQueryOptions = {}
) {
	const { network, accountAddress } = params;
	const limit = normalizeLimit(params.limit);
	const queryClient = useQueryClient();
	const historyScopeKey = useMemo(
		() => queryKeys.historyTimeline({ network, accountAddress, tokenAddress: null }),
		[accountAddress, network]
	);
	const queryKey = useMemo(
		() =>
			queryKeys.historyTimeline({
				network,
				accountAddress,
				tokenAddress: null,
				limit
			}),
		[accountAddress, limit, network]
	);
	const isEnabled = Boolean(options.enabled !== false && network && accountAddress && limit > 0);

	const query = useQuery<HistoryTimelineData>({
		queryKey,
		queryFn: effectQueryFn(() => loadHistoryTimelineEffect({ network, accountAddress, limit }), {
			operation: 'historyTimeline'
		}),
		enabled: isEnabled,
		placeholderData: (previousData, previousQuery) => {
			if (!previousQuery?.queryKey) {
				return (undefined);
			}

			const previousKey = previousQuery.queryKey;
			const matchesScope = historyScopeKey.every((part, index) => previousKey[index] === part);
			return (matchesScope ? previousData : undefined);
		}
	});

	useEffect(() => {
		if (!isEnabled) {
			return;
		}

		const observable = Dexie.liveQuery(() => safeLoadHistoryTimeline({ network, accountAddress, limit }));
		const subscription = observable.subscribe({
			next: (data) => {
				queryClient.setQueryData(queryKey, data);
			},
			error: (error) => {
				logHistoryTimelineFailure(error);
			}
		});

		return (() => {
			subscription.unsubscribe();
		});
	}, [accountAddress, isEnabled, limit, network, queryClient, queryKey]);

	return (query);
}
