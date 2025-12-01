import * as KeetaNet from '@keetanetwork/keetanet-client';
import { z } from 'zod';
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
const ACLEntitySchema = z.object({
  isToken: z.function(),
  publicKeyString: z.object({
    get: z.function()
  })
}).loose();

const ACLBalanceSchema = z.object({
  token: z.object({
    publicKeyString: z.object({
      get: z.function()
    }).loose()
  }).loose(),
  balance: z.bigint()
}).loose();

const CreatedTokenInfoSchema = z.object({
  name: z.string(),
  address: z.string(),
  supply: z.bigint(),
  distributed: z.bigint(),
  ticker: z.string().optional(),
  admins: z.number().optional(),
  decimalPlaces: z.number().optional(),
  fieldType: z.literal('decimalPlaces').optional(),
  accessMode: z.enum(['private', 'public']).optional(),
  metadata: z.string().optional()
});

export function buildCreatedTokensCacheKey(network: 'test' | 'main', adminAddress: string): string {
  return(`keeta.createdTokens.${network}.${adminAddress.toLowerCase()}`);
}

export async function hydrateCreatedTokensFromCache(cacheKey: string): Promise<TokenInfo[]> {
  try {
    const entry = await db.createdTokensCache.get(cacheKey);
    if (!entry) {
      return([]);
    }

    const parsed = z.array(CreatedTokenInfoSchema).safeParse(entry.tokens);
    if (!parsed.success) {
      secureLogger.warn('listCreatedTokens.cacheHydrationFailed', {
        cacheKey,
        issues: parsed.error.issues
      });
      return([]);
    }
    const maybeTokens = parsed.data as TokenInfo[];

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

    return(filtered);
  } catch (error) {
    secureLogger.warn('listCreatedTokens.cacheReadFailed', { cacheKey, error });
    return([]);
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
const ACLWithInfoRowSchema = z.object({
  entity: z.unknown(),
  info: z.object({
    name: z.string().optional(),
    supply: z.bigint().optional(),
    metadata: z.string().optional(),
    description: z.string().optional()
  }),
  balances: z.array(z.unknown()),
  permissions: z.object({
    base: z.object({
      flags: z.array(z.string()).optional()
    }).optional()
  }).optional()
});

export async function listCreatedTokens(client: KeetaNet.UserClient, accountAddress: string): Promise<TokenInfo[]> {
  // Check if client is properly initialized
  if (!client) {
    secureLogger.warn('Client not available for listCreatedTokens; returning empty list.');
    return([]);
  }

  // Validate account address
  if (!accountAddress || typeof accountAddress !== 'string') {
    secureLogger.warn('Invalid account address provided to listCreatedTokens;', {
      accountAddress: accountAddress ? typeof accountAddress : 'undefined'
    });
    return([]);
  }

  // Check if the experimental method exists and is callable
  const lowLevelClient = client as KeetaNet.UserClient & {
    listACLsByPrincipalWithInfo?: (account: string) => Promise<unknown[]>;
  };

  if (!lowLevelClient.listACLsByPrincipalWithInfo) {
    secureLogger.warn('listACLsByPrincipalWithInfo not available on client; returning empty list.');
    return([]);
  }

  try {
    // Ensure the method is called with proper context by checking if it's bound
    const method = lowLevelClient.listACLsByPrincipalWithInfo;
    if (typeof method !== 'function') {
      secureLogger.warn('listACLsByPrincipalWithInfo is not a function; returning empty list.');
      return([]);
    }

    const rawRows = await method.call(lowLevelClient, accountAddress);
    const rowsParse = z.array(ACLWithInfoRowSchema).safeParse(rawRows);

    if (!rowsParse.success) {
      secureLogger.error('Failed to parse ACL rows:', rowsParse.error.message, {
        issues: rowsParse.error.issues
      });
      return([]);
    }

    const rows = rowsParse.data;

    return(rows
      .map((row, index) => {
        // Validate entity shape but keep original SDK instance for method calls
        const entityValidation = ACLEntitySchema.safeParse(row.entity);
        if (!entityValidation.success) {
          secureLogger.warn('ACL row entity did not match expected token shape; skipping', {
            rowIndex: index,
            issues: entityValidation.error.issues
          });
          return null;
        }

        try {
          // Use the original SDK entity for address resolution
          const entity = row.entity as {
            isToken: () => boolean;
            publicKeyString: { get: () => string };
          };

          const address = entity.publicKeyString.get();

          // Reconstruct a proper Account instance so SDK helpers like isToken()
          // use the correct internal context. This avoids the `this.isKeyType is
          // not a function` issue caused by calling detached methods.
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
            return null;
          }

          if (!isTokenAccount) {
            // Skip non-token entities such as storage accounts
            return null;
          }
          const supply = row.info.supply ?? 0n;

          // Safely compute held balance from balances array while validating shape
          const balancesArray = Array.isArray(row.balances) ? row.balances : [];
          let held = 0n;
          for (const candidate of balancesArray) {
            const balanceValidation = ACLBalanceSchema.safeParse(candidate);
            if (!balanceValidation.success) {
              continue;
            }
            try {
              const { token, balance } = balanceValidation.data;
              if (balance !== undefined && token.publicKeyString.get() === address) {
                held = balance;
                break;
              }
            } catch {
              // Ignore invalid balance entries and continue
            }
          }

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

          return tokenInfo;
        } catch (mapError) {
          secureLogger.warn('Failed to map ACL row to TokenInfo; skipping', {
            rowIndex: index,
            error: mapError instanceof Error ? mapError.message : String(mapError)
          });
          return null;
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
    return([]);
  }
}
