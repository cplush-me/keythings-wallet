import * as KeetaNet from '~/lib/platform/keetanet-client';
import { Schema, Either, Effect } from 'effect';
import {
	extractDecimalsAndFieldTypeFromMetadata,
	getTokenAccessModeFromMetadata,
	getTokenDisplayName,
	getTokenTicker
} from './keeta-amount-utils';
import type { TokenInfo } from '~/types/token';
import { secureLogger } from './secure-logger';
import { db, type CreatedTokensCacheEntryDB } from './db';

// Runtime validation helpers for ACL rows. These schemas validate shape but we
// continue to use the original SDK objects for methods to preserve `this`
// binding (for helpers like `isKeyType` used inside the SDK).
const ACLEntitySchema = Schema.Struct({
	isToken: Schema.Any,
	publicKeyString: Schema.Struct({
		get: Schema.Any
	})
});

const ACLBalanceSchema = Schema.Struct({
	token: Schema.Struct({
		publicKeyString: Schema.Struct({
			get: Schema.Any
		})
	}),
	balance: Schema.Any // SDK returns native bigint
});

const CreatedTokenInfoSchema = Schema.Struct({
	name: Schema.String,
	address: Schema.String,
	supply: Schema.Any, // SDK returns native bigint
	distributed: Schema.Any, // SDK returns native bigint
	ticker: Schema.optional(Schema.String),
	admins: Schema.optional(Schema.Number),
	decimalPlaces: Schema.optional(Schema.Number),
	fieldType: Schema.optional(Schema.Literal('decimalPlaces')),
	accessMode: Schema.optional(Schema.Union(Schema.Literal('private'), Schema.Literal('public'))),
	metadata: Schema.optional(Schema.String)
});

export function buildCreatedTokensCacheKey(network: 'test' | 'main', adminAddress: string): string {
	return (`keeta.createdTokens.${network}.${adminAddress.toLowerCase()}`);
}

export async function hydrateCreatedTokensFromCache(cacheKey: string): Promise<TokenInfo[]> {
	try {
		const entry = await db.createdTokensCache.get(cacheKey);
		if (!entry) {
			return ([]);
		}

		const parsed = Schema.decodeUnknownEither(Schema.Array(CreatedTokenInfoSchema))(entry.tokens);
		if (Either.isLeft(parsed)) {
			secureLogger.warn('listCreatedTokens.cacheHydrationFailed', {
				cacheKey,
				issues: parsed.left
			});
			return ([]);
		}
		const maybeTokens: TokenInfo[] = [...parsed.right];

		const filtered: TokenInfo[] = [];
		for (const token of maybeTokens) {
			try {
				const account = KeetaNet.lib.Account.fromPublicKeyString(token.address);
				if (!account.isToken()) {
					continue;
				}
				filtered.push(token);
			} catch (error) {
				secureLogger.warn('listCreatedTokens.cacheEntryInvalidAddress', {
					cacheKey,
					address: token.address,
					error
				});
			}
		}

		return (filtered);
	} catch (error) {
		secureLogger.warn('listCreatedTokens.cacheReadFailed', { cacheKey, error });
		return ([]);
	}
}

export async function persistCreatedTokensToCache(cacheKey: string, tokens: TokenInfo[]): Promise<void> {
	const record: CreatedTokensCacheEntryDB = {
		cacheKey,
		tokens,
		updatedAt: Date.now()
	};

	try {
		await db.createdTokensCache.put(record);
	} catch (error) {
		secureLogger.warn('listCreatedTokens.cacheWriteFailed', { cacheKey, error });
	}
}

// Snapshot of the shape returned by the experimental listACLsByPrincipalWithInfo
// SDK method. We intentionally keep `entity` and `balances` as `unknown` here so
// Zod does not clone the underlying SDK instances (which would break their
// prototype methods). We validate those parts separately with the helper
// schemas above while continuing to call methods on the original SDK objects.
const ACLWithInfoRowSchema = Schema.Struct({
	entity: Schema.Unknown,
	info: Schema.Struct({
		name: Schema.optional(Schema.String),
		supply: Schema.optional(Schema.Any), // SDK returns native bigint
		metadata: Schema.optional(Schema.String),
		description: Schema.optional(Schema.String)
	}),
	balances: Schema.Array(Schema.Unknown),
	permissions: Schema.optional(Schema.Struct({
		base: Schema.optional(Schema.Struct({
			flags: Schema.optional(Schema.Array(Schema.String))
		}))
	}))
});

type UserClientWithPrincipalInfo = KeetaNet.UserClient & {
	listACLsByPrincipalWithInfo?: (account: string) => Promise<unknown[]>;
};

type AclEntityLike = {
	isToken: () => boolean;
	publicKeyString: { get: () => string };
};

const isAclEntityLike = (value: unknown): value is AclEntityLike =>
	Either.isRight(Schema.decodeUnknownEither(ACLEntitySchema)(value));

export async function listCreatedTokens(client: UserClientWithPrincipalInfo, accountAddress: string): Promise<TokenInfo[]> {
	// Check if client is properly initialized
	if (!client) {
		secureLogger.warn('Client not available for listCreatedTokens; returning empty list.');
		return ([]);
	}

	// Validate account address
	if (!accountAddress || typeof accountAddress !== 'string') {
		secureLogger.warn('Invalid account address provided to listCreatedTokens;', {
			accountAddress: accountAddress ? typeof accountAddress : 'undefined'
		});
		return ([]);
	}

	// CRITICAL FIX: Force fallback usage to control concurrency.
	// The native SDK method `listACLsByPrincipalWithInfo` fires all requests simultaneously (~500+),
	// causing browser network congestion (max ~6 connections per domain) which times out critical
	// background requests like /balance or /chain.
	// The fallback uses Effect.all with concurrency: 10.
	return (await listCreatedTokensFallback(client, accountAddress));
}

async function listCreatedTokensFallback(client: KeetaNet.UserClient, accountAddress: string): Promise<TokenInfo[]> {
	return (await Effect.runPromise(
		Effect.gen(function* () {
			// 1. List all ACLs for the account
			const acls = yield* Effect.tryPromise({
				"try": () => client.listACLsByPrincipal(),
				"catch": (error) => error
			});

			if (!Array.isArray(acls)) {
				return ([]);
			}

			// 2. Filter for tokens using the SDK's entity check
			const tokenACLs = acls.filter(acl => {
				try {
					// Safety check for isToken method
					return (typeof acl.entity?.isToken === 'function' && acl.entity.isToken());
				} catch {
					return (false);
				}
			});

			if (tokenACLs.length === 0) {
				return ([]);
			}

			// 3. Process tokens with concurrency control
			const processToken = (acl: any) => Effect.gen(function* () {
				try {
					const entity = acl.entity;
					const address = entity.publicKeyString.get();

					const tokenAccount = KeetaNet.lib.Account.fromPublicKeyString(address);

					// Parallel fetch for state and balance
					// We use Effect.all for these two concurrent requests per token
					const [state, balance] = yield* Effect.all([
						Effect.tryPromise({
							"try": () => client.state({ account: tokenAccount }),
							"catch": (e) => {
								secureLogger.debug('Failed to fetch state for token', { address, error: e });
								return (null);
							}
						}),
						Effect.tryPromise({
							"try": () => client.balance(address) as Promise<bigint | number>, // cast for safety
							"catch": () => 0n
						})
					], { concurrency: 2 });

					if (!state?.info) {
						return (null);
					}

					return (buildTokenInfoFromFallbackData(state, balance, address, acl));
				} catch (err) {
					secureLogger.warn('Error processing fallback token', { error: err });
					return (null);
				}
			});

			// Execute with concurrency limit (e.g. 10 concurrent requests)
			// This replaces the manual batching loop
			const results = yield* Effect.all(
				tokenACLs.map(processToken),
				{ concurrency: 10 }
			);

			return (results.filter((t): t is TokenInfo => t !== null));
		}).pipe(
			Effect.catchAll((error) => {
				secureLogger.error('Fallback fetching completely failed', { accountAddress, error });
				return (Effect.die(error)); // or return [] if we want to suppress
			})
		)
	));
}

// Helper to keep the main logic clean
function buildTokenInfoFromFallbackData(state: any, balance: any, address: string, acl: any): TokenInfo {

	const supply: bigint = (state.info).supply ?? 0n;

	const held = typeof balance === 'bigint' ? balance : BigInt(balance ?? 0);

	const metadata = state.info.metadata;
	const { decimalPlaces, fieldType } = extractDecimalsAndFieldTypeFromMetadata(metadata);

	const rawDisplayName = getTokenDisplayName(metadata);
	const fallbackName = state.info.description;

	let displayName =
		typeof rawDisplayName === 'string' && rawDisplayName.length > 0
			? rawDisplayName
			: (typeof fallbackName === 'string' && fallbackName.length > 0 ? fallbackName : '');

	let ticker = getTokenTicker(metadata) ?? state.info.name ?? displayName ?? '';

	if (!displayName) {
		displayName = `Token ${address.slice(0, 8)}...`;
	}
	if (!ticker) {
		ticker = displayName;
	}

	const accessMode = getTokenAccessModeFromMetadata(metadata) ?? 'public';
	const permissions = acl.permissions?.base?.flags ?? [];
	const adminCount = permissions.includes('ADMIN') ? 1 : 0;

	return ({
		name: displayName,
		address,
		supply,
		distributed: supply - held,
		ticker,
		admins: adminCount,
		decimalPlaces,
		fieldType,
		accessMode,
		metadata
	});
}
