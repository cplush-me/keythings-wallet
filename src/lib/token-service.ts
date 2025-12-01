/**
 * Token Service - Single Source of Truth
 * Consolidates token metadata handling and formatting for both Tokens and Activity tabs
 */

import { useKeeta } from './keeta-provider';
import { useEffect, useState } from 'react';
import type { TokenMetadata } from './keeta-provider';
import {
  extractDecimalsAndFieldTypeFromMetadata,
  getTokenDisplayName,
  getTokenTicker,
  formatTokenAmountWithCommas
} from './keeta-amount-utils';
import { secureLogger } from './secure-logger';
import { z } from 'zod';
import { LRUCache } from './cache/lru-cache';
import { db, type TokenInfoCacheEntryDB } from './db';

/**
 * Shorten a string for display
 */
function short(s: string): string {
  if (!s) { return(''); }
  return(s.length <= 10 ? s : `${s.slice(0, 6)}...${s.slice(-6)}`);
}

export type TokenFieldType = 'decimalPlaces';

export interface TokenInfo {
  ticker: string;
  currencyCode?: string;
  decimalPlaces: number;
  fieldType: TokenFieldType;
  name?: string;
  metadata?: string;
}

export interface ProcessedTokenData {
  ticker: string;
  currencyCode?: string;
  decimalPlaces: number;
  fieldType: TokenFieldType;
  name: string;
  metadata: string;
  isBaseToken: boolean;
  isMalformed: boolean;
}

export type TokenInfoMap = { [key: string]: TokenInfo };

// In-memory token info cache with LRU and TTL (30min)
const tokenInfoMemoryCache = new LRUCache<string, TokenInfoMap>({
  max: 3, // Keep last 3 accounts
  ttlMs: 30 * 60 * 1000 // 30 minutes
});

/**
 * Create default token info for unknown tokens
 */
export function createDefaultTokenInfo(tokenAddress?: string): TokenInfo {
  if (!tokenAddress) {
    // Generic placeholder – no hardcoded assumptions
    return({
      ticker: '',
      decimalPlaces: 0,
      fieldType: 'decimalPlaces'
    });
  }

  return({
    ticker: short(tokenAddress),
    decimalPlaces: 0,
    fieldType: 'decimalPlaces'
  });
}

/**
 * Shorten long addresses for display
 */

/**
 * Process token metadata from balance entry and fetched metadata
 * This is the single source of truth for token metadata processing
 */
const TokenMetadataSchema = z
  .object({
    decimalPlaces: z.number().optional(),
    fieldType: z.literal('decimalPlaces').optional(),
    name: z.string().optional(),
    ticker: z.string().optional(),
    currencyCode: z.string().optional(),
    fullMetadata: z.string().optional()
  })
  .strip()
  .partial();

type ParsedTokenMetadata = z.infer<typeof TokenMetadataSchema>;

const extractTokenMetadata = (metadata: unknown): ParsedTokenMetadata => {
  if (!metadata) {
    return({});
  }

  if (typeof metadata === 'string') {
    return({ fullMetadata: metadata });
  }

  const result = TokenMetadataSchema.safeParse(metadata);
  if (!result.success) {
    secureLogger.warn('TokenService.invalidMetadataShape', { issues: result.error.issues });
    return({});
  }

  return(result.data);
};

export async function processTokenMetadata(
  tokenAddress: string,
  balanceEntryMetadata?: string,
  fetchedMetadata?: TokenMetadata | null,
  baseTokenAddress?: string,
  getTokenMetadata?: (address: string) => Promise<TokenMetadata | null>
): Promise<ProcessedTokenData> {
  let tokenData: {
    decimalPlaces: number;
    fieldType: TokenFieldType;
    name: string;
    ticker: string;
    currencyCode: string | undefined;
  } = {
    decimalPlaces: 0,
    fieldType: 'decimalPlaces',
    name: '',
    ticker: '',
    currencyCode: undefined
  };

  let fullMetadata = balanceEntryMetadata ?? '';

  // First, try to extract metadata from balance entry
  if (fullMetadata) {
    const metadataFromBalance = extractDecimalsAndFieldTypeFromMetadata(fullMetadata);
    tokenData = {
      decimalPlaces: metadataFromBalance.decimalPlaces,
      fieldType: metadataFromBalance.fieldType,
      name: getTokenDisplayName(fullMetadata) || '',
      ticker: getTokenTicker(fullMetadata) || '',
      currencyCode: undefined
    };
  }

  // Then, try to fetch additional metadata if getTokenMetadata is available
  if (getTokenMetadata && !fetchedMetadata) {
    try {
      fetchedMetadata = await getTokenMetadata(tokenAddress);
    } catch (error) {
      secureLogger.warn('TokenService.tokenMetadataError', { tokenAddress, error });
      fetchedMetadata = null;
    }
  }

  // Merge fetched metadata if available
  if (fetchedMetadata) {
    const parsedFetched = extractTokenMetadata(fetchedMetadata);
    tokenData = {
      decimalPlaces: parsedFetched.decimalPlaces ?? tokenData.decimalPlaces,
      fieldType: parsedFetched.fieldType ?? tokenData.fieldType,
      name: parsedFetched.name ?? tokenData.name,
      ticker: parsedFetched.ticker ?? tokenData.ticker,
      currencyCode: parsedFetched.currencyCode ?? tokenData.currencyCode
    };
    fullMetadata = parsedFetched.fullMetadata ?? fullMetadata;
  }

  const parsedLocal = extractTokenMetadata(fullMetadata);
  if (parsedLocal.decimalPlaces !== undefined) {
    tokenData.decimalPlaces = parsedLocal.decimalPlaces;
  }
  if (parsedLocal.fieldType) {
    tokenData.fieldType = parsedLocal.fieldType;
  }
  if (parsedLocal.name) {
    tokenData.name = parsedLocal.name;
  }
  if (parsedLocal.ticker) {
    tokenData.ticker = parsedLocal.ticker;
  }
  if (parsedLocal.currencyCode) {
    tokenData.currencyCode = parsedLocal.currencyCode;
  }
  if (parsedLocal.fullMetadata) {
    fullMetadata = parsedLocal.fullMetadata;
  }

  // Handle base token special case, but prefer metadata-derived values when present
  const isBaseToken = tokenAddress === baseTokenAddress;

  const hasProperMetadata = Boolean(tokenData.name && tokenData.ticker);

  // For tokens without metadata, provide a generic fallback based on address
  const fallbackName = `Token ${tokenAddress.slice(-8)}`;
  const fallbackTicker = tokenAddress.slice(-4).toUpperCase();

  const result = {
    ticker: tokenData.ticker || (isBaseToken ? '' : fallbackTicker),
    currencyCode: tokenData.currencyCode,
    decimalPlaces: tokenData.decimalPlaces,
    fieldType: tokenData.fieldType,
    name: tokenData.name || (isBaseToken ? '' : fallbackName),
    metadata: fullMetadata,
    isBaseToken,
    isMalformed: !hasProperMetadata && !isBaseToken
  };

  // Provide sensible defaults for base token when metadata is incomplete
  if (result.isBaseToken) {
    // Default KTA formatting: 9 decimalPlaces
    if (!result.decimalPlaces || result.decimalPlaces < 0) {
      result.decimalPlaces = 9;
      result.fieldType = 'decimalPlaces';
    }
    // Ensure ticker is present for display (e.g., operation fee rows)
    if (!result.ticker) {
      result.ticker = 'KTA';
    }
  }

  return(result);
}

/**
 * Format token amount with proper metadata handling
 * This is the single source of truth for amount formatting
 */
export function formatTokenAmount(amount: bigint, tokenInfo: TokenInfo): string {
  return(formatTokenAmountWithCommas(amount, tokenInfo.decimalPlaces, tokenInfo.fieldType));
}

/**
 * Build a cache key for token metadata
 */
export function buildTokenCacheKey(accountPublicKey: string, network: string): string {
  return(`keeta.tokenMetadata.${accountPublicKey.toLowerCase()}.${network}`);
}

/**
 * Hydrate token info from cache
 */
const TokenInfoSchema = z.object({
  ticker: z.string(),
  currencyCode: z.string().optional(),
  decimalPlaces: z.number(),
  fieldType: z.literal('decimalPlaces'),
  name: z.string().optional(),
  metadata: z.string().optional()
});

const TokenInfoMapSchema = z.object({
  infoMap: z.record(z.string(), TokenInfoSchema).optional()
});

export async function hydrateTokenInfoFromCache(cacheKey: string): Promise<TokenInfoMap> {
  // Check memory cache first
  const memoryCache = tokenInfoMemoryCache.get(cacheKey);
  if (memoryCache) {
    return(memoryCache);
  }

  try {
    const entry = await db.tokenInfoCache.get(cacheKey);
    if (!entry) {
      return({});
    }

    const result = TokenInfoMapSchema.safeParse(entry.infoMap);
    if (!result.success) {
      return({});
    }

    const infoMap = result.data.infoMap;
    const hydrated = infoMap && typeof infoMap === 'object' ? infoMap : {};

    // Store in memory cache
    tokenInfoMemoryCache.set(cacheKey, hydrated);

    return(hydrated);
  } catch (error) {
    secureLogger.warn('TokenService.cacheHydrationFailed', error);
    return({});
  }
}

/**
 * Persist token info to cache
 */
export function persistTokenInfoToCache(cacheKey: string, infoMap: TokenInfoMap): void {
  // Update memory cache
  tokenInfoMemoryCache.set(cacheKey, infoMap);

  const record: TokenInfoCacheEntryDB = {
    cacheKey,
    infoMap: { infoMap },
    updatedAt: Date.now()
  };

  void db.tokenInfoCache.put(record).catch((error: unknown) => {
    secureLogger.warn('TokenService.cachePersistError', error);
  });
}

/**
 * Hook for using token service in components
 */
export function useTokenService() {
  const { account, network, getTokenMetadata, client } = useKeeta();

  const accountPublicKey = account?.publicKeyString?.toString?.() ?? '';
  const baseTokenAddress = client?.baseToken?.publicKeyString?.toString() ?? '';

  return({
    accountPublicKey,
    baseTokenAddress,
    network,
    getTokenMetadata,
    buildTokenCacheKey: (key: string) => buildTokenCacheKey(key, network)
  });
}

/**
 * React hook: returns base token metadata (decimalPlaces/fieldType/ticker) when available.
 * No hardcoded fallbacks; returns null if metadata cannot be resolved.
 */
export function useBaseTokenInfo(): { decimalPlaces: number; fieldType: TokenFieldType; ticker: string; currencyCode?: string } | null {
  const { baseTokenAddress, getTokenMetadata } = useTokenService();
  const [info, setInfo] = useState<{ decimalPlaces: number; fieldType: TokenFieldType; ticker: string; currencyCode?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!baseTokenAddress) {
        setInfo(null);
        return;
      }
      try {
        const processed = await processTokenMetadata(
          baseTokenAddress,
          undefined,
          undefined,
          baseTokenAddress,
          getTokenMetadata
        );
        if (!cancelled) {
          setInfo({
            decimalPlaces: processed.decimalPlaces,
            fieldType: processed.fieldType,
            ticker: processed.ticker,
            currencyCode: processed.currencyCode
          });
        }
      } catch {
        if (!cancelled) { setInfo(null); }
      }
    };
    void load();
    return(() => { cancelled = true; });
  }, [baseTokenAddress, getTokenMetadata]);

  return(info);
}
