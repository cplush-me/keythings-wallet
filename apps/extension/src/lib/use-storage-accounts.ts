import { useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Data, Effect } from 'effect';
import { z } from 'zod';
import type { UserClient } from '~/lib/platform/keetanet-client';
import { decodeBase64 } from './base64';
import { safeParseJsonSimple } from './safe-json';
import { secureLogger } from './secure-logger';
import { useUserClient } from './use-user-client';
import { effectQueryFn, runUiEffect } from './query-effect';
import { queryKeys } from './query-keys';
import {
	buildStorageAccountsCacheKey,
	type CachedStorageRow
} from './storage-cache';
import {
	hydrateStorageAccountsFromCacheEffect,
	isStorageCacheStaleEffect,
	persistStorageAccountsToCacheEffect,
	provideStorageCache
} from './storage-cache-effect';

export type StorageAccountRow = CachedStorageRow;

type StorageACLRow = {
	entity?: unknown;
	permissions?: {
		base?: {
			flags?: string[];
		};
	};
};

type StorageACLWithInfoRow = {
	entity: {
		isStorage: () => boolean;
		publicKeyString: { get: () => string };
	};
	info?: {
		name?: string;
		description?: string;
		metadata?: string;
		supply?: bigint;
	};
	balances?: {
		token: {
			publicKeyString: { get: () => string };
		};
		balance?: bigint;
	}[];
	permissions?: {
		base?: {
			flags?: string[];
		};
	};
};

type ClientWithStorageInfo = {
	listACLsByPrincipalWithInfo?: (account: string) => Promise<StorageACLWithInfoRow[]>;
};

const STORAGE_ACCOUNTS_STALE_MS = 5 * 60 * 1000;

export class StorageAccountsQueryError extends Data.TaggedError('StorageAccountsQueryError')<{
	operation: 'fetch';
	cause?: unknown;
}> {}

const StorageAccountSchema = z.object({
	address: z.string().min(1),
	name: z.string().optional(),
	description: z.string().optional(),
	metadata: z.string().optional(),
	supply: z.bigint().optional(),
	distributed: z.bigint().optional(),
	held: z.bigint().optional(),
	permissions: z.object({
		allowDeposits: z.boolean().optional(),
		allowHolding: z.boolean().optional()
	}).optional()
}).strip();

const StorageAccountsSchema = z.array(StorageAccountSchema);

const StorageInfoSchema = z.object({
	name: z.string().optional(),
	description: z.string().optional(),
	metadata: z.string().optional()
}).loose();

const looksLikeJson = (value: string): boolean => {
	const candidate = value.trim();
	if (!candidate) {
		return(false);
	}
	const first = candidate[0];
	if (first === '{' || first === '[' || first === '"') {
		return(true);
	}
	return(/^[+-]?[0-9.eE\s]+$/.test(candidate));
};

const tryParseMetadata = (value: string): string | undefined => {
	if (!looksLikeJson(value)) {
		return(undefined);
	}
	const parsed = safeParseJsonSimple(value);
	if (typeof parsed === 'string') {
		return(parsed);
	}
	if (parsed && typeof parsed === 'object') {
		return(JSON.stringify(parsed));
	}
	return(undefined);
};

const isPrintable = (value: string): boolean => {
	for (const char of value) {
		const code = char.charCodeAt(0);
		if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
			return(false);
		}
	}
	return(true);
};

const deriveMetadata = (raw?: string): string | undefined => {
	if (!raw || typeof raw !== 'string') {
		return(undefined);
	}
	const trimmed = raw.trim();
	if (!trimmed) {
		return(undefined);
	}

	const decoded = (() => {
		try {
			return(decodeBase64(trimmed));
		} catch {
			return(undefined);
		}
	})();

	const decodedJson = decoded ? tryParseMetadata(decoded) : undefined;
	if (decodedJson) {
		return(decodedJson);
	}

	if (decoded && decoded !== trimmed && isPrintable(decoded)) {
		return(decoded);
	}

	const parsed = tryParseMetadata(trimmed);
	return(parsed ?? trimmed);
};

const resolveInfoText = (value: unknown): string | null => {
	if (typeof value !== 'string') {
		return(null);
	}
	const trimmed = value.trim();
	return(trimmed ? trimmed : null);
};

const resolveEntityAddress = (entity: unknown): string => {
	if (typeof entity === 'string') {
		return (entity);
	}

	const isWithAddress = (v: unknown): v is {
		publicKeyString?: { toString?: () => string };
		toString?: () => string;
	} => typeof v === 'object' && v !== null;

	if (isWithAddress(entity)) {
		const publicKey = entity.publicKeyString?.toString?.();
		if (typeof publicKey === 'string' && publicKey.trim()) {
			return (publicKey);
		}

		const stringified = entity.toString?.();
		if (typeof stringified === 'string') {
			const trimmed = stringified.trim();
			if (trimmed && trimmed !== '[object Object]') {
				return (trimmed);
			}
		}
	}

	return ('');
};

const validateStorageAccounts = (rows: StorageAccountRow[]): StorageAccountRow[] => {
	const parsed = StorageAccountsSchema.safeParse(rows);
	if (!parsed.success) {
		secureLogger.debug('storageAccounts.validationFailed');
		return ([]);
	}
	return (parsed.data);
};

const fetchStorageAccounts = async (
	client: UserClient,
	accountAddress: string
): Promise<StorageAccountRow[]> => {
	const isClientWithStorageInfo = (v: unknown): v is ClientWithStorageInfo =>
		typeof v === 'object' && v !== null && 'listACLsByPrincipalWithInfo' in v;

	if (isClientWithStorageInfo(client)) {
		try {
			const method = client.listACLsByPrincipalWithInfo;
			if (typeof method !== 'function') {
				secureLogger.warn('listACLsByPrincipalWithInfo is not a function in storage accounts fetch.');
				return ([]);
			}
			const rows = await method.call(client, accountAddress);
			return (rows
				.filter((row) => {
					try {
						const isStorageMethod = row.entity?.isStorage;
						if (typeof isStorageMethod !== 'function') {
							return (false);
						}
						return (isStorageMethod.call(row.entity));
					} catch {
						return (false);
					}
				})
				.map((acl) => {
					const entityAddress = acl.entity?.publicKeyString?.get?.() ?? '';
					const info = acl.info;
					const balances = acl.balances ?? [];
					const held = balances.find(
						(balanceEntry) => balanceEntry.token?.publicKeyString?.get?.() === entityAddress
					)?.balance ?? 0n;
					const total = info?.supply ?? 0n;
					const distributed = total - held;
					const name = resolveInfoText(info?.name) ?? `Storage ${entityAddress.slice(0, 8)}...`;

					const result: StorageAccountRow = {
						address: entityAddress,
						name,
						supply: total,
						distributed,
						held,
						metadata: info?.metadata
					};
					return (result);
				}));
		} catch (fetchError) {
			secureLogger.error('Storage accounts listACLsByPrincipalWithInfo failed.', {
				name: fetchError instanceof Error ? fetchError.name : 'UnknownError',
				message: fetchError instanceof Error ? fetchError.message : String(fetchError)
			});
			return ([]);
		}
	}

	const acls = await client.listACLsByPrincipal();
	const storageACLs = acls.filter((acl: StorageACLRow) => {
		try {
			const { entity } = acl;
			const isStorageEntity = (v: unknown): v is { isStorage: () => boolean } => {
				if (typeof v !== 'object' || v === null) { return (false); }
				const s: unknown = Reflect.get(v, 'isStorage');
				return (typeof s === 'function');
			};

			if (isStorageEntity(entity)) {
				return (entity.isStorage());
			}
			return (false);
		} catch {
			return (false);
		}
	});

	return (storageACLs.map((acl: StorageACLRow) => {
		const { entity } = acl;
		const entityAddress = resolveEntityAddress(entity);

		const isHasInfo = (v: unknown): v is { info: unknown } =>
			typeof v === 'object' && v !== null && 'info' in v;

		const rawInfo = isHasInfo(entity) ? entity.info : undefined;

		const parsedInfo = StorageInfoSchema.safeParse(rawInfo ?? {});
		const info = parsedInfo.success ? parsedInfo.data : {};

		const isWithName = (v: unknown): v is { name: unknown } =>
			typeof v === 'object' && v !== null && 'name' in v;

		const rawName = resolveInfoText(info.name) ?? (isWithName(rawInfo) ? resolveInfoText(rawInfo.name) : null);

		const isWithDescription = (v: unknown): v is { description: unknown } =>
			typeof v === 'object' && v !== null && 'description' in v;

		const rawDescription =
			resolveInfoText(info.description) ?? (isWithDescription(rawInfo) ? resolveInfoText(rawInfo.description) : null);

		const displayName = rawDescription ?? rawName ?? '';
		const description = rawDescription ?? rawName ?? '';
		const metadata = deriveMetadata(info.metadata);

		const result: StorageAccountRow = {
			address: entityAddress,
			name: displayName,
			description,
			metadata,
			permissions: {
				allowDeposits: Array.isArray(acl.permissions?.base?.flags)
					? acl.permissions?.base?.flags.includes('STORAGE_DEPOSIT')
					: false,
				allowHolding: Array.isArray(acl.permissions?.base?.flags)
					? acl.permissions?.base?.flags.includes('STORAGE_CAN_HOLD')
					: false
			}
		};
		return (result);
	}));
};

const fetchStorageAccountsEffect = (
	client: UserClient | null,
	accountAddress: string | null,
	cacheKey: string | null
): Effect.Effect<StorageAccountRow[], StorageAccountsQueryError> =>
	Effect.gen(function* () {
		if (!client || !accountAddress) {
			return([]);
		}

		const rows = yield* Effect.tryPromise({
			try: () => fetchStorageAccounts(client, accountAddress),
			catch: (cause) => new StorageAccountsQueryError({ operation: 'fetch', cause })
		});

		const validated = validateStorageAccounts(rows);

		if (cacheKey && validated.length > 0) {
			yield* provideStorageCache(
				persistStorageAccountsToCacheEffect(cacheKey, validated)
			).pipe(
				Effect.catchAll(() =>
					Effect.sync(() => {
						secureLogger.debug('storageAccounts.cachePersistFailed');
					})
				)
			);
		}

		return(validated);
	});

const hydrateStorageAccountsEffect = (
	cacheKey: string,
	queryKey: ReturnType<typeof queryKeys.storageAccounts>,
	queryClient: ReturnType<typeof useQueryClient>
): Effect.Effect<void, never> =>
	Effect.gen(function* () {
		const existing = queryClient.getQueryData<StorageAccountRow[]>(queryKey);
		if (typeof existing !== 'undefined') {
			return;
		}

		const cached = yield* provideStorageCache(
			hydrateStorageAccountsFromCacheEffect(cacheKey)
		).pipe(Effect.catchAll(() => Effect.succeed([])));

		const validated = validateStorageAccounts(cached);
		if (validated.length === 0) {
			return;
		}

		yield* Effect.sync(() => {
			queryClient.setQueryData(queryKey, validated);
		});

		const isStale = yield* provideStorageCache(
			isStorageCacheStaleEffect(cacheKey, STORAGE_ACCOUNTS_STALE_MS)
		).pipe(Effect.catchAll(() => Effect.succeed(true)));

		if (isStale) {
			yield* Effect.tryPromise(() =>
				queryClient.invalidateQueries({ queryKey, refetchType: 'active' })
			).pipe(Effect.ignore);
		}
	});

export type UseStorageAccountsQueryOptions = {
	enabled?: boolean;
};

export function useStorageAccountsQuery(options: UseStorageAccountsQueryOptions = {}) {
	const { client, accountAddress, network } = useUserClient();
	const queryClient = useQueryClient();
	const cacheKey = accountAddress && network ? buildStorageAccountsCacheKey(network, accountAddress) : null;
	const queryKey = useMemo(
		() => queryKeys.storageAccounts({ network, accountAddress }),
		[accountAddress, network]
	);
	const isEnabled = Boolean(options.enabled !== false && client && accountAddress && cacheKey);

	useEffect(() => {
		if (!cacheKey || !isEnabled) {
			return;
		}

		const effect = hydrateStorageAccountsEffect(cacheKey, queryKey, queryClient);
		void runUiEffect(effect);
	}, [cacheKey, isEnabled, queryClient, queryKey]);

	return(useQuery({
		queryKey,
		queryFn: effectQueryFn(
			() => fetchStorageAccountsEffect(client, accountAddress, cacheKey),
			{ operation: 'storageAccounts' }
		),
		enabled: isEnabled,
		staleTime: STORAGE_ACCOUNTS_STALE_MS
	}));
}
