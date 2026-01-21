import { Schema, Either } from 'effect';
import { secureLogger } from './secure-logger';
import { generateSecureIdentifier } from './secure-random';
import { lib as AnchorLib, getDefaultResolverConfig } from '~/lib/platform/keeta-anchor';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import type { UserClient } from '~/lib/platform/keetanet-client';
import type { TokenMetadata } from './keeta-provider';

export type ResolverRecord = {
	id: string;
	name: string;
	address: string;
	tradeableTokens?: string[];
	note?: string;
	createdAt: string;
	updatedAt?: string;
};

const RESOLVERS_KEY = 'keeta.resolvers.v1';

type ResolverTokenMatch = {
	token: string;
	decimalPlaces?: number;
	fieldType?: string;
	name?: string;
	ticker?: string;
	[key: string]: unknown;
};

type StoredResolversShape = {
	[RESOLVERS_KEY]?: unknown;
};

const ResolverRecordSchema = Schema.Struct({
	id: Schema.String.pipe(Schema.minLength(1)),
	name: Schema.String.pipe(Schema.minLength(1)),
	address: Schema.String.pipe(Schema.minLength(1)),
	tradeableTokens: Schema.optional(Schema.Array(Schema.String)),
	note: Schema.optional(Schema.String),
	createdAt: Schema.String,
	updatedAt: Schema.optional(Schema.String)
});

const isChromeStorageAvailable = (): chrome.storage.LocalStorageArea | null => {
	const storageObj = typeof chrome !== 'undefined' ? chrome.storage : undefined;
	if (!storageObj?.local) {
		return (null);
	}
	return (storageObj.local);
};

const readResolversRaw = async (): Promise<ResolverRecord[]> => {
	const storage = isChromeStorageAvailable();
	if (!storage) {
		return ([]);
	}

	try {
		const data = await storage.get<StoredResolversShape>(RESOLVERS_KEY);
		const rawList = Array.isArray(data[RESOLVERS_KEY]) ? data[RESOLVERS_KEY] : [];
		if (!Array.isArray(rawList)) {
			return ([]);
		}

		const resolvers: ResolverRecord[] = [];

		for (const entry of rawList) {
			const parsed = Schema.validateEither(ResolverRecordSchema)(entry);
			if (Either.isLeft(parsed)) {
				continue;
			}

			const tradeableTokens = Array.isArray(parsed.right.tradeableTokens)
				? parsed.right.tradeableTokens
					.map((value) => (typeof value === 'string' ? value.trim() : ''))
					.filter((value) => value.length > 0)
				: undefined;

			const noteRaw = parsed.right.note?.trim();
			const note = noteRaw && noteRaw.length > 0 ? noteRaw : undefined;

			const normalised: ResolverRecord = {
				...parsed.right,
				name: parsed.right.name.trim(),
				address: parsed.right.address.trim(),
				note,
				tradeableTokens
			};

			resolvers.push(normalised);
		}

		return (resolvers);
	} catch (error) {
		secureLogger.warn('Failed to read resolvers from storage', error);
		return ([]);
	}
};

const saveResolvers = async (resolvers: ResolverRecord[]): Promise<void> => {
	const storage = isChromeStorageAvailable();
	if (!storage) {
		return;
	}

	try {
		await storage.set({ [RESOLVERS_KEY]: resolvers });
	} catch (error) {
		secureLogger.warn('Failed to persist resolvers to storage', error);
		throw (error);
	}
};

export const getResolvers = async (): Promise<ResolverRecord[]> => await readResolversRaw();

export const addResolver = async (input: {
	name: string;
	address: string;
	note?: string;
	tradeableTokens?: string[];
}): Promise<ResolverRecord> => {
	const resolvers = await readResolversRaw();
	const now = new Date().toISOString();

	const tradeableTokens = Array.isArray(input.tradeableTokens)
		? input.tradeableTokens
			.map((value) => (typeof value === 'string' ? value.trim() : ''))
			.filter((value) => value.length > 0)
		: undefined;

	const noteRaw = input.note?.trim();
	const note = noteRaw && noteRaw.length > 0 ? noteRaw : undefined;

	const resolver: ResolverRecord = {
		id: generateSecureIdentifier('resolver', 12),
		name: input.name.trim(),
		address: input.address.trim(),
		note,
		tradeableTokens,
		createdAt: now,
		updatedAt: now
	};

	resolvers.push(resolver);
	await saveResolvers(resolvers);
	return (resolver);
};

export const updateResolver = async (
	id: string,
	updates: Partial<Pick<ResolverRecord, 'name' | 'address' | 'note' | 'tradeableTokens'>>
): Promise<ResolverRecord | null> => {
	const resolvers = await readResolversRaw();
	const index = resolvers.findIndex((resolver) => resolver.id === id);
	if (index === -1) {
		return (null);
	}

	const existing = resolvers[index];
	const next: ResolverRecord = {
		...existing,
		...('name' in updates && updates.name ? { name: updates.name.trim() } : {}),
		...('address' in updates && updates.address ? { address: updates.address.trim() } : {}),
		...('note' in updates
			? {
				note: (() => {
					const raw = updates.note;
					if (typeof raw !== 'string') { return (undefined); }
					const trimmed = raw.trim();
					return (trimmed.length > 0 ? trimmed : undefined);
				})()
			}
			: {}),
		...('tradeableTokens' in updates
			? {
				tradeableTokens: Array.isArray(updates.tradeableTokens)
					? updates.tradeableTokens
						?.map((value) => (typeof value === 'string' ? value.trim() : ''))
						.filter((value) => value.length > 0)
					: undefined
			}
			: {}),
		updatedAt: new Date().toISOString()
	};

	resolvers[index] = next;
	await saveResolvers(resolvers);
	return (next);
};

export const removeResolver = async (id: string): Promise<boolean> => {
	const resolvers = await readResolversRaw();
	const next = resolvers.filter((resolver) => resolver.id !== id);
	if (next.length === resolvers.length) {
		return (false);
	}

	await saveResolvers(next);
	return (true);
};

export const findTokenMetadataInResolvers = async (
	tokenAddress: string,
	client: UserClient
): Promise<TokenMetadata | null> => {
	try {
		const resolvers = await getResolvers();
		// Add default resolver as fallback if not explicitly in the list
		// (Though usually the UI might manage this, good to be safe)
		const defaultConfig = getDefaultResolverConfig(client);

		// We iterate user-defined resolvers first, then the default one
		const targets = [
			...resolvers.map(r => ({
				config: {
					...defaultConfig,
					root: KeetaNet.lib.Account.fromPublicKeyString(r.address)
				},
				name: r.name
			})),
			{ config: defaultConfig, name: 'Default' }
		];

		// Query all resolvers in parallel (instead of sequentially)
		const resolverResults = await Promise.allSettled(
			targets.map(async (target) => {
				const resolver = new AnchorLib.Resolver(target.config);
				const tokensRaw: unknown = await resolver.listTokens();
				return ({ target, tokensRaw });
			})
		);

		// Search through results for matching token
		for (const outcome of resolverResults) {
			if (outcome.status !== 'fulfilled') {continue;}
			const { tokensRaw } = outcome.value;
			if (!Array.isArray(tokensRaw)) {continue;}

			const tokens = tokensRaw;

			// The resolver returns a list of tokens. We search for our address.
			// Based on Swap.tsx logic, the returned objects should be standard metadata records
			const isResolverTokenMatch = (t: unknown): t is ResolverTokenMatch => {
				const isTokenObj = (val: unknown): val is { [key: string]: unknown } =>
					typeof val === 'object' && val !== null;
				return (isTokenObj(t) && typeof t.token === 'string' && t.token === tokenAddress);
			};

			const match = tokens.find(isResolverTokenMatch);

			if (match) {
				// Found it! Extract metadata
				const name: string = typeof match.name === 'string' ? match.name : '';
				const ticker: string = typeof match.ticker === 'string' ? match.ticker : '';

				return ({
					decimalPlaces: typeof match.decimalPlaces === 'number' ? match.decimalPlaces : 0,
					fieldType: match.fieldType === 'decimalPlaces' ? 'decimalPlaces' : 'decimalPlaces',
					name,
					ticker,
					fullMetadata: JSON.stringify(match)
				});
			}
		}
	} catch (error) {
		secureLogger.warn('findTokenMetadataInResolvers failed', error);
	}
	return (null);
};

// ═══════════════════════════════════════════════════════════════════════════════
// Default Resolver Token Cache
// ═══════════════════════════════════════════════════════════════════════════════

const DEFAULT_RESOLVER_CACHE_TTL_MS = 60 * 1000; // 1 minute cache

type DefaultResolverCache = {
	tokens: Set<string>;
	fetchedAt: number;
	network: 'test' | 'main';
};

let defaultResolverCache: DefaultResolverCache | null = null;

/**
 * Get the set of token addresses supported by the Default Resolver.
 * Results are cached in memory for performance.
 */
export const getDefaultResolverTokens = async (
	client: UserClient,
	network: 'test' | 'main'
): Promise<Set<string>> => {
	// Check cache validity
	const now = Date.now();
	if (
		defaultResolverCache &&
		defaultResolverCache.network === network &&
		now - defaultResolverCache.fetchedAt < DEFAULT_RESOLVER_CACHE_TTL_MS
	) {
		return (defaultResolverCache.tokens);
	}

	try {
		const defaultConfig = getDefaultResolverConfig(client);
		const resolver = new AnchorLib.Resolver(defaultConfig);
		const tokens = await resolver.listTokens();

		const tokenSet = new Set<string>(
			tokens
				.filter((t: unknown): t is { token: string } => {
					const isTokenObj = (val: unknown): val is { token: unknown } =>
						typeof val === 'object' && val !== null && 'token' in val;
					return (isTokenObj(t) && typeof t.token === 'string');
				})
				.map((t) => t.token)
		);

		defaultResolverCache = {
			tokens: tokenSet,
			fetchedAt: now,
			network
		};

		return (tokenSet);
	} catch (error) {
		secureLogger.warn('getDefaultResolverTokens failed', error);
		// Return empty set on error, but keep stale cache if available
		return (defaultResolverCache?.tokens ?? new Set());
	}
};

/**
 * Check if a token is in the Default Resolver.
 * Uses cached data for performance.
 */
export const isTokenInDefaultResolver = async (
	tokenAddress: string,
	client: UserClient,
	network: 'test' | 'main'
): Promise<boolean> => {
	const tokens = await getDefaultResolverTokens(client, network);
	return (tokens.has(tokenAddress));
};

/**
 * Invalidate the Default Resolver cache.
 * Call this when the user switches networks or when you need fresh data.
 */
export const invalidateDefaultResolverCache = (): void => {
	defaultResolverCache = null;
};
