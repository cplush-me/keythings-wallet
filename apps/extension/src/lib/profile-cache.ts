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
const PROFILE_REQUEST_CONCURRENCY = 4;
const PROFILE_CACHE_MAX_ENTRIES = 500;
let activeProfileRequests = 0;
const profileRequestQueue: { client: UserClient; address: string }[] = [];

const pruneProfileCache = (): void => {
	const now = Date.now();
	for (const [key, entry] of profileCache.entries()) {
		if (now - entry.timestamp > CACHE_TTL_MS * 2) {
			profileCache.delete(key);
		}
	}

	if (profileCache.size <= PROFILE_CACHE_MAX_ENTRIES) {
		return;
	}

	const sorted = Array.from(profileCache.entries()).sort((a, b) => a[1].timestamp - b[1].timestamp);
	const excess = sorted.length - PROFILE_CACHE_MAX_ENTRIES;
	for (let i = 0; i < excess; i++) {
		const entry = sorted[i];
		if (entry) {
			profileCache.delete(entry[0]);
		}
	}
};

const pumpProfileQueue = (): void => {
	while (activeProfileRequests < PROFILE_REQUEST_CONCURRENCY && profileRequestQueue.length > 0) {
		const next = profileRequestQueue.shift();
		if (!next) {
			return;
		}
		activeProfileRequests += 1;

		void getProfileInfoForAddress(next.client, next.address)
			.then((info) => {
				profileCache.set(next.address, { data: info, timestamp: Date.now() });
				pruneProfileCache();
				subscribers.get(next.address)?.forEach((cb) => cb(info));
			})
			.catch((_ignore: unknown) => {
				const cached = profileCache.get(next.address);
				const fallback = cached?.data ?? ({ displayName: '', bio: '' } as ProfileInfo);
				subscribers.get(next.address)?.forEach((cb) => cb(fallback));
			})
			.finally(() => {
				pendingRequests.delete(next.address);
				activeProfileRequests = Math.max(0, activeProfileRequests - 1);
				pumpProfileQueue();
			});
	}
};

const queueProfileRequest = (client: UserClient, address: string): void => {
	if (pendingRequests.has(address)) {
		return;
	}
	pendingRequests.set(address, Promise.resolve({ displayName: '', bio: '' } as ProfileInfo));
	profileRequestQueue.push({ client, address });
	pumpProfileQueue();
};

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
	const addressKey = isKeeta ? address.trim().toLowerCase() : '';

	// 1. Initialize state synchronously from cache if available (Instant Render)
	const [profile, setProfile] = useState<ProfileInfo | null>(() => {
		if (!isKeeta || !addressKey) { return (null); }
		const cached = profileCache.get(addressKey);
		return (cached ? cached.data : null);
	});

	useEffect(() => {
		if (!client || !addressKey || !isKeeta) { return; }

		// Handler for subscription updates
		const handleUpdate = (newData: ProfileInfo) => {
			setProfile(newData);
		};

		// Registry subscription
		if (!subscribers.has(addressKey)) {
			subscribers.set(addressKey, new Set());
		}
		subscribers.get(addressKey)?.add(handleUpdate);

		// Hydration Logic
		const cached = profileCache.get(addressKey);
		const now = Date.now();
		const isStale = !cached || (now - cached.timestamp > CACHE_TTL_MS);

		if (isStale) {
			queueProfileRequest(client, addressKey);
		}

		// Cleanup
		return (() => {
			const subs = subscribers.get(addressKey);
			if (subs) {
				subs.delete(handleUpdate);
				if (subs.size === 0) {
					subscribers.delete(addressKey);
				}
			}
		});
	}, [client, addressKey, isKeeta]);

	return (profile);
}
