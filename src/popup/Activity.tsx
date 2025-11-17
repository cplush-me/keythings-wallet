import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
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
import { safeParseJson } from '~/lib/safe-json';
import { z } from 'zod';
import stringify from 'fast-json-stable-stringify';
import type { HistoryRecord } from '@keetanetwork/wallet-core';
import { LRUCache } from '~/lib/cache/LRUCache';
import { scheduleChunks } from '~/lib/use-idle-tasks';
import { pLimit } from '~/lib/p-limit';

const isDevelopment = import.meta.env.DEV || process.env.NODE_ENV === 'development';

const debugLog = (...args: Parameters<typeof secureLogger.warn>) => {
  if (isDevelopment) {
    secureLogger.warn(...args);
  }
};

let didLogDeferMissingMeta = false;

const stableStringify = (value: unknown): string => stringify(value as never);

const jsonStringifySafe = (value: unknown): string =>
  JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v));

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

const HISTORY_CACHE_PREFIX = 'keeta.activityHistory';
const ACTIVITY_PAGE_DEPTH = 20;

const buildCacheKey = (accountId: string, network: 'test' | 'main'): string =>
  `${HISTORY_CACHE_PREFIX}:${network}:${accountId || 'anon'}`;

const ActivityCacheSchema = z.object({
  history: z.array(z.unknown()).optional(),
  cursor: z.string().nullable().optional(),
  hasMore: z.boolean().optional(),
});

type NormalizedAmountDescriptor = { raw: string; bigint?: bigint };

const normaliseAmountInput = (value: unknown): unknown => {
  if (value === null || value === undefined) {
    return '0';
  }

  if (typeof value === 'object') {
    const candidateValueOf = (value as { valueOf?: () => unknown }).valueOf;
    if (typeof candidateValueOf === 'function') {
      try {
        const primitive = candidateValueOf.call(value);
        if (primitive !== value) {
          return normaliseAmountInput(primitive);
        }
      } catch {
        // Ignore errors from custom valueOf implementations.
      }
    }

    const candidateToString = (value as { toString?: () => string }).toString;
    if (typeof candidateToString === 'function') {
      try {
        const rendered = candidateToString.call(value);
        if (typeof rendered === 'string' && rendered !== '[object Object]') {
          return rendered;
        }
      } catch {
        // Ignore errors from custom toString implementations.
      }
    }
  }

  return value;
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

interface SerializedHistoryEntry {
  id?: string;
  block?: string;
  to?: string;
  from?: string;
  amount?: string;
  token?: string;
  timestamp?: number;
  operationType?: string;
  operationSend?: unknown;
  operationReceive?: unknown;
  operationForward?: unknown;
  operationSender?: unknown;
  operationRecipient?: unknown;
  voteStaple?: unknown;
  effects?: unknown;
  blockAccount?: string;
  blockDate?: number;
  senderAddress?: string | null;
  receiverAddress?: string | null;
}

interface ActivityCachePayload {
  serializedHistory: SerializedHistoryEntry[];
  tokenInfo: TokenInfoMap;
  cursor: string | null;
  hasMore: boolean;
}

// LRU cache: max 3 accounts per network, 30min TTL
const activityMemoryCache = new LRUCache<string, ActivityCachePayload>({
  max: 3,
  ttlMs: 30 * 60 * 1000, // 30 minutes
});

const deserializeHistoryEntries = (entries?: SerializedHistoryEntry[]): HistoryEntry[] => {
  if (!Array.isArray(entries)) {
    return [];
  }

  return entries.map((entry) => {
    const result: HistoryEntry = {
      id: entry.id,
      block: entry.block,
      to: entry.to,
      from: entry.from,
      amount: entry.amount,
      token: entry.token,
      timestamp: entry.timestamp,
      operationType: entry.operationType,
      operationSend: (entry as { operationSend?: unknown }).operationSend,
      operationReceive: (entry as { operationReceive?: unknown }).operationReceive,
      operationForward: (entry as { operationForward?: unknown }).operationForward,
      operationSender: (entry as { operationSender?: unknown }).operationSender,
      operationRecipient: (entry as { operationRecipient?: unknown }).operationRecipient,
      blockAccount: (entry as { blockAccount?: string }).blockAccount,
      blockDate: (entry as { blockDate?: number }).blockDate,
    };

    const vs = (entry as { voteStaple?: unknown }).voteStaple;
    if (vs === null) result.voteStaple = null;
    else if (typeof vs === 'object' && vs !== null) result.voteStaple = vs as VoteStaplePayload;

    const ef = (entry as { effects?: unknown }).effects;
    if (ef === null) result.effects = null;
    else if (typeof ef === 'object' && ef !== null) result.effects = ef as EffectsPayload;

    const senderAddressCandidate = (entry as { senderAddress?: unknown }).senderAddress;
    if (senderAddressCandidate === null) {
      result.senderAddress = null;
    } else {
      const normalisedSender = toAddressString(senderAddressCandidate);
      if (normalisedSender.length > 0) {
        result.senderAddress = normalisedSender;
      }
    }

    const receiverAddressCandidate = (entry as { receiverAddress?: unknown }).receiverAddress;
    if (receiverAddressCandidate === null) {
      result.receiverAddress = null;
    } else {
      const normalisedReceiver = toAddressString(receiverAddressCandidate);
      if (normalisedReceiver.length > 0) {
        result.receiverAddress = normalisedReceiver;
      }
    }

    return result;
  });
};

const serializeHistoryEntry = (entry: HistoryEntry): SerializedHistoryEntry => {
  const amountDescriptor = parseAmountDescriptor(entry.amount);
  const normaliseAddressField = (value: unknown): string | null => {
    if (value === null) {
      return null;
    }
    const normalised = toAddressString(value);
    return normalised.length > 0 ? normalised : null;
  };
  return {
    id: entry.id,
    block: entry.block,
    to: toAddressString(entry.to),
    from: toAddressString(entry.from),
    amount: amountDescriptor.raw,
    token: resolveTokenAddress(entry.token),
    timestamp: entry.timestamp,
    operationType: entry.operationType,
    operationSend: entry.operationSend,
    operationReceive: entry.operationReceive,
    operationForward: entry.operationForward,
    operationSender: entry.operationSender,
    operationRecipient: entry.operationRecipient,
    voteStaple: entry.voteStaple,
    effects: entry.effects,
    blockAccount: typeof entry.blockAccount === 'string' ? entry.blockAccount : undefined,
    blockDate: typeof entry.blockDate === 'number' ? entry.blockDate : undefined,
    senderAddress: normaliseAddressField(entry.senderAddress),
    receiverAddress: normaliseAddressField(entry.receiverAddress),
  };
};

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

const extractTokenAddress = (entry: HistoryEntryWithExtras): string => {
  // Only trust the operation's explicit token fields; defaulting to base token happens later
  const direct = (entry as { tokenAddress?: unknown }).tokenAddress ?? (entry as { token?: unknown }).token;
  const resolved = resolveTokenAddress(direct);
  return resolved || '';
};

const collectTokenDetailsFromHistory = (entries: HistoryEntry[]): Map<string, { metadata?: string }> => {
  const details = new Map<string, { metadata?: string }>();

  for (const entry of entries) {
    const enriched = entry as HistoryEntryWithExtras;
    const tokenAddress = extractTokenAddress(enriched);
    if (!tokenAddress) {
      continue;
    }

    const existing = details.get(tokenAddress);
    if (existing && existing.metadata) {
      continue;
    }

    const primaryBlock = enriched.voteStaple?.blocks?.[0];
    const primaryOperation = primaryBlock?.operations?.[0];
    const metadataCandidate =
      primaryOperation && typeof primaryOperation === 'object'
        ? (primaryOperation as { metadata?: unknown }).metadata
        : undefined;

    if (!existing) {
      details.set(tokenAddress, {
        metadata: typeof metadataCandidate === 'string' ? metadataCandidate : undefined,
      });
    } else if (!existing.metadata && typeof metadataCandidate === 'string') {
      existing.metadata = metadataCandidate;
    }
  }

  return details;
};

const hasCompleteTokenMetadata = (entries: HistoryEntry[], infoMap: TokenInfoMap): boolean => {
  if (entries.length === 0) {
    return false;
  }

  const tokenAddresses = collectTokenDetailsFromHistory(entries);

  if (tokenAddresses.size === 0) {
    return true;
  }

  return Array.from(tokenAddresses.keys()).every((address) => Boolean(infoMap[address]));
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

const buildHistoryEntryFingerprint = (entry: HistoryEntryWithExtras): string => {
  const serialized = serializeHistoryEntry(entry);

  const normalized = {
    id: serialized.id ?? null,
    block: serialized.block ?? null,
    timestamp: serialized.timestamp ?? null,
    operationType: serialized.operationType ?? null,
    token: serialized.token ?? null,
    from: serialized.from ?? '',
    to: serialized.to ?? '',
    amount: serialized.amount ?? '0',
  };

  return hashString(stableStringify(normalized));
};

const normalizeHistoryRecords = (records: HistoryRecord[]): HistoryEntry[] =>
  deserializeHistoryEntries(records as unknown as SerializedHistoryEntry[]);

const buildEntryKeySet = (entries: HistoryEntry[]): Set<string> => {
  const keys = new Set<string>();
  for (const entry of entries) {
    keys.add(buildHistoryEntryKey(entry as HistoryEntryWithExtras));
  }
  return keys;
};

const buildEntryFingerprintSet = (entries: HistoryEntry[]): Set<string> => {
  const fingerprints = new Set<string>();
  for (const entry of entries) {
    fingerprints.add(buildHistoryEntryFingerprint(entry as HistoryEntryWithExtras));
  }
  return fingerprints;
};

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const mergeRecordValues = (
  target: Record<string, unknown>,
  source: Record<string, unknown>,
  seen: WeakSet<object>,
): void => {
  if (seen.has(source)) {
    return;
  }
  seen.add(source);

  for (const [key, value] of Object.entries(source)) {
    if (value === undefined || value === null) {
      continue;
    }

    const existing = target[key];
    const existingIsEmpty =
      existing === undefined ||
      existing === null ||
      (typeof existing === 'string' && existing.trim().length === 0);

    if (existingIsEmpty) {
      target[key] = value;
      continue;
    }

    if (isPlainRecord(existing) && isPlainRecord(value)) {
      mergeRecordValues(existing, value, seen);
    }
  }
};

const mergeHistoryEntryDetails = (target: HistoryEntry, source: HistoryEntry): void => {
  mergeRecordValues(
    target as Record<string, unknown>,
    source as Record<string, unknown>,
    new WeakSet<object>(),
  );
};

const mergeSortedHistory = (existing: HistoryEntry[], incoming: HistoryEntry[]): HistoryEntry[] => {
  if (incoming.length === 0) {
    return [...existing];
  }

  const sortedIncoming = [...incoming].sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));

  if (existing.length === 0) {
    return sortedIncoming;
  }
  const result: HistoryEntry[] = [];

  let existingIndex = 0;
  let incomingIndex = 0;

  while (existingIndex < existing.length && incomingIndex < sortedIncoming.length) {
    const existingEntry = existing[existingIndex];
    const incomingEntry = sortedIncoming[incomingIndex];

    const existingTimestamp = existingEntry.timestamp ?? 0;
    const incomingTimestamp = incomingEntry.timestamp ?? 0;

    if (incomingTimestamp >= existingTimestamp) {
      result.push(incomingEntry);
      incomingIndex += 1;
    } else {
      result.push(existingEntry);
      existingIndex += 1;
    }
  }

  while (incomingIndex < sortedIncoming.length) {
    result.push(sortedIncoming[incomingIndex]);
    incomingIndex += 1;
  }

  while (existingIndex < existing.length) {
    result.push(existing[existingIndex]);
    existingIndex += 1;
  }

  return result;
};

// The custom vote staple processing is now handled by Keeta SDK's filterStapleOperations
// No need for custom processVoteStaples function

// Custom vote staple processing functions removed - now using Keeta SDK's filterStapleOperations


const Activity = React.memo(function Activity() {
  const { account, history: fetchHistory } = useKeeta(
    state => ({ account: state.account, history: state.history }),
    shallow,
  );
  const {
    accountPublicKey,
    baseTokenAddress,
    network,
    getTokenMetadata,
    buildTokenCacheKey
  } = useTokenService();
  const { formatBalance } = useTokenBalance();

  const isMountedRef = useRef(true);
  const activeRequestRef = useRef(0);
  const baseTokenMetadataRequestRef = useRef(0);

  const accountPublicKeyLower = accountPublicKey.toLowerCase();
  const cacheKey = buildCacheKey(accountPublicKeyLower, network);
  const tokenCacheKey = buildTokenCacheKey(accountPublicKeyLower);

  const { payload: initialCachePayload, metadataComplete: initialMetadataComplete } = useMemo(() => {
    // Deserialize helper
    const deserializePayload = (payload: ActivityCachePayload): { history: HistoryEntry[]; payload: ActivityCachePayload } => {
      const history = deserializeHistoryEntries(payload.serializedHistory);
      return { history, payload };
    };

    const buildResult = (payload: ActivityCachePayload) => {
      const { history } = deserializePayload(payload);
      return {
        payload,
        metadataComplete: hasCompleteTokenMetadata(history, payload.tokenInfo),
      };
    };

    const memoryEntry = activityMemoryCache.get(cacheKey);
    if (memoryEntry) {
      return buildResult(memoryEntry);
    }

    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(cacheKey);
      if (raw) {
        const parsedResult = safeParseJson(raw, ActivityCacheSchema, 'Activity.initialCacheHydration');
        if (parsedResult.success) {
          const serializedHistory = Array.isArray(parsedResult.data.history) ? parsedResult.data.history : [];
          const infoMap = hydrateTokenInfoFromCache(tokenCacheKey);

          const payload: ActivityCachePayload = {
            serializedHistory: serializedHistory as SerializedHistoryEntry[],
            tokenInfo: infoMap,
            cursor: typeof parsedResult.data.cursor === 'string' ? parsedResult.data.cursor : null,
            hasMore: typeof parsedResult.data.hasMore === 'boolean' ? parsedResult.data.hasMore : true,
          };

          activityMemoryCache.set(cacheKey, payload);

          return buildResult(payload);
        }
      }
    }

    return {
      payload: {
        serializedHistory: [],
        tokenInfo: {},
        cursor: null,
        hasMore: true,
      },
      metadataComplete: false,
    };
  }, [cacheKey, tokenCacheKey]);

  const initialHistoryKeySet = useMemo(() => {
    const history = deserializeHistoryEntries(initialCachePayload.serializedHistory);
    return buildEntryKeySet(history);
  }, [initialCachePayload.serializedHistory]);
  const initialHistoryFingerprintSet = useMemo(
    () => {
      const history = deserializeHistoryEntries(initialCachePayload.serializedHistory);
      return buildEntryFingerprintSet(history);
    },
    [initialCachePayload.serializedHistory],
  );

  const tokenInfoCache = useRef<TokenInfoMap>(initialCachePayload.tokenInfo);
  const [tokenInfoMap, setTokenInfoMap] = useState<TokenInfoMap>(() => initialCachePayload.tokenInfo);
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>(() => {
    return deserializeHistoryEntries(initialCachePayload.serializedHistory);
  });
  const historyEntriesRef = useRef<HistoryEntry[]>(deserializeHistoryEntries(initialCachePayload.serializedHistory));
  const historyEntryKeysRef = useRef<Set<string>>(new Set(initialHistoryKeySet));
  const historyEntryFingerprintsRef = useRef<Set<string>>(new Set(initialHistoryFingerprintSet));
  const cachePayloadRef = useRef<{ key: string; payload: string } | null>(null);
  const [, setHistoryCursor] = useState<string | null>(() => initialCachePayload.cursor);
  const historyCursorRef = useRef<string | null>(initialCachePayload.cursor);
  const [hasMoreHistory, setHasMoreHistory] = useState<boolean>(() => initialCachePayload.hasMore);
  const deferredHistoryEntries = useDeferredValue(historyEntries);
  const lastActivityEventTimestampRef = useRef<number>(0);
  const [loading, setLoading] = useState<boolean>(() => !initialMetadataComplete);
  const [hasResolvedHistory, setHasResolvedHistory] = useState<boolean>(
    () => initialMetadataComplete && initialCachePayload.serializedHistory.length > 0,
  );
  const [isFetchingHistoryPage, setIsFetchingHistoryPage] = useState(false);
  const [pendingLocalLoad, setPendingLocalLoad] = useState(false);
  const appendRequestRef = useRef(0);

  useEffect(() => {
    historyEntriesRef.current = historyEntries;
  }, [historyEntries]);

  useEffect(() => {
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const hasAccount = Boolean(account);

  const resetState = useCallback((shouldApply?: () => boolean) => {
    const canApply = shouldApply ? shouldApply() : isMountedRef.current;
    if (!canApply) {
      return;
    }

    tokenInfoCache.current = {};
    setTokenInfoMap({});
    setHistoryEntries([]);
    historyEntriesRef.current = [];
    historyEntryKeysRef.current = new Set();
    historyEntryFingerprintsRef.current = new Set();
    setHistoryCursor(null);
    historyCursorRef.current = null;
    setHasMoreHistory(true);
    setHasResolvedHistory(false);
    setLoading(true); // Reset loading state when resetting
    setIsFetchingHistoryPage(false);
    setPendingLocalLoad(false);
  }, []);

  const ensureTokenMetadata = useCallback(
    async (entries: HistoryEntry[]): Promise<TokenInfoMap> => {
      const infoMap: TokenInfoMap = { ...tokenInfoCache.current };

      const tokenDetails = collectTokenDetailsFromHistory(entries);

      if (baseTokenAddress && baseTokenAddress.length > 0 && !tokenDetails.has(baseTokenAddress)) {
        tokenDetails.set(baseTokenAddress, { metadata: undefined });
      }

      const tokensToFetch = Array.from(tokenDetails.entries()).filter(([address]) => !infoMap[address]);

      if (tokensToFetch.length === 0) {
        return infoMap;
      }

      if (getTokenMetadata) {
        // Batch fetch with concurrency limit of 4
        await pLimit(
          4,
          tokensToFetch,
          async ([tokenAddress, detail]) => {
            try {
              const processedData = await processTokenMetadata(
                tokenAddress,
                detail.metadata,
                undefined,
                baseTokenAddress,
                getTokenMetadata,
              );

              infoMap[tokenAddress] = {
                ticker: processedData.ticker,
                decimals: processedData.decimals,
                fieldType: processedData.fieldType,
                name: processedData.name,
                metadata: processedData.metadata,
              };
            } catch (error) {
              secureLogger.warn('Activity.tokenMetadataError', { tokenAddress, error });
              infoMap[tokenAddress] = createDefaultTokenInfo(tokenAddress);
            }
          }
        );
      } else {
        tokensToFetch.forEach(([tokenAddress]) => {
          infoMap[tokenAddress] = createDefaultTokenInfo(tokenAddress);
        });
      }

      tokenInfoCache.current = infoMap;
      if (isMountedRef.current) {
        setTokenInfoMap(infoMap);
      }

      return infoMap;
    },
    [baseTokenAddress, getTokenMetadata],
  );

  useEffect(() => {
    if (!baseTokenAddress || baseTokenAddress.length === 0) {
      return;
    }

    if (tokenInfoCache.current[baseTokenAddress]) {
      return;
    }

    const requestId = baseTokenMetadataRequestRef.current + 1;
    baseTokenMetadataRequestRef.current = requestId;

    let cancelled = false;

    const resolveBaseTokenMetadata = async () => {
      try {
        const infoMap = await ensureTokenMetadata(historyEntriesRef.current);

        if (
          cancelled ||
          !isMountedRef.current ||
          baseTokenMetadataRequestRef.current !== requestId ||
          !infoMap[baseTokenAddress]
        ) {
          return;
        }

        persistTokenInfoToCache(tokenCacheKey, infoMap);

        const memoryEntry = activityMemoryCache.get(cacheKey);
        if (memoryEntry) {
          activityMemoryCache.set(cacheKey, {
            ...memoryEntry,
            tokenInfo: infoMap,
          });
        }
      } catch (error) {
        secureLogger.warn('Activity.baseTokenMetadataRefreshError', { error });
      }
    };

    void resolveBaseTokenMetadata();

    return () => {
      cancelled = true;
    };
  }, [baseTokenAddress, cacheKey, ensureTokenMetadata, tokenCacheKey]);

const mergeHistoryRecords = useCallback(
  (entries: HistoryEntry[], append: boolean): HistoryEntry[] => {
    const baseKeySet = new Set(historyEntryKeysRef.current);
    const fingerprintSet = new Set(historyEntryFingerprintsRef.current);
    const existingEntryMap = new Map(
      historyEntriesRef.current.map((entry) => [
        buildHistoryEntryKey(entry as HistoryEntryWithExtras),
        entry,
      ] as const),
    );

    if (!append) {
      const nextEntries = mergeSortedHistory([], entries);
      const nextKeySet = buildEntryKeySet(nextEntries);
      const nextFingerprintSet = buildEntryFingerprintSet(nextEntries);

      historyEntryKeysRef.current = nextKeySet;
      historyEntryFingerprintsRef.current = nextFingerprintSet;
      historyEntriesRef.current = nextEntries;
      return nextEntries;
    }

    const appended: HistoryEntry[] = [];
    for (const entry of entries) {
      const key = buildHistoryEntryKey(entry as HistoryEntryWithExtras);
      const fingerprint = buildHistoryEntryFingerprint(entry as HistoryEntryWithExtras);

      if (baseKeySet.has(key) || fingerprintSet.has(fingerprint)) {
        const existingEntry = existingEntryMap.get(key);
        if (existingEntry) {
          mergeHistoryEntryDetails(existingEntry, entry);
        }
        continue;
      }

      baseKeySet.add(key);
      fingerprintSet.add(fingerprint);
      existingEntryMap.set(key, entry);
      appended.push(entry);
    }

    if (appended.length === 0) {
      historyEntryKeysRef.current = baseKeySet;
      historyEntryFingerprintsRef.current = fingerprintSet;
      return historyEntriesRef.current;
    }

    const merged = mergeSortedHistory(historyEntriesRef.current, appended);
    historyEntryKeysRef.current = baseKeySet;
    historyEntryFingerprintsRef.current = fingerprintSet;
    historyEntriesRef.current = merged;
    return merged;
  },
  [],
);

  const preResolveAddresses = useCallback(async (entries: HistoryEntry[]) => {
    // Process in chunks for large datasets to avoid blocking
    if (entries.length > 200) {
      await scheduleChunks(entries, 200, (chunk) => {
        for (const rec of chunk) {
          const toAddress = toAddressString(rec.to);
          const fromAddress = toAddressString(rec.from);
          rec.receiverAddress = toAddress || null;
          rec.senderAddress = fromAddress || null;
        }
      });
    } else {
      // Small arrays: process synchronously
      for (const rec of entries) {
        const toAddress = toAddressString(rec.to);
        const fromAddress = toAddressString(rec.from);
        rec.receiverAddress = toAddress || null;
        rec.senderAddress = fromAddress || null;
      }
    }
  }, []);

  const updateCaches = useCallback(
    (entries: HistoryEntry[], cursor: string | null, hasMore: boolean) => {
      const serializedHistory = entries.map((entry) => serializeHistoryEntry(entry));
      const storagePayload = jsonStringifySafe({ history: serializedHistory, cursor, hasMore });
      const previousPayload = cachePayloadRef.current;
      const isSamePayload = previousPayload?.key === cacheKey && previousPayload.payload === storagePayload;

      const payload: ActivityCachePayload = {
        serializedHistory,
        tokenInfo: tokenInfoCache.current,
        cursor,
        hasMore,
      };

      activityMemoryCache.set(cacheKey, payload);

      if (!isSamePayload && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(cacheKey, storagePayload);
          cachePayloadRef.current = { key: cacheKey, payload: storagePayload };
        } catch (error) {
          secureLogger.warn('Activity.cachePersistError', error);
        }
      } else if (!previousPayload || previousPayload.payload !== storagePayload) {
        cachePayloadRef.current = { key: cacheKey, payload: storagePayload };
      }

      persistTokenInfoToCache(tokenCacheKey, tokenInfoCache.current);
    },
    [cacheKey, tokenCacheKey],
  );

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

    const tokenAddress = extractTokenAddress(enriched);

    const effectiveAdjustMethod: AdjustMethodName | undefined = amountSign < 0 ? 'SUBTRACT' : amountSign > 0 ? 'ADD' : undefined;

    // Token resolution: prefer explicit token, otherwise fallback to base token
    const displayTokenInfo = tokenAddress
      ? (infoMap[tokenAddress] ?? createDefaultTokenInfo(tokenAddress))
      : (baseTokenAddress
          ? (infoMap[baseTokenAddress] ?? createDefaultTokenInfo(baseTokenAddress))
          : createDefaultTokenInfo());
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

    return row;
  }, [accountPublicKeyLower, baseTokenAddress, formatBalance, timeAgo]);
  const hydrateFromCache = useCallback(
    (shouldApply?: () => boolean) => {
      debugLog('Activity: hydrateFromCache called', { cacheKey });

      const canApply = () => (shouldApply ? shouldApply() : isMountedRef.current);

      if (typeof window === 'undefined') {
        debugLog('Activity: No window, resetting state');
        resetState(shouldApply);
        return { used: false, metadataComplete: false };
      }

      const memoryEntry = activityMemoryCache.get(cacheKey);
      if (memoryEntry) {
        const history = deserializeHistoryEntries(memoryEntry.serializedHistory);
        debugLog('Activity: Found memory cache entry', {
          historyLength: history.length,
          tokenInfoCount: Object.keys(memoryEntry.tokenInfo).length
        });

        if (!canApply()) {
          return { used: false, metadataComplete: false };
        }

        tokenInfoCache.current = memoryEntry.tokenInfo;
        setTokenInfoMap(memoryEntry.tokenInfo);
        historyEntryKeysRef.current = buildEntryKeySet(history);
        historyEntryFingerprintsRef.current = buildEntryFingerprintSet(history);
        historyEntriesRef.current = history;
        setHistoryEntries(history);
        const nextCursor = memoryEntry.cursor ?? null;
        setHistoryCursor(nextCursor);
        historyCursorRef.current = nextCursor;
        setHasMoreHistory(memoryEntry.hasMore ?? true);

        const metadataComplete = hasCompleteTokenMetadata(history, memoryEntry.tokenInfo);
        if (metadataComplete && history.length > 0) {
          setHasResolvedHistory(true);
        }

        return { used: true, metadataComplete };
      }

      const raw = window.localStorage.getItem(cacheKey);
      if (!raw) {
        debugLog('Activity: No localStorage cache, resetting state');
        resetState(shouldApply);
        return { used: false, metadataComplete: false };
      }

      const parsed = safeParseJson(raw, ActivityCacheSchema, 'Activity.localStorageHydration');
      if (!parsed.success) {
        resetState(shouldApply);
        return { used: false, metadataComplete: false };
      }

      const serializedHistory = Array.isArray(parsed.data.history) ? parsed.data.history : [];
      const infoMap = hydrateTokenInfoFromCache(tokenCacheKey);

      debugLog('Activity: Found localStorage cache', {
        serializedHistoryLength: serializedHistory.length,
        tokenInfoCount: Object.keys(infoMap).length
      });

      if (!canApply()) {
        return { used: false, metadataComplete: false };
      }

      const cursorFromCache = typeof parsed.data.cursor === 'string' ? parsed.data.cursor : null;
      const hasMoreFromCache = typeof parsed.data.hasMore === 'boolean' ? parsed.data.hasMore : true;

      tokenInfoCache.current = infoMap;
      setTokenInfoMap(infoMap);

      const hydratedHistory = deserializeHistoryEntries(serializedHistory as SerializedHistoryEntry[]);
      historyEntryKeysRef.current = buildEntryKeySet(hydratedHistory);
      historyEntryFingerprintsRef.current = buildEntryFingerprintSet(hydratedHistory);
      historyEntriesRef.current = hydratedHistory;
      setHistoryEntries(hydratedHistory);

      if (!canApply()) {
        return { used: false, metadataComplete: false };
      }

      activityMemoryCache.set(cacheKey, {
        serializedHistory: serializedHistory as SerializedHistoryEntry[],
        tokenInfo: infoMap,
        cursor: cursorFromCache,
        hasMore: hasMoreFromCache,
      });

      const metadataComplete = hasCompleteTokenMetadata(hydratedHistory, infoMap);
      if (metadataComplete && hydratedHistory.length > 0) {
        setHasResolvedHistory(true);
      }

      const nextCursor = cursorFromCache;
      setHistoryCursor(nextCursor);
      historyCursorRef.current = nextCursor;
      setHasMoreHistory(hasMoreFromCache);

      return { used: true, metadataComplete };
    },
    [cacheKey, resetState, tokenCacheKey],
  );

  const loadInitialHistory = useCallback(
    async (options?: { skipCache?: boolean }) => {
      const requestId = activeRequestRef.current + 1;
      activeRequestRef.current = requestId;
      const isActiveRequest = () => isMountedRef.current && activeRequestRef.current === requestId;

      const skipCache = options?.skipCache ?? false;
      const hasExistingEntries = historyEntriesRef.current.length > 0;

      debugLog('Activity: loadInitialHistory called', {
        hasAccount,
        fetchHistory: !!fetchHistory,
        cacheKey,
        skipCache,
        hasExistingEntries,
      });

      if (!hasAccount || !fetchHistory) {
        debugLog('Activity: No account or fetchHistory, clearing cache and resetting');
        activityMemoryCache.delete(cacheKey);
        if (typeof window !== 'undefined') {
          window.localStorage.removeItem(cacheKey);
        }
        resetState(isActiveRequest);
        if (isActiveRequest()) {
          setLoading(false);
          setHasResolvedHistory(false);
        }
        return;
      }

      let cacheUsed = false;
      let cacheMetadataComplete = false;

      if (skipCache) {
        cacheUsed = hasExistingEntries;
        cacheMetadataComplete = hasExistingEntries && hasCompleteTokenMetadata(historyEntriesRef.current, tokenInfoCache.current);
        debugLog('Activity: Skipping cache hydration', { cacheUsed, cacheMetadataComplete });
      } else {
        const cacheResult = hydrateFromCache(isActiveRequest);
        cacheUsed = cacheResult.used;
        cacheMetadataComplete = cacheResult.metadataComplete;
        debugLog('Activity: Cache hydration result', cacheResult);
      }

      if (isActiveRequest()) {
        if (!cacheUsed || !cacheMetadataComplete) {
          if (!hasExistingEntries) {
            debugLog('Activity: Cache incomplete with no existing entries, enabling skeleton state');
            setHasResolvedHistory(false);
          }
          setLoading(true);
        } else if (skipCache && hasExistingEntries) {
          debugLog('Activity: Refreshing with existing entries, keeping current rows');
          setLoading(true);
        }
      }

      try {
        const result = await fetchHistory({ depth: ACTIVITY_PAGE_DEPTH });

        if (!isActiveRequest()) {
          return;
        }

        if (!result || !Array.isArray(result.records) || result.records.length === 0) {
          debugLog('Activity: No history data, setting empty state');
          const nextEntries = mergeHistoryRecords([], false);
          setHistoryEntries(nextEntries);
          setHistoryCursor(null);
          historyCursorRef.current = null;
          setHasMoreHistory(false);
          tokenInfoCache.current = {};
          setTokenInfoMap({});
          updateCaches(nextEntries, null, false);
          setHasResolvedHistory(true);
          return;
        }

        const normalisedEntries = normalizeHistoryRecords(result.records);
        await preResolveAddresses(normalisedEntries);

        await ensureTokenMetadata(normalisedEntries);

        const nextEntries = mergeHistoryRecords(normalisedEntries, false);
        setHistoryEntries(nextEntries);

        const nextCursor = result.hasMore ? result.cursor ?? null : null;
        setHistoryCursor(nextCursor);
        historyCursorRef.current = nextCursor;
        setHasMoreHistory(Boolean(result.hasMore));

        updateCaches(nextEntries, nextCursor, Boolean(nextCursor));
        setHasResolvedHistory(true);
      } catch (error) {
        secureLogger.error('Activity: Error loading activity history:', error);
        if (!cacheUsed) {
          resetState(isActiveRequest);
        }
      } finally {
        debugLog('Activity: Setting loading to false');
        if (isActiveRequest()) {
          setLoading(false);
          if (historyEntriesRef.current.length === 0) {
            setHasResolvedHistory(true);
          }
        }
      }
    },
    [
      hasAccount,
      fetchHistory,
      cacheKey,
      hydrateFromCache,
      resetState,
      ensureTokenMetadata,
      mergeHistoryRecords,
      preResolveAddresses,
      updateCaches,
    ],
  );

  const loadMoreHistory = useCallback(async () => {
    if (!hasAccount || !fetchHistory) {
      return;
    }

    if (isFetchingHistoryPage || !hasMoreHistory) {
      return;
    }

    const cursor = historyCursorRef.current;
    if (!cursor) {
      setHasMoreHistory(false);
      setHistoryCursor(null);
      historyCursorRef.current = null;
      updateCaches(historyEntriesRef.current, null, false);
      return;
    }

    const requestId = appendRequestRef.current + 1;
    appendRequestRef.current = requestId;
    const isActiveRequest = () => isMountedRef.current && appendRequestRef.current === requestId;

    setIsFetchingHistoryPage(true);

    try {
      const result = await fetchHistory({ cursor, depth: ACTIVITY_PAGE_DEPTH });

      if (!isActiveRequest()) {
        return;
      }

      if (!result || !Array.isArray(result.records) || result.records.length === 0) {
        setHasMoreHistory(false);
        setHistoryCursor(null);
        historyCursorRef.current = null;
        updateCaches(historyEntriesRef.current, null, false);
        return;
      }

      const normalisedEntries = normalizeHistoryRecords(result.records);
      await preResolveAddresses(normalisedEntries);

      await ensureTokenMetadata(normalisedEntries);

      const nextEntries = mergeHistoryRecords(normalisedEntries, true);
      setHistoryEntries(nextEntries);

      const nextCursor = result.hasMore ? result.cursor ?? cursor : null;
      setHistoryCursor(nextCursor);
      historyCursorRef.current = nextCursor;
      setHasMoreHistory(Boolean(result.hasMore));

      updateCaches(nextEntries, nextCursor, Boolean(nextCursor));
    } catch (error) {
      secureLogger.error('Activity: Error loading more activity history:', error);
    } finally {
      if (isActiveRequest()) {
        setIsFetchingHistoryPage(false);
      }
    }
  }, [
    hasAccount,
    fetchHistory,
    hasMoreHistory,
    isFetchingHistoryPage,
    ensureTokenMetadata,
    mergeHistoryRecords,
    preResolveAddresses,
    updateCaches,
  ]);

  useEffect(() => {
    void loadInitialHistory();
  }, [loadInitialHistory]);

  // Listen for activity-related events (token creation, transactions) and refresh history
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
      return;
    }

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: chrome.storage.AreaName,
    ) => {
      if (areaName !== 'local') {
        return;
      }

      const relevantKey = (['lastActivityEvent', 'lastTransaction', 'lastTokenCreation'] as const).find(
        (key) => changes[key],
      );

      if (!relevantKey) {
        return;
      }

      const change = changes[relevantKey];
      const candidateValue = change?.newValue as { timestamp?: number } | undefined;
      const timestamp = typeof candidateValue?.timestamp === 'number' ? candidateValue.timestamp : Date.now();

      if (timestamp && lastActivityEventTimestampRef.current >= timestamp) {
        debugLog('Activity: Ignoring duplicate activity event', { relevantKey, timestamp });
        return;
      }

      lastActivityEventTimestampRef.current = timestamp;
      debugLog('Activity: Detected new activity event', { relevantKey, timestamp });

      activityMemoryCache.delete(cacheKey);
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.removeItem(cacheKey);
        } catch {
          // noop
        }
      }

      void loadInitialHistory({ skipCache: true });
    };

    chrome.storage.onChanged.addListener(handleStorageChange);

    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, [cacheKey, loadInitialHistory]);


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
    const baseRows = deferredHistoryEntries.map((entry) => toRow(entry, tokenInfoMap));

    // Group rows by block. If multiple rows share the same block, merge them
    const blockToRows = new Map<string, ActivityRow[]>();
    for (const row of baseRows) {
      const blockId = typeof row.block === 'string' && row.block.trim().length > 0 ? row.block : '';
      if (!blockId) {
        // Ungrouped rows (no block)
        blockToRows.set(`${Math.random()}-${Date.now()}-${blockToRows.size}`, [row]);
        continue;
      }
      const list = blockToRows.get(blockId);
      if (list) list.push(row); else blockToRows.set(blockId, [row]);
    }

    const mergedRows: ActivityRow[] = [];
    const seenBlocks = new Set<string>();

    for (const row of baseRows) {
      const blockId = typeof row.block === 'string' && row.block.trim().length > 0 ? row.block : '';
      if (!blockId) {
        // Already added in map iteration order above; add directly
        mergedRows.push(row);
        continue;
      }

      if (seenBlocks.has(blockId)) {
        // This block has already been consolidated
        continue;
      }

      seenBlocks.add(blockId);
      const group = blockToRows.get(blockId) || [row];

      if (group.length === 1) {
        mergedRows.push(group[0]);
        continue;
      }

      // Merge multiple rows of the same block into a single summary card with token totals
      type TokenTotal = {
        amount: bigint;
        ticker: string;
        decimals: number;
        fieldType: TokenFieldType;
      };

      const totalsByToken = new Map<string, TokenTotal>();

      for (const r of group) {
        const tokenAddr = r.metadata?.tokenAddress || '';
        const rawAmount = r.metadata?.rawAmount ?? 0n;
        const decimals = typeof r.metadata?.tokenDecimals === 'number' ? r.metadata!.tokenDecimals! : 0;
        const fieldType = (r.metadata?.tokenFieldType as TokenFieldType) || 'decimals';
        const ticker = typeof r.tokenTicker === 'string' ? r.tokenTicker : '';

        if (!totalsByToken.has(tokenAddr)) {
          totalsByToken.set(tokenAddr, { amount: 0n, ticker, decimals, fieldType });
        }
        const current = totalsByToken.get(tokenAddr)!;
        totalsByToken.set(tokenAddr, {
          amount: (current.amount ?? 0n) + rawAmount,
          ticker: ticker || current.ticker,
          decimals: decimals ?? current.decimals,
          fieldType: fieldType || current.fieldType,
        });
      }

      // Build a readable summary string and fragments, e.g. "+10 KTA, -2 ABC"
      const parts: string[] = [];
      const fragments: { value: string; isTicker?: boolean }[] = [];
      let firstToken = true;
      for (const [, total] of totalsByToken) {
        const abs = total.amount < 0n ? -total.amount : total.amount;
        const sign = total.amount > 0n ? '+' : total.amount < 0n ? '-' : '';
        const formatted = abs > 0n
          ? formatBalance(abs, total.decimals, total.fieldType, total.ticker)
          : '';
        if (formatted) {
          const composed = `${sign}${formatted}`;
          parts.push(`${composed}${total.ticker && !formatted.includes(total.ticker) ? ` ${total.ticker}` : ''}`.trim());
          // Add separator for fragments except before first
          if (!firstToken) {
            fragments.push({ value: ', ' });
          }
          firstToken = false;
          // Amount fragment (inherits green/red)
          fragments.push({ value: composed });
          // Optional ticker fragment (muted)
          if (total.ticker && !formatted.includes(total.ticker)) {
            fragments.push({ value: ' ' });
            fragments.push({ value: total.ticker, isTicker: true });
          }
        }
      }

      const amountSummary = parts.join(', ');

      // Determine a representative type for the consolidated card based on the most frequent row.type
      const typeCounts = new Map<string, number>();
      for (const r of group) {
        const key = r.type === 'Minted' ? 'Received' : r.type; // normalize legacy type if any
        typeCounts.set(key, (typeCounts.get(key) ?? 0) + 1);
      }

      let chosenType = 'Transaction';
      let chosenCount = -1;
      for (const [t, c] of typeCounts) {
        if (c > chosenCount) {
          chosenType = t;
          chosenCount = c;
        }
      }
      // Tie-break preference: Sent > Received > others
      if (chosenCount > 0) {
        const sentCount = typeCounts.get('Sent') ?? 0;
        const receivedCount = typeCounts.get('Received') ?? 0;
        if (sentCount === receivedCount && sentCount > 0) {
          chosenType = 'Sent';
        } else if (sentCount > receivedCount) {
          chosenType = 'Sent';
        } else if (receivedCount > sentCount) {
          chosenType = 'Received';
        }
      }

      const first = group[0];
      const consolidated: ActivityRow = {
        id: `block:${blockId}`,
        type: chosenType,
        age: first.age,
        from: '',
        to: '',
        amount: amountSummary || '',
        tokenTicker: '',
        block: blockId,
        incoming: chosenType === 'Received',
        operationType: 'BLOCK_SUMMARY',
        metadata: {
          isMerged: true,
          operationCount: group.length,
          timestamp: first.metadata?.timestamp,
          amountFragments: fragments,
        },
      };

      mergedRows.push(consolidated);
    }

    return mergedRows;
  }, [deferredHistoryEntries, toRow, tokenInfoMap, loading, formatBalance]);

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
    loadMore: loadMoreRows,
    isLoadingMore: isLoadingMoreRows,
    containerRef: activityContainerRef,
    sentinelRef: activitySentinelRef,
  } = useProgressiveList(rows, {
    initialCount: ACTIVITY_PAGE_DEPTH,
    batchSize: ACTIVITY_PAGE_DEPTH,
    resetKey: rowResetKey,
    onLoadMore: () => setPendingLocalLoad(true),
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
            className={`activity-card-amount-value ${
              !shouldShowAmount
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

  useEffect(() => {
    if (!pendingLocalLoad) {
      return;
    }

    if (visibleRows.length < rows.length) {
      setPendingLocalLoad(false);
      return;
    }

    if (!hasMoreHistory) {
      setPendingLocalLoad(false);
      return;
    }

    if (isFetchingHistoryPage) {
      return;
    }

    void loadMoreHistory().finally(() => {
      setPendingLocalLoad(false);
    });
  }, [
    pendingLocalLoad,
    visibleRows.length,
    rows.length,
    hasMoreHistory,
    isFetchingHistoryPage,
    loadMoreHistory,
  ]);

  useEffect(() => {
    if (!pendingLocalLoad) {
      return;
    }

    if (isFetchingHistoryPage) {
      return;
    }

    if (visibleRows.length < rows.length) {
      setPendingLocalLoad(false);
    }
  }, [pendingLocalLoad, isFetchingHistoryPage, visibleRows.length, rows.length]);

  const shouldShowSkeleton = rows.length === 0 && (loading || !hasResolvedHistory);

  debugLog('Activity: Rendering', {
    loading,
    rowsLength: rows.length,
    visibleRows: visibleRows.length,
    skeletonItemsLength: skeletonItems.length,
    hasResolvedHistory,
    shouldShowSkeleton,
    hasMoreRows,
    isLoadingMoreRows,
    hasMoreHistory,
    isFetchingHistoryPage,
  });

  const loadingMore = isLoadingMoreRows || isFetchingHistoryPage;


  const handleLoadMoreClick = useCallback(() => {
    secureLogger.debug('[Activity] Load More clicked, setting pendingLocalLoad to true');
    setPendingLocalLoad(true);
    loadMoreRows();
  }, [loadMoreRows]);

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
            {(hasMoreRows || hasMoreHistory) && !loading ? (
              <button
                type="button"
                className="virtualized-load-more"
                onClick={handleLoadMoreClick}
                disabled={loadingMore}
              >
                {loadingMore ? 'Loading more activity…' : 'Load more activity'}
              </button>
            ) : null}
            {!hasMoreRows && !hasMoreHistory && !loading ? (
              <div className="virtualized-list-end">No more activity</div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
});
export default Activity;
