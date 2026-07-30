import { useMemo } from 'react';
import { useQuery, type QueryClient } from '@tanstack/react-query';
import { Effect, Data } from 'effect';
import { useUserClient } from './use-user-client';
import { effectQueryFn } from './query-effect';
import { queryKeys } from './query-keys';
import { getProfileInfo, getProfileInfoForAddress, type ProfileInfo } from './profile-update';
import { normalizeAccountPublicKey } from './public-key-utils';
import { DEFAULT_PROFILE_INFO } from './profile-validation';

const PROFILE_STALE_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Key prefix every profile query is cached under.
 *
 * Deliberately a prefix rather than a fully-qualified key: invalidating by
 * prefix reaches the cached profile whatever network it was fetched on and
 * however the address was normalised, so a caller does not have to reconstruct
 * the exact key to invalidate it.
 */
export const PROFILE_QUERY_ROOT = ['keythings', 'profile'] as const;

/**
 * Invalidate every cached profile so the next read refetches from the network.
 *
 * Must be called after a successful profile write. Profiles are cached with a
 * five minute staleTime, so without this the profile page keeps rendering the
 * value from before the save — and on a wallet with no profile yet that is
 * DEFAULT_PROFILE_INFO, whose empty displayName renders as "Anonymous". The
 * save looks like it silently did nothing.
 */
export const invalidateProfileQueries = async (queryClient: QueryClient): Promise<void> => {
	await queryClient.invalidateQueries({ queryKey: PROFILE_QUERY_ROOT });
};

export class ProfileQueryError extends Data.TaggedError('ProfileQueryError')<{
	operation: 'fetch';
	cause?: unknown;
}> { }

const fetchProfileEffect = (
	client: ReturnType<typeof useUserClient>['client'],
	targetAddress: string | null,
	userAddress: string | null
): Effect.Effect<ProfileInfo, ProfileQueryError> =>
	Effect.gen(function* () {
		if (!client) {
			return (DEFAULT_PROFILE_INFO);
		}

		// If no target address, or target is self, use getProfileInfo which uses client.account
		if (!targetAddress || (userAddress && targetAddress === userAddress)) {
			return (yield* Effect.tryPromise({
				try: () => getProfileInfo(client),
				catch: (cause) => new ProfileQueryError({ operation: 'fetch', cause })
			}));
		}

		// Otherwise fetch specifically for the target address
		return (yield* Effect.tryPromise({
			try: () => getProfileInfoForAddress(client, targetAddress),
			catch: (cause) => new ProfileQueryError({ operation: 'fetch', cause })
		}));
	});

export type UseProfileQueryOptions = {
	enabled?: boolean;
};

export function useProfileQuery(address?: string | null, options: UseProfileQueryOptions = {}) {
	const { client, account, network } = useUserClient();

	const userAddress = normalizeAccountPublicKey(account);
	// Use provided address or fallback to user's own address
	const targetAddress = address ? normalizeAccountPublicKey(address) : userAddress;

	const normalizedNetwork = network === 'test' || network === 'main' ? network : null;

	const queryKey = useMemo(
		() => queryKeys.profile({ network, accountAddress: targetAddress }),
		[targetAddress, network]
	);

	const isEnabled = Boolean(options.enabled !== false && client && targetAddress && normalizedNetwork);

	return (useQuery({
		queryKey,
		queryFn: effectQueryFn(
			() => fetchProfileEffect(client, targetAddress, userAddress),
			{ operation: 'profile' }
		),
		enabled: isEnabled,
		staleTime: PROFILE_STALE_MS
	}));
}
