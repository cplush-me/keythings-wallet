import * as KeetaNet from '~/lib/platform/keetanet-client';
import { Schema, Either } from 'effect';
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

	// Check if the experimental method exists and is callable
	if (!client.listACLsByPrincipalWithInfo) {
		secureLogger.warn('listACLsByPrincipalWithInfo not available on client; returning empty list.');
		return ([]);
	}

	try {
		// Ensure the method is called with proper context by checking if it's bound
		const method = client.listACLsByPrincipalWithInfo;
		if (typeof method !== 'function') {
			secureLogger.warn('listACLsByPrincipalWithInfo is not a function; returning empty list.');
			return ([]);
		}

		const rawRows = await method.call(client, accountAddress);
		const rowsParse = Schema.decodeUnknownEither(Schema.Array(ACLWithInfoRowSchema))(rawRows);

		if (Either.isLeft(rowsParse)) {
			secureLogger.warn('listCreatedTokens.schemaValidationFailed', { rowsParse });
			return ([]);
		}

		const rows = rowsParse.right;

		return (rows
			.map((row, index) => {
				// Validate entity shape but keep original SDK instance for method calls
				if (!isAclEntityLike(row.entity)) {
					secureLogger.warn('ACL row entity did not match expected token shape; skipping', {
						rowIndex: index
					});
					return (null);
				}

				try {
					// Use the original SDK entity for address resolution
					const entity = row.entity;

					const address = entity.publicKeyString.get();

					// Reconstruct a proper Account instance so SDK helpers like isToken() use the correct internal context
					let isTokenAccount = false;
					try {
						const account = KeetaNet.lib.Account.fromPublicKeyString(address);
						isTokenAccount = account.isToken();
					} catch (error) {
						secureLogger.warn('listCreatedTokens.invalidEntityAddress; skipping', {
							rowIndex: index,
							address,
							error
						});
						return (null);
					}

					if (!isTokenAccount) {
						// Skip non-token entities such as storage accounts
						return (null);
					}

					/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/consistent-type-assertions */
					const supply: bigint = (row.info as any).supply ?? 0n;

					// Safely compute held balance from balances array while validating shape
					const balancesArray = Array.isArray(row.balances) ? row.balances : [];
					let held = 0n;
					for (const candidate of balancesArray) {
						const balanceValidation = Schema.decodeUnknownEither(ACLBalanceSchema)(candidate);
						if (Either.isLeft(balanceValidation)) {
							continue;
						}
						const balanceResult = balanceValidation.right;
						const balanceValue: unknown = balanceResult.balance;
						const tokenValue: unknown = balanceResult.token;
						if (
							typeof balanceValue === 'bigint' &&
							typeof tokenValue === 'object' &&
							tokenValue !== null &&
							'publicKeyString' in tokenValue
						) {
							const pkStringValue = (tokenValue as any).publicKeyString;
							if (
								typeof pkStringValue === 'object' &&
								pkStringValue !== null &&
								'get' in pkStringValue &&
								typeof pkStringValue.get === 'function'
							) {
								if (pkStringValue.get() === address) {
									held = balanceValue;
									break;
								}
							}
						}
					}
					/* eslint-enable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/consistent-type-assertions */

					const metadata = row.info.metadata;
					const { decimalPlaces, fieldType } = extractDecimalsAndFieldTypeFromMetadata(metadata);

					const rawDisplayName = getTokenDisplayName(metadata);
					// SDK pattern: info.name = ticker, info.description = full display name (see token-metadata.ts:114)
					const fallbackName = row.info.description;
					let displayName =
						typeof rawDisplayName === 'string' && rawDisplayName.length > 0
							? rawDisplayName
							: (typeof fallbackName === 'string' && fallbackName.length > 0 ? fallbackName : '');
					let ticker = getTokenTicker(metadata) ?? row.info.name ?? displayName ?? '';

					if (!displayName) {
						displayName = `Token ${address.slice(0, 8)}...`;
					}

					if (!ticker) {
						ticker = displayName;
					}

					const accessMode = getTokenAccessModeFromMetadata(metadata) ?? 'public';

					const adminCount = row.permissions?.base?.flags?.includes('ADMIN') ? 1 : (row.permissions === undefined ? 1 : 0);

					const tokenInfo: TokenInfo = {
						name: displayName,
						address,
						supply,
						distributed: supply - held,
						ticker,
						admins: adminCount,
						decimalPlaces,
						fieldType,
						accessMode,
						metadata: row.info.metadata
					};

					return (tokenInfo);
				} catch (mapError) {
					secureLogger.warn('Failed to map ACL row to TokenInfo; skipping', {
						rowIndex: index,
						error: mapError instanceof Error ? mapError.message : String(mapError)
					});
					return (null);
				}
			})
			.filter((token): token is TokenInfo => token !== null));
	} catch (error) {
		// Better error serialization for SDK errors
		const errorMessage = error instanceof Error ? error.message : String(error);
		const errorName = error instanceof Error ? error.name : 'UnknownError';

		secureLogger.error('listACLsByPrincipalWithInfo failed:', {
			name: errorName,
			message: errorMessage,
			accountAddress: accountAddress.slice(0, 8) + '...' // Log only partial address for security
		});

		// Return empty list on error to maintain UI functionality
		return ([]);
	}
}
