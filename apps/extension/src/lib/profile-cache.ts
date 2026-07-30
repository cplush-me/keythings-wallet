import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Effect } from 'effect';
import { Schema, Either } from 'effect';
import { getProfileInfoForAddress as getProfileInfoForAddressCore } from '@keetanetwork/wallet-core';
import type { UserClient } from '~/lib/platform/keetanet-client';
import { effectQueryFn } from './query-effect';
import { queryKeys } from './query-keys';
import { normalizeAccountPublicKey } from './public-key-utils';
import { normalizeProfileInfo, ProfileInfoSchema, DEFAULT_PROFILE_INFO } from './profile-validation';
import { retryNetworkOperationEffect } from './network-error-handler-effect';
import type { ProfileInfo } from './profile-update';

const PROFILE_CACHE_TTL_MS = 5 * 60 * 1000;
const PROFILE_CACHE_GC_MS = PROFILE_CACHE_TTL_MS * 2;
const PROFILE_QUERY_TIMEOUT = '10 seconds';

const AddressSchema = Schema.String.pipe(Schema.minLength(1));

const normalizeProfileAddress = (value: string): string | null => {
	const parsed = Schema.validateEither(AddressSchema)(value);
	if (Either.isLeft(parsed)) {
		return (null);
	}

	const normalized = normalizeAccountPublicKey(parsed.right);
	if (!normalized) {
		return (null);
	}

	const trimmed = normalized.trim();
	return (trimmed ? trimmed.toLowerCase() : null);
};

const normalizeProfileResult = (value: unknown): ProfileInfo => {
	const normalized = normalizeProfileInfo(value);
	const parsed = Schema.validateEither(ProfileInfoSchema)(normalized);
	if (Either.isLeft(parsed)) {
		return ({ ...DEFAULT_PROFILE_INFO });
	}
	const data = parsed.right;
	return ({
		displayName: data.displayName ?? '',
		bio: data.bio ?? '',
		avatar: data.avatar,
		encryptionKey: data.encryptionKey,
		rawMetadata: data.rawMetadata
	});
};

const fetchProfileInfoEffect = (
	client: UserClient,
	address: string
): Effect.Effect<ProfileInfo, never> =>
	Effect.gen(function* () {
		const raw = yield* retryNetworkOperationEffect(() =>
			getProfileInfoForAddressCore(client, address)
		).pipe(Effect.timeout(PROFILE_QUERY_TIMEOUT));

		return (normalizeProfileResult(raw));
	}).pipe(
		Effect.catchAll(() => Effect.succeed({ ...DEFAULT_PROFILE_INFO }))
	);

export type UseContactProfileQueryOptions = {
	enabled?: boolean;
	/**
	 * Refetch when the hook mounts even if the cached entry is still fresh.
	 *
	 * A contact's profile changes on their device, so nothing here learns of it
	 * for PROFILE_CACHE_TTL_MS. That is fine for a list, but a conversation
	 * reads the recipient's encryption key from this profile: a cached entry
	 * from before they published one reports "Recipient does not support
	 * encrypted messaging" and blocks sending for the rest of the TTL.
	 *
	 * Off by default — lists render many of these at once.
	 */
	revalidateOnMount?: boolean;
};

export function useContactProfileQuery(
	client: UserClient | null,
	address: string,
	network?: string,
	options: UseContactProfileQueryOptions = {}
) {
	const isKeeta = network === 'keeta';
	const addressKey = useMemo(
		() => (isKeeta ? normalizeProfileAddress(address) : null),
		[address, isKeeta]
	);
	const queryKey = useMemo(
		() => queryKeys.contactProfile({ network: isKeeta ? network : null, address: addressKey }),
		[addressKey, isKeeta, network]
	);
	const isEnabled = Boolean(options.enabled !== false && client && isKeeta && addressKey);

	return (useQuery<ProfileInfo>({
		queryKey,
		queryFn: effectQueryFn(() => {
			if (!client || !addressKey) {
				return (Effect.succeed({ ...DEFAULT_PROFILE_INFO }));
			}
			return (fetchProfileInfoEffect(client, addressKey));
		}, { operation: 'contactProfile' }),
		enabled: isEnabled,
		staleTime: PROFILE_CACHE_TTL_MS,
		gcTime: PROFILE_CACHE_GC_MS,
		// The cached value still renders immediately; this only revalidates behind it.
		refetchOnMount: options.revalidateOnMount === true ? 'always' : true
	}));
}

/**
 * Hook to fetch and cache profile information for a Keeta address.
 */
export function useContactProfile(
	client: UserClient | null,
	address: string,
	network?: string,
	options: UseContactProfileQueryOptions = {}
): ProfileInfo | null {
	const { data } = useContactProfileQuery(client, address, network, options);
	return (data ?? null);
}
