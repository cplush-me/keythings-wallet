import { useState, useEffect } from 'react';
import type { UserClient } from '~/lib/platform/keetanet-client';
import { getProfileInfoForAddress, type ProfileInfo } from './profile-update';

type CacheEntry = {
	data: ProfileInfo;
	timestamp: number;
};

// Global cache to persist across re-renders/navigation within the same session
const profileCache = new Map<string, CacheEntry>();
const pendingRequests = new Map<string, Promise<ProfileInfo>>();
const subscribers = new Map<string, Set<(data: ProfileInfo) => void>>();

// Cache configuration
const CACHE_TTL_MS = 1000 * 60 * 5; // 5 minutes

/**
 * Hook to fetch and cache profile information for a Keeta address.
 * Implements Stale-While-Revalidate pattern with request deduplication.
 */
export function useContactProfile(
	client: UserClient | null,
	address: string,
	network?: string
): ProfileInfo | null {
	const isKeeta = network === 'keeta';

	// 1. Initialize state synchronously from cache if available (Instant Render)
	const [profile, setProfile] = useState<ProfileInfo | null>(() => {
		if (!isKeeta || !address) { return (null); }
		const cached = profileCache.get(address);
		return (cached ? cached.data : null);
	});

	useEffect(() => {
		if (!client || !address || !isKeeta) { return; }

		// Handler for subscription updates
		const handleUpdate = (newData: ProfileInfo) => {
			setProfile(newData);
		};

		// Registry subscription
		if (!subscribers.has(address)) {
			subscribers.set(address, new Set());
		}
		subscribers.get(address)?.add(handleUpdate);

		// Hydration Logic
		const cached = profileCache.get(address);
		const now = Date.now();
		const isStale = !cached || (now - cached.timestamp > CACHE_TTL_MS);

		if (isStale) {
			// Deduplicate inflight requests
			if (!pendingRequests.has(address)) {
				const request = getProfileInfoForAddress(client, address)
					.then((info) => {
						// Update cache
						profileCache.set(address, {
							data: info,
							timestamp: Date.now()
						});
						// Notify subscribers
						subscribers.get(address)?.forEach((cb) => cb(info));
						return (info);
					})
					.catch((_ignore: unknown) => {
						// On error, we rely on existing cache or default fallback
						// getProfileInfoForAddress typically swallows errors and returns defaults, checks logic there
						return (cached?.data ?? ({ displayName: '', bio: '' } as ProfileInfo));
					})
					.finally(() => {
						pendingRequests.delete(address);
					});

				pendingRequests.set(address, request);
			}
		}

		// Cleanup
		return (() => {
			const subs = subscribers.get(address);
			if (subs) {
				subs.delete(handleUpdate);
				if (subs.size === 0) {
					subscribers.delete(address);
				}
			}
		});
	}, [client, address, isKeeta]);

	return (profile);
}
