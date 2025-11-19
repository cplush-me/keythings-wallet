import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';

import {
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Minus,
  Edit,
  Shield,
  SquareArrowOutUpRight,
} from 'lucide-react';
import {
  useTokenService,
  processTokenMetadata,
  createDefaultTokenInfo,
  hydrateTokenInfoFromCache,
  persistTokenInfoToCache,
  type TokenInfo,
  type TokenFieldType,
  type TokenInfoMap
} from '~/lib/token-service';
import { useTokenBalance } from '~/lib/use-token-balance';
import { parseDecimalStringToBigInt } from '~/lib/keeta-amount-utils';
import { useProgressiveList } from '~/lib/use-progressive-list';
import SkeletonCard from './components/SkeletonCard';
import { secureLogger } from '~/lib/secure-logger';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '~/lib/db';
import { z } from 'zod';
import stringify from 'fast-json-stable-stringify';

const isDevelopment = import.meta.env.DEV || process.env.NODE_ENV === 'development';

const debugLog = (...args: Parameters<typeof secureLogger.warn>) => {
  if (isDevelopment) {
    secureLogger.warn(...args);
  }
};

let didLogDeferMissingMeta = false;

const stableStringify = (value: unknown): string => stringify(value as never);

const hashString = (input: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = (hash * 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
};

const isZeroLikeAmount = (raw: string): boolean => {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return true;
  }
  const normalized = trimmed.replace(/^[-+]/, '').replace(/^0+(?=\d)/, '');
  if (normalized === '' || normalized === '.') {
    return true;
  }
  return /^0*(?:\.0+)?$/.test(normalized);
};

const buildSignedRawAmount = (sign: number, raw: string): string => {
  if (isZeroLikeAmount(raw)) {
    return '0';
  }
  const absolute = raw.replace(/^[-+]/, '');
  if (sign < 0) {
    return absolute.startsWith('-') ? absolute : `-${absolute}`;
  }
  if (sign > 0) {
    if (absolute.startsWith('+')) {
      return absolute;
    }
    return `+${absolute}`;
  }
  return absolute;
};

function getOperationIcon(operationType: string, type: string, incoming: boolean) {
  switch (type) {
    case 'Network Fees':
    case 'Token Creation Fee':
      return <Minus className="w-4 h-4 text-orange-400" />;
    case 'Token Updated':
    case 'Updated':
      return <Edit className="w-4 h-4 text-yellow-400" />;
    case 'Permissions Updated':
      return <Shield className="w-4 h-4 text-purple-400" />;
    case 'Minted':
      return <Plus className="w-4 h-4 text-green-400" />;
    case 'Burned':
      return <Minus className="w-4 h-4 text-red-400" />;
    default:
      break;
  }

  switch (operationType) {
    case 'CREATE_IDENTIFIER':
      return <Plus className="w-4 h-4 text-green-400" />;
    case 'TOKEN_ADMIN_MODIFY_BALANCE':
      return incoming ? <Plus className="w-4 h-4 text-green-400" /> : <Minus className="w-4 h-4 text-red-400" />;
    case 'TOKEN_ADMIN_SUPPLY':
      return incoming ? <Plus className="w-4 h-4 text-green-400" /> : <Minus className="w-4 h-4 text-red-400" />;
    case 'SET_REP':
      return <Edit className="w-4 h-4 text-blue-400" />;
    case 'UPDATE_PERMISSIONS':
      return <Shield className="w-4 h-4 text-purple-400" />;
    case 'Network Fees':
      return <Minus className="w-4 h-4 text-orange-400" />;
    case 'Token Creation Fee':
      return <Minus className="w-4 h-4 text-blue-400" />;
    case 'SEND':
      return incoming ? <ArrowDownLeft className="w-4 h-4 text-green-400" /> : <ArrowUpRight className="w-4 h-4 text-red-400" />;
    case 'RECEIVE':
      return <ArrowDownLeft className="w-4 h-4 text-green-400" />;
    default:
      return incoming ? <ArrowDownLeft className="w-4 h-4 text-green-400" /> : <ArrowUpRight className="w-4 h-4 text-red-400" />;
  }
}

const ACTIVITY_PAGE_DEPTH = 20;

type NormalizedAmountDescriptor = { raw: string; bigint?: bigint };





type AdjustMethodName = 'ADD' | 'SUBTRACT' | 'SET';

type ActivityRowFeeCategory = 'network' | 'tokenCreation' | 'other';

interface ActivityRowMetadata {
  isMerged: boolean;
  operationCount: number;
  groupId?: string;
  isFee?: boolean;
  feeCategory?: ActivityRowFeeCategory;
  rawAmount?: bigint;
  rawAmountText?: string;
  tokenAddress?: string;
  tokenDecimals?: number;
  tokenFieldType?: TokenFieldType;
  timestamp?: number;
  labelHint?: string;
  // When present, render amount with muted tickers by styling ticker fragments separately
  amountFragments?: { value: string; isTicker?: boolean }[];
}

interface ActivityRow {
  id: string;
  type: string;
  age: string;
  from: string;
  to: string;
  amount: string;
  tokenTicker: string;
  tokenLogo?: string;
  block?: string;
  incoming: boolean;
  operationType?: string;
  metadata?: ActivityRowMetadata;
}


interface HistoryEntry {
  id?: string;
  block?: string;
  to?: unknown;
  from?: unknown;
  amount?: bigint | string | number;
  token?: unknown;
  timestamp?: number;
  operationType?: string;
  operationSend?: unknown;
  operationReceive?: unknown;
  operationForward?: unknown;
  operationSender?: unknown;
  operationRecipient?: unknown;
  voteStaple?: VoteStaplePayload | null;
  effects?: EffectsPayload | null;
  blockAccount?: string | null;
  blockDate?: number | null;
  senderAddress?: string | null;
  receiverAddress?: string | null;
  [key: string]: unknown;
}



// LRU cache removed in favor of IndexedDB





type OperationLike = {
  amount?: unknown;
  from?: unknown;
  to?: unknown;
  token?: unknown;
  account?: unknown;
  target?: unknown;
  identifier?: unknown;
  metadata?: string;
  type?: unknown;
  id?: string;
  hash?: string;
};

type VoteStapleBlock = {
  hash?: string;
  id?: string;
  date?: string;
  operations?: OperationLike[];
};

type VoteStaplePayload = {
  blocks?: VoteStapleBlock[];
};

type EffectsPayload = {
  amount?: unknown;
  from?: unknown;
  to?: unknown;
  token?: unknown;
  account?: unknown;
  target?: unknown;
  identifier?: unknown;
  hash?: string;
  block?: string;
  timestamp?: number;
  accounts?: Record<string, unknown>;
  merged?: boolean;
  operationCount?: number;
  [key: string]: unknown;
};

type HistoryEntryWithExtras = HistoryEntry & {
  voteStaple?: VoteStaplePayload;
  effects?: EffectsPayload;
};

const deriveSenderFromEffects = (
  effects: EffectsPayload | undefined,
  accountKeyLower: string,
  currentTo?: string,
): string | undefined => {
  if (!effects || !effects.accounts || typeof effects.accounts !== 'object') {
    return undefined;
  }

  const accounts = effects.accounts as Record<string, unknown>;
  const toLower = typeof currentTo === 'string' ? currentTo.toLowerCase() : undefined;

  for (const key of Object.keys(accounts)) {
    if (typeof key !== 'string') {
      continue;
    }
    const trimmed = key.trim();
    if (!trimmed) {
      continue;
    }
    const lower = trimmed.toLowerCase();
    if (lower === accountKeyLower) {
      continue;
    }
    if (toLower && lower === toLower) {
      continue;
    }
    return trimmed;
  }

  return undefined;
};

const candidateToString = (value: unknown): unknown => {
  if (typeof value !== 'string' && value !== null && value !== undefined) {
    if (typeof value === 'number' || typeof value === 'bigint' || typeof value === 'boolean') {
      return value.toString();
    }

    if (typeof value === 'object') {
      const toStringMethod = (value as { toString?: () => string }).toString;
      if (typeof toStringMethod === 'function') {
        try {
          const rendered = toStringMethod.call(value);
          if (typeof rendered === 'string' && rendered !== '[object Object]') {
            return rendered;
          }
        } catch {
          // Ignore errors from custom toString implementations.
        }
      }
    }
  }

  return value;
};

const normaliseAmountInput = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'bigint') {
    return value;
  }

  return candidateToString(value);
};

const AmountStringSchema = z
  .string()
  .transform((value) => value.trim())
  .transform((value, ctx) => {
    if (value.length === 0) {
      return '0';
    }

    const normalised = value.replace(/,/g, '');
    if (!/^[-+]?\d+(?:\.\d+)?$/.test(normalised)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid numeric string' });
      return z.NEVER;
    }

    return normalised;
  });

const AmountDescriptorSchema = z
  .union([
    z.bigint().transform((value) => ({ raw: value.toString(), bigint: value } satisfies NormalizedAmountDescriptor)),
    z
      .number()
      .finite()
      .transform((value) => {
        const raw = Number.isInteger(value) ? Math.trunc(value).toString() : value.toString();
        return {
          raw,
          bigint: Number.isInteger(value) ? BigInt(Math.trunc(value)) : undefined,
        } satisfies NormalizedAmountDescriptor;
      }),
    AmountStringSchema.transform((raw) => ({
      raw,
      bigint: /^[-+]?\d+$/.test(raw) ? BigInt(raw) : undefined,
    } satisfies NormalizedAmountDescriptor)),
  ])
  .transform((value) => value satisfies NormalizedAmountDescriptor ? value : ({ raw: '0' } as NormalizedAmountDescriptor));

const parseAmountDescriptor = (candidate: unknown): NormalizedAmountDescriptor => {
  const normalised = normaliseAmountInput(candidate);
  const parsed = AmountDescriptorSchema.safeParse(normalised);

  if (parsed.success) {
    return parsed.data;
  }

  if (typeof normalised === 'string' && normalised.trim().length > 0) {
    const fallback = normalised.trim().replace(/,/g, '');
    return {
      raw: fallback,
      bigint: /^[-+]?\d+$/.test(fallback) ? BigInt(fallback) : undefined,
    } satisfies NormalizedAmountDescriptor;
  }

  return { raw: '0' };
};

const resolveTokenAddress = (tokenCandidate: unknown): string | undefined => {
  if (!tokenCandidate) {
    return undefined;
  }

  if (typeof tokenCandidate === 'string') {
    return tokenCandidate;
  }

  if (typeof tokenCandidate === 'object') {
    const candidateWithPk = tokenCandidate as {
      publicKeyString?: unknown;
      toString?: () => string;
      keeta_address?: unknown;
      keetaAddress?: unknown;
      address?: unknown;
    };

    const normaliseCandidate = (value: unknown): string | undefined => {
      if (typeof value === 'string') {
        const trimmed = value.trim();
        return trimmed.length > 0 ? trimmed : undefined;
      }
      return undefined;
    };

    const { keeta_address: snakeKeetaAddress, keetaAddress: camelKeetaAddress, address } = candidateWithPk;

    const resolvedKeetaAddress =
      normaliseCandidate(snakeKeetaAddress) ??
      normaliseCandidate(camelKeetaAddress) ??
      normaliseCandidate(address);

    if (resolvedKeetaAddress) {
      return resolvedKeetaAddress;
    }

    const { publicKeyString } = candidateWithPk;

    if (typeof publicKeyString === 'string') {
      return publicKeyString;
    }

    if (publicKeyString && typeof (publicKeyString as { toString?: () => string }).toString === 'function') {
      const value = (publicKeyString as { toString: () => string }).toString();
      if (typeof value === 'string' && value.length > 0) {
        return value;
      }
    }

    if (typeof candidateWithPk.toString === 'function') {
      const value = candidateWithPk.toString();
      if (typeof value === 'string' && value !== '[object Object]') {
        return value;
      }
    }
  }

  return undefined;
};

const toAddressString = (candidate: unknown): string =>
  typeof candidate === 'string' ? candidate : resolveTokenAddress(candidate) ?? '';

const parseNumericOperationType = (candidate: unknown): number | null => {
  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    return candidate;
  }

  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (trimmed.length === 0) {
      return null;
    }

    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }

  return null;
};

const extractTokenAddress = (entry: HistoryEntryWithExtras): string => {
  // Only trust the operation's explicit token fields; defaulting to base token happens later
  const direct = (entry as { tokenAddress?: unknown }).tokenAddress ?? (entry as { token?: unknown }).token;
  let resolved = resolveTokenAddress(direct);
  if (resolved) {
    return resolved;
  }

  const effects = entry.effects && typeof entry.effects === 'object' ? (entry.effects as EffectsPayload) : undefined;
  if (effects) {
    const tokenLike =
      (effects as { token?: unknown }).token ??
      (effects as { account?: unknown }).account ??
      (effects as { target?: unknown }).target ??
      (effects as { identifier?: unknown }).identifier;
    resolved = resolveTokenAddress(tokenLike);
    if (resolved) {
      return resolved;
    }
  }

  return '';
};

const buildHistoryEntryKey = (entry: HistoryEntryWithExtras): string => {
  const { voteStaple, effects } = entry;
  const primaryBlock = voteStaple?.blocks?.[0];
  const primaryOperation = primaryBlock?.operations?.[0];

  const tokenAddress = extractTokenAddress(entry) ?? '';
  const fromAddress = toAddressString(primaryOperation?.from ?? effects?.from ?? entry.from);
  const toAddress = toAddressString(primaryOperation?.to ?? effects?.to ?? entry.to);
  const amountDescriptor = parseAmountDescriptor(primaryOperation?.amount ?? effects?.amount ?? entry.amount);

  const normalized = {
    id: entry.id ?? null,
    block: entry.block ?? null,
    timestamp: entry.timestamp ?? null,
    operationType: entry.operationType ?? null,
    tokenAddress,
    fromAddress,
    toAddress,
    amountRaw: amountDescriptor.raw,
  };

  return hashString(stableStringify(normalized));
};


const Activity = React.memo(function Activity() {

  const {
    accountPublicKey,
    baseTokenAddress,
    network,
    getTokenMetadata,
    buildTokenCacheKey
  } = useTokenService();
  const { formatBalance } = useTokenBalance();

  const isMountedRef = useRef(true);

  const accountPublicKeyLower = accountPublicKey.toLowerCase();
  const tokenCacheKey = buildTokenCacheKey(accountPublicKeyLower);

  // Live query from IndexedDB
  const dbHistory = useLiveQuery(async () => {
    if (!accountPublicKeyLower) return [];

    return await db.history
      .where('[network+accountAddress]')
      .equals([network, accountPublicKeyLower])
      .reverse()
      .sortBy('timestamp');
  }, [network, accountPublicKeyLower]);

  const historyEntries = useMemo(() => {
    if (!dbHistory) return [];
    return dbHistory.map(item => item.data as HistoryEntry);
  }, [dbHistory]);


  const [tokenInfoMap, setTokenInfoMap] = useState<TokenInfoMap>(() => hydrateTokenInfoFromCache(tokenCacheKey));

  // Removed manual history state management in favor of derived state from DB
  const historyEntriesRef = useRef<HistoryEntry[]>([]);

  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    historyEntriesRef.current = historyEntries;
    if (historyEntries.length > 0) {
      setLoading(false);
    }
  }, [historyEntries]);

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);



  const deferredHistoryEntries = useDeferredValue(historyEntries);
  const shouldShowSkeleton = loading;

  // Trigger background sync on mount
  useEffect(() => {
    if (accountPublicKeyLower) {
      chrome.runtime.sendMessage({ type: 'SYNC_HISTORY' });
    }
  }, [accountPublicKeyLower]);

  // Ensure token metadata for visible entries
  useEffect(() => {
    if (historyEntries.length === 0) return;

    const missingTokens = new Set<string>();

    const isIncompleteTokenInfo = (info: TokenInfo | undefined): boolean => {
      if (!info) return true;
      if (!info.ticker && info.decimals === 0) return true;
      if (Number.isNaN(info.decimals)) return true;
      return false;
    };

    // Always include baseToken if not in map
    if (baseTokenAddress) {
      const baseInfo = tokenInfoMap[baseTokenAddress];
      if (isIncompleteTokenInfo(baseInfo)) {
        missingTokens.add(baseTokenAddress);
      }
    }

    historyEntries.forEach((entry) => {
      const resolvedToken = extractTokenAddress(entry as HistoryEntryWithExtras);
      if (!resolvedToken) return;
      const existing = tokenInfoMap[resolvedToken];
      const isBase = Boolean(baseTokenAddress && resolvedToken === baseTokenAddress);
      const looksLikeBaseTicker = existing && existing.ticker === 'KTA';
      if ((isIncompleteTokenInfo(existing) || (!isBase && looksLikeBaseTicker)) && !missingTokens.has(resolvedToken)) {
        missingTokens.add(resolvedToken);
      }
    });

    if (isDevelopment && missingTokens.size > 0) {
      debugLog('Activity: Missing token metadata detected', {
        historyEntriesLength: historyEntries.length,
        baseTokenAddress,
        tokenCacheKey,
        missingTokens: Array.from(missingTokens),
      });
    }

    if (missingTokens.size > 0) {
      // We can trigger a fetch or just let the existing ensureTokenMetadata handle it if we keep it.
      // For now, let's rely on the existing ensureTokenMetadata logic if we keep it, or simplify it.
      // The original ensureTokenMetadata was complex.
      // Let's just use a simple effect to fetch missing metadata.

      const fetchMissing = async () => {
        if (!getTokenMetadata) return;

        const newInfoMap = { ...tokenInfoMap };
        let changed = false;

        await Promise.all(
          Array.from(missingTokens).map(async (address) => {
            try {
              if (isDevelopment) {
                debugLog('Activity: Fetching token metadata', {
                  address,
                  baseTokenAddress,
                  tokenCacheKey,
                  existing: tokenInfoMap[address] ?? null,
                });
              }

              const processed = await processTokenMetadata(
                address,
                undefined,
                undefined,
                baseTokenAddress,
                getTokenMetadata,
              );

              if (isDevelopment) {
                debugLog('Activity: Token metadata processed', {
                  address,
                  ticker: processed.ticker,
                  decimals: processed.decimals,
                  fieldType: processed.fieldType,
                  name: processed.name,
                  isBaseToken: processed.isBaseToken,
                  isMalformed: processed.isMalformed,
                });
              }

              newInfoMap[address] = {
                ticker: processed.ticker,
                decimals: processed.decimals,
                fieldType: processed.fieldType,
                name: processed.name,
                metadata: processed.metadata,
              };
              changed = true;
            } catch (e) {
              if (isDevelopment) {
                debugLog('Activity: Failed to fetch token metadata', {
                  address,
                  error: e instanceof Error ? e.message : String(e),
                });
              }
            }
          }),
        );

        if (changed) {
          setTokenInfoMap(newInfoMap);
          persistTokenInfoToCache(tokenCacheKey, newInfoMap);
        }
      };

      void fetchMissing();
    }
  }, [historyEntries, baseTokenAddress, getTokenMetadata, tokenCacheKey, tokenInfoMap]);

  // Legacy functions removed (ensureTokenMetadata, mergeHistoryRecords, preResolveAddresses, updateCaches)

  const timeAgo = useCallback((ts: number): string => {
    const diff = Date.now() - ts;
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return `${sec}s`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h`;
    const day = Math.floor(hr / 24);
    return `${day}d`;
  }, []);

  const toRow = useCallback((rec: HistoryEntry, infoMap: TokenInfoMap): ActivityRow => {
    const enriched = rec as HistoryEntryWithExtras;
    const effects = enriched.effects && typeof enriched.effects === 'object' ? (enriched.effects as EffectsPayload) : undefined;

    let operationType = rec.operationType || 'UNKNOWN';

    const typeCandidates: unknown[] = [
      rec.type,
      rec.operationType,
    ];
    let numericType: number | null = null;
    for (const candidate of typeCandidates) {
      const parsed = parseNumericOperationType(candidate);
      if (parsed !== null) {
        numericType = parsed;
        break;
      }
    }

    if (numericType !== null && !Number.isNaN(numericType)) {
      switch (numericType) {
        case 0:
          operationType = 'SEND';
          break;
        case 1:
          operationType = 'RECEIVE';
          break;
        case 2:
          operationType = 'CREATE_IDENTIFIER';
          break;
        case 3:
          operationType = 'SET_REP';
          break;
        case 4:
          operationType = 'TOKEN_ADMIN_MODIFY_BALANCE';
          break;
        case 6:
          operationType = 'TOKEN_ADMIN_SUPPLY';
          break;
        case 8:
          operationType = 'SET_INFO';
          break;
        case 9:
          operationType = 'UPDATE_PERMISSIONS';
          break;
        default:
          operationType = 'UNKNOWN';
          break;
      }
    }

    // Use only direct record amount
    const amountDescriptor = parseAmountDescriptor(rec.amount);

    let amountValue = amountDescriptor.bigint ?? 0n;

    let normalisedAmountValue =
      amountDescriptor.bigint !== undefined ? (amountValue < 0n ? -amountValue : amountValue) : 0n;
    let amountSign =
      amountDescriptor.bigint !== undefined
        ? amountValue > 0n
          ? 1
          : amountValue < 0n
            ? -1
            : 0
        : amountDescriptor.raw.startsWith('-')
          ? -1
          : isZeroLikeAmount(amountDescriptor.raw)
            ? 0
            : 1;
    let hasExactAmount = amountDescriptor.bigint !== undefined;
    const isDecimalStringAmount = typeof amountDescriptor.raw === 'string' && amountDescriptor.raw.includes('.');

    const formatUnsignedAmount = (token: TokenInfo): string => {
      if (isDecimalStringAmount && token.decimals === 0 && token.fieldType === 'decimals') {
        return '';
      }
      if (hasExactAmount && normalisedAmountValue > 0n) {
        return formatBalance(normalisedAmountValue, token.decimals, token.fieldType, token.ticker);
      }
      const unsignedRaw = amountDescriptor.raw.replace(/^[-+]/, '');
      return isZeroLikeAmount(unsignedRaw) ? '' : unsignedRaw;
    };

    const fromCandidates: unknown[] = [
      (rec as { senderAddress?: unknown }).senderAddress,
      rec.from,
    ];
    let rawFrom = '';
    for (const candidate of fromCandidates) {
      const resolved = toAddressString(candidate);
      if (resolved.length > 0) { rawFrom = resolved; break; }
    }

    const toCandidates: unknown[] = [
      (rec as { receiverAddress?: unknown }).receiverAddress,
      rec.to,
    ];
    let rawTo = '';
    for (const candidate of toCandidates) {
      const resolved = toAddressString(candidate);
      if (resolved.length > 0) { rawTo = resolved; break; }
    }

    if (!rawFrom && effects) {
      const senderFromEffects = deriveSenderFromEffects(effects, accountPublicKeyLower, rawTo);
      if (senderFromEffects && (!rawTo || senderFromEffects.toLowerCase() !== rawTo.toLowerCase())) {
        rawFrom = senderFromEffects;
      }
    }

    const tokenAddress = extractTokenAddress(enriched);

    const effectiveAdjustMethod: AdjustMethodName | undefined = amountSign < 0 ? 'SUBTRACT' : amountSign > 0 ? 'ADD' : undefined;

    // Token resolution: prefer explicit token, only treat as base token when it matches baseTokenAddress
    const isBaseToken = Boolean(baseTokenAddress && tokenAddress && tokenAddress === baseTokenAddress);
    const effectiveTokenAddress = tokenAddress || '';

    let displayTokenInfo: TokenInfo = effectiveTokenAddress
      ? (infoMap[effectiveTokenAddress] ?? (isBaseToken
        ? { decimals: 9, fieldType: 'decimalPlaces' as TokenFieldType, ticker: 'KTA' }
        : createDefaultTokenInfo(effectiveTokenAddress)))
      : createDefaultTokenInfo();

    // Defensive fallback: for non-base tokens with no metadata (decimals 0 and empty ticker),
    // fall back to address-derived defaults so they don't appear blank in Activity.
    if (!isBaseToken && effectiveTokenAddress && displayTokenInfo.decimals === 0 && !displayTokenInfo.ticker) {
      const fallbackInfo = createDefaultTokenInfo(effectiveTokenAddress);
      if (isDevelopment) {
        debugLog('Activity: Applying fallback token info for non-base token', {
          tokenAddress: effectiveTokenAddress,
          originalTicker: displayTokenInfo.ticker,
          originalDecimals: displayTokenInfo.decimals,
          fallbackTicker: fallbackInfo.ticker,
          fallbackDecimals: fallbackInfo.decimals,
        });
      }
      displayTokenInfo = fallbackInfo;
    }

    const resolvedTokenAddress = tokenAddress || (baseTokenAddress ?? '');

    const shouldDeferFormatting = isDecimalStringAmount && displayTokenInfo.decimals === 0 && displayTokenInfo.fieldType === 'decimals';
    if (isDevelopment && shouldDeferFormatting && !didLogDeferMissingMeta) {
      debugLog('Activity: Deferring amount formatting due to missing token metadata', {
        tokenAddress: resolvedTokenAddress || tokenAddress || '(unknown)',
        decimals: displayTokenInfo.decimals,
        fieldType: displayTokenInfo.fieldType,
      });
      didLogDeferMissingMeta = true;
    }

    if (!hasExactAmount && isDecimalStringAmount && !shouldDeferFormatting) {
      const parsedValue = (() => {
        try {
          return parseDecimalStringToBigInt(
            amountDescriptor.raw,
            displayTokenInfo.decimals,
            displayTokenInfo.fieldType,
          );
        } catch {
          return undefined;
        }
      })();
      if (parsedValue !== undefined) {
        amountValue = parsedValue;
        normalisedAmountValue = amountValue < 0n ? -amountValue : amountValue;
        amountSign = amountValue > 0n ? 1 : amountValue < 0n ? -1 : 0;
        hasExactAmount = true;
      }
    }

    const isReceived = rawTo ? rawTo.toLowerCase() === accountPublicKeyLower : false;
    const ts = typeof rec.timestamp === 'number' ? rec.timestamp : Date.now();
    const age = timeAgo(ts);

    let type: string = 'UNKNOWN';
    switch (operationType) {
      case 'CREATE_IDENTIFIER':
        type = 'CREATE_IDENTIFIER';
        break;
      case 'TOKEN_ADMIN_MODIFY_BALANCE':
        // Treat minted as Received to simplify user-facing terminology
        type = effectiveAdjustMethod === 'SUBTRACT' ? 'Burned' : 'Received';
        break;
      case 'TOKEN_ADMIN_SUPPLY':
        type = effectiveAdjustMethod === 'SUBTRACT' ? 'Supply Decreased' : 'Supply Increased';
        break;
      case 'SET_REP':
        type = 'Updated';
        break;
      case 'SET_INFO':
        type = 'Token Updated';
        break;
      case 'UPDATE_PERMISSIONS':
        type = 'Permissions Updated';
        break;
      case 'SEND':
        type = isReceived ? 'Received' : 'Sent';
        break;
      case 'RECEIVE':
        type = 'Received';
        break;
      default:
        type = operationType || 'Transaction';
        break;
    }

    let amountStr = '';
    const formattedUnsigned = hasExactAmount && normalisedAmountValue > 0n
      ? formatUnsignedAmount(displayTokenInfo)
      : '';

    if (formattedUnsigned) {
      const prefix = type === 'Sent' ? '-' : type === 'Received' ? '+' : (type === 'Network Fees' || type === 'Token Creation Fee') ? '-' : '';
      amountStr = prefix ? `${prefix}${formattedUnsigned}` : formattedUnsigned;
    } else {
      if (!shouldDeferFormatting) {
        const signForRaw = type === 'Sent' ? -1 : type === 'Received' ? 1 : (type === 'Network Fees' || type === 'Token Creation Fee') ? -1 : 0;
        amountStr = signForRaw !== 0 ? buildSignedRawAmount(signForRaw, amountDescriptor.raw) : amountDescriptor.raw;
      } else {
        amountStr = '';
      }
    }

    // Determine signed value for aggregation based on operation type
    const magnitudeForAgg = hasExactAmount ? normalisedAmountValue : 0n;
    let signedForAggregation: bigint = 0n;
    switch (type) {
      case 'Sent':
      case 'Network Fees':
      case 'Token Creation Fee':
      case 'Burned':
      case 'Supply Decreased':
        signedForAggregation = -magnitudeForAgg;
        break;
      case 'Received':
      case 'Minted':
      case 'Supply Increased':
      case 'CREATE_IDENTIFIER':
        signedForAggregation = magnitudeForAgg;
        break;
      default:
        signedForAggregation = 0n; // Non-value or info operations don't affect totals
        break;
    }

    const metadata: ActivityRowMetadata = {
      isMerged: false,
      operationCount: 1,
      rawAmount: signedForAggregation,
      rawAmountText: !hasExactAmount && isDecimalStringAmount ? amountDescriptor.raw : undefined,
      tokenAddress: resolvedTokenAddress || undefined,
      tokenDecimals: displayTokenInfo.decimals,
      tokenFieldType: displayTokenInfo.fieldType,
      timestamp: ts,
    };

    const row: ActivityRow = {
      id: rec.id || buildHistoryEntryKey(enriched),
      type,
      age,
      from: rawFrom,
      to: rawTo,
      amount: amountStr,
      tokenTicker: displayTokenInfo.ticker,
      block: rec.block,
      incoming: isReceived,
      operationType,
      metadata,
    };

    if (isDevelopment) {
      debugLog('Activity: Row constructed', {
        id: row.id,
        type: row.type,
        operationType: row.operationType,
        from: row.from,
        to: row.to,
        amount: row.amount,
        tokenTicker: row.tokenTicker,
        tokenAddress: metadata.tokenAddress,
        tokenDecimals: metadata.tokenDecimals,
        tokenFieldType: metadata.tokenFieldType,
        isReceived,
        isBaseToken: Boolean(baseTokenAddress && (metadata.tokenAddress === baseTokenAddress)),
      });
    }

    return row;
  }, [accountPublicKeyLower, baseTokenAddress, formatBalance, timeAgo]);

  // Legacy data loading logic removed (hydrateFromCache, loadInitialHistory, loadMoreHistory, storage listener)


  const rows = useMemo(() => {
    debugLog('Activity: Computing rows', {
      historyEntriesLength: deferredHistoryEntries.length,
      tokenInfoMapKeys: Object.keys(tokenInfoMap).length,
      loading
    });

    if (!deferredHistoryEntries.length) {
      debugLog('Activity: No history entries, returning empty rows');
      return [] as ActivityRow[];
    }

    // First, convert history entries to base rows
    const baseRows = deferredHistoryEntries
      .map((entry) => toRow(entry, tokenInfoMap))
      .filter(row => {
        const isFee = row.type === 'Network Fees' || row.type === 'Token Creation Fee';
        if (row.type === 'Sent') {
          // Keep this clean for now
        }
        return !isFee;
      });

    return baseRows;
  }, [deferredHistoryEntries, toRow, tokenInfoMap, loading]);

  const rowResetKey = useMemo(() => {
    if (!rows.length) {
      return 'empty';
    }

    const firstRow = rows[0];
    return firstRow.id ?? `${firstRow.block ?? ''}:${firstRow.type}`;
  }, [rows]);

  const {
    visibleItems: visibleRows,
    hasMore: hasMoreRows,
    loadMore: _loadMoreRows,
    isLoadingMore: isLoadingMoreRows,
    containerRef: activityContainerRef,
    sentinelRef: activitySentinelRef,
  } = useProgressiveList(rows, {
    initialCount: ACTIVITY_PAGE_DEPTH,
    batchSize: ACTIVITY_PAGE_DEPTH,
    resetKey: rowResetKey,
  });

  const accountBase = useMemo(() => {
    return network === 'main'
      ? 'https://explorer.keeta.com/account/'
      : 'https://explorer.test.keeta.com/account/';
  }, [network]);

  const blockBase = useMemo(() => {
    return network === 'main'
      ? 'https://explorer.keeta.com/block/'
      : 'https://explorer.test.keeta.com/block/';
  }, [network]);

  const ActivityCardSkeleton: React.FC = () => (
    <SkeletonCard
      className="activity-card activity-card--skeleton"
      iconSkeleton={true}
      metaSkeletons={2}
      amountSkeleton={true}
    />
  );

  const renderActivityCard = useCallback((row: ActivityRow, index: number) => {
    const isInfoOperation = ['Token Updated', 'Updated', 'Permissions Updated'].includes(row.type);
    const isFeeOperation = row.metadata?.isFee ?? false;
    const isTokenOperation = !isFeeOperation && [
      'CREATE_IDENTIFIER',
      'Minted',
      'Burned',
      'Supply Increased',
      'Supply Decreased',
      'Token Creation Fee',
    ].includes(row.type);

    // Check if this is a merged operation from vote staple
    const isMerged = row.metadata?.isMerged ?? false;
    const operationCount = row.metadata?.operationCount ?? 1;

    // Determine operation category for styling
    const operationCategory = isFeeOperation
      ? 'fee'
      : isTokenOperation
        ? 'token'
        : isInfoOperation
          ? 'info'
          : 'standard';

    const rawAmountText = row.amount?.trim() ?? '';
    const amountWithoutSign = rawAmountText.replace(/^[+-]/, '').replace(/,/g, '');
    const isZeroAmount = amountWithoutSign.length > 0 && /^0*(?:\.0+)?$/.test(amountWithoutSign);
    const shouldShowAmount = rawAmountText.length > 0 && !isZeroAmount;

    if (isDevelopment) {
      secureLogger.debug('ActivityCard.render', {
        type: row.type,
        amount: row.amount,
        tokenTicker: row.tokenTicker,
        from: row.from,
        to: row.to,
        metadata: {
          tokenAddress: row.metadata?.tokenAddress,
          tokenDecimals: row.metadata?.tokenDecimals,
          rawAmount: row.metadata?.rawAmount?.toString(),
        },
        shouldShowAmount,
      });
    }

    const handleActivityClick = (event: React.MouseEvent | React.KeyboardEvent) => {
      // Prevent card click if the box icon was clicked (it has its own handler)
      if ((event.target as Element).closest('.activity-card-block')) {
        return;
      }

      // Navigate to activity details or open explorer
      if (row.block) {
        const explorerUrl = `${blockBase}${row.block}`;
        window.open(explorerUrl, '_blank', 'noopener,noreferrer');
      }
    };

    return (
      <div
        className="activity-card activity-card--clickable"
        key={row.id || row.block || `activity-${index}`}
        data-operation-type={operationCategory}
        data-merged={isMerged}
        data-activity-id={row.id}
        onClick={handleActivityClick}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleActivityClick(e);
          }
        }}
      >
        <div className="activity-card-icon">
          {getOperationIcon(row.operationType || 'UNKNOWN', row.type, row.incoming)}
        </div>
        <div className="activity-card-meta">
          <div className="activity-card-type">
            <span
              className="activity-card-operation"
              data-type={row.type}
            >
              {row.type}
              {isMerged && operationCount > 1 && (
                <span className="activity-card-merged-indicator" title={`Merged ${operationCount} operations`}>
                  {' '}({operationCount})
                </span>
              )}
            </span>
            <span className="activity-card-age">{row.age}</span>
          </div>
          <div className="activity-card-addresses">
            {/* Token Operations - Show token information */}
            {isTokenOperation && row.to && row.type !== 'Token Creation Fee' && (
              <div className="activity-card-address">
                <span className="activity-card-label">
                  {row.type === 'Token Creation Fee' ? 'Purpose:' : 'Token:'}
                </span>
                <span className="activity-card-text" title={row.to}>
                  {row.to.startsWith('Token:') ? row.to.replace('Token: ', '') : row.to}
                </span>
              </div>
            )}

            {/* Info Operations - Show what was updated */}
            {isInfoOperation && row.to && (
              <div className="activity-card-address">
                <span className="activity-card-label">Target:</span>
                <span className="activity-card-text" title={row.to}>
                  {row.to.startsWith('Token:') ? row.to.replace('Token: ', '') : row.to}
                </span>
              </div>
            )}


            {/* Standard Send/Receive operations */}
            {row.type === 'Received' && (
              <>
                {(() => {
                  const sender = row.from?.trim() || row.metadata?.labelHint;
                  if (!sender) {
                    return null;
                  }

                  const displayValue = sender.startsWith('keeta_')
                    ? sender.length <= 8
                      ? sender
                      : `${sender.slice(0, 4)}...${sender.slice(-4)}`
                    : sender;

                  const senderHref = sender.startsWith('keeta_') ? `${accountBase}${sender}` : undefined;

                  return (
                    <div className="activity-card-address">
                      <span className="activity-card-label">From:</span>
                      {/* Infinite scroll trigger removed for now, relying on background sync */}
                      {senderHref ? (
                        <a
                          href={senderHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="activity-card-link"
                          title={sender}
                        >
                          {displayValue}
                        </a>
                      ) : (
                        <span className="activity-card-text" title={sender}>
                          {displayValue}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </>
            )}
            {row.type === 'Sent' && (
              <>
                {row.to && (
                  <div className="activity-card-address">
                    <span className="activity-card-label">To:</span>
                    <a
                      href={`${accountBase}${row.to}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="activity-card-link"
                      title={row.to}
                    >
                      {row.to.length <= 8 ? row.to : `${row.to.slice(0, 4)}...${row.to.slice(-4)}`}
                    </a>
                  </div>
                )}
              </>
            )}

            {/* Fallback for other operations with from/to */}
            {!isFeeOperation && !['Sent', 'Received', ...['Created', 'Minted', 'Burned', 'Supply Increased', 'Supply Decreased', 'Updated', 'Permissions Updated', 'Token Updated', 'Token Permissions Updated']].includes(row.type) && row.from && (
              <div className="activity-card-address">
                <span className="activity-card-label">From:</span>
                <a
                  href={`${accountBase}${row.from}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="activity-card-link"
                  title={row.from}
                >
                  {row.from.length <= 8 ? row.from : `${row.from.slice(0, 4)}...${row.from.slice(-4)}`}
                </a>
              </div>
            )}
            {!isFeeOperation && !['Sent', 'Received', ...['Created', 'Minted', 'Burned', 'Supply Increased', 'Supply Decreased', 'Updated', 'Permissions Updated', 'Token Updated', 'Token Permissions Updated']].includes(row.type) && row.to && (
              <div className="activity-card-address">
                <span className="activity-card-label">To:</span>
                {row.to.startsWith('Token:') ? (
                  <span className="activity-card-text" title={row.to}>
                    {row.to.length > 15 ? `${row.to.slice(0, 15)}...` : row.to}
                  </span>
                ) : (
                  <a
                    href={`${accountBase}${row.to}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="activity-card-link"
                    title={row.to}
                  >
                    {row.to.length <= 8 ? row.to : `${row.to.slice(0, 4)}...${row.to.slice(-4)}`}
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="activity-card-amount">
          <div
            className={`activity-card-amount-value ${!shouldShowAmount
              ? 'text-gray-400'
              : row.amount.startsWith('+')
                ? 'text-green-400'
                : 'text-red-400'
              }`}
          >
            {shouldShowAmount ? (
              row.metadata?.amountFragments && row.metadata.amountFragments.length > 0 ? (
                <>
                  {row.metadata.amountFragments.map((frag, i) => (
                    frag.isTicker ? (
                      <span key={`frag-${i}`} className="activity-card-token">{frag.value}</span>
                    ) : (
                      <span key={`frag-${i}`}>{frag.value}</span>
                    )
                  ))}
                </>
              ) : (
                <>
                  <span>{row.amount}</span>
                  {row.tokenTicker && !row.amount.includes(row.tokenTicker) && (
                    <span className="activity-card-token">{row.tokenTicker}</span>
                  )}
                </>
              )
            ) : (
              <span className="activity-card-token" aria-hidden="true">—</span>
            )}
          </div>
          {row.block && (
            <a
              href={`${blockBase}${row.block}`}
              target="_blank"
              rel="noopener noreferrer"
              className="activity-card-block"
              title={`View block ${row.block}`}
            >
              <SquareArrowOutUpRight className="w-4 h-4" />
            </a>
          )}
        </div>
      </div>
    );
  }, [accountBase, blockBase]);

  const skeletonItems = useMemo(
    () =>
      Array.from({ length: 6 }, (_, index) => (
        <ActivityCardSkeleton key={`activity-skeleton-${index}`} />
      )),
    [],
  );
  // Removed cache invalidation effect

  debugLog('Activity: Rendering', {
    loading,
    rowsLength: rows.length,
    visibleRows: visibleRows.length,
    skeletonItemsLength: skeletonItems.length,
    shouldShowSkeleton,
    hasMoreRows,
    isLoadingMoreRows,
  });

  const loadingMore = isLoadingMoreRows;


  // handleLoadMoreClick removed

  return (
    <div className="virtualized-card-list activity-tab-container" ref={activityContainerRef}>
      <div className="activity-card-list" aria-live="polite">
        {shouldShowSkeleton ? (
          skeletonItems
        ) : rows.length === 0 ? (
          <div className="virtual-table-empty">No activity found</div>
        ) : (
          <>
            {visibleRows.map((row, idx) => renderActivityCard(row, idx))}
            {loadingMore ? <ActivityCardSkeleton /> : null}
            {hasMoreRows ? (
              <div ref={activitySentinelRef} className="virtualized-list-sentinel" aria-hidden="true" />
            ) : null}
            {/* Load More removed */}
            {!hasMoreRows && !loading ? (
              <div className="virtualized-list-end">No more activity</div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
});
export default Activity;
