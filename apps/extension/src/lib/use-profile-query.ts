import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Effect, Data } from 'effect';
import { useUserClient } from './use-user-client';
import { effectQueryFn } from './query-effect';
import { queryKeys } from './query-keys';
import { getProfileInfo, getProfileInfoForAddress, type ProfileInfo } from './profile-update';
import { normalizeAccountPublicKey } from './public-key-utils';
import { DEFAULT_PROFILE_INFO } from './profile-validation';

const PROFILE_STALE_MS = 5 * 60 * 1000; // 5 minutes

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
