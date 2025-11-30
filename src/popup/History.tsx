import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { z } from 'zod';
import {

  SquareArrowOutUpRight,
  ArrowDownLeft,
  ArrowUpRight,
  Plus,
  Minus,
  Edit,
  Shield,
  ArrowLeftRight,
  Wallet
} from 'lucide-react';
import { numericToCanonicalOperationType } from '~/lib/keeta-sdk-service';

import { db, type HistoryEntryDB } from '~/lib/db';
import { useTokenService, processTokenMetadata, hydrateTokenInfoFromCache, persistTokenInfoToCache, createDefaultTokenInfo, type TokenInfoMap } from '~/lib/token-service';
import { useTokenBalance } from '~/lib/use-token-balance';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';
import { secureLogger } from '~/lib/secure-logger';
import { Button } from '~/components/ui';
import {
  parseDecimalStringToBigInt,
  getTokenIconFromMetadata,
  getTokenIconDataUrl,
  createFallbackTokenIcon,
  getBaseTokenIcon
} from '~/lib/keeta-amount-utils';
import SkeletonCard from './components/SkeletonCard';

const serializeForLog = (value: unknown, depth = 0): unknown => {
  if (depth > 3) {
    return '[MaxDepth]';
  }

  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((entry) => serializeForLog(entry, depth + 1));
  }

  if (typeof value === 'function') {
    return `[Function ${value.name || 'anonymous'}]`;
  }

  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    const source = value as Record<string, unknown>;
    for (const key of Object.getOwnPropertyNames(source)) {
      try {
        result[key] = serializeForLog(source[key], depth + 1);
      } catch {
        result[key] = '[Unserializable]';
      }
    }

    const toStringValue = value?.toString?.();
    if (toStringValue && toStringValue !== '[object Object]') {
      result.__toString = toStringValue;
    }

    return result;
  }

  return '[Unsupported]';
};

const shorten = (value: string): string =>
  value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

const logHistoryRow = (payload: Record<string, unknown>): void => {
  console.debug('[HistoryTab.rowSource]', serializeForLog(payload));
};

const toBigIntMaybe = (value: unknown): bigint | null => {
  if (typeof value === 'bigint') {
    return value;
  }

  if (typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value)) {
    return BigInt(value);
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return null;
    }
    try {
      return BigInt(trimmed);
    } catch {
      return null;
    }
  }

  return null;
};

const resolveAddressLike = (candidate: unknown, depth = 0): string | null => {
  if (depth > 5 || candidate === null || candidate === undefined) {
    return null;
  }

  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  if (typeof candidate === 'bigint') {
    return candidate.toString();
  }

  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    return candidate.toString();
  }

  if (typeof candidate === 'function') {
    try {
      const result = (candidate as () => unknown)();
      return resolveAddressLike(result, depth + 1);
    } catch {
      return null;
    }
  }

  if (typeof candidate === 'object') {
    const accountLike = candidate as Record<string, unknown> & {
      publicKeyString?: unknown;
      keeta_address?: unknown;
      keetaAddress?: unknown;
      address?: unknown;
    };

    const nestedSources: unknown[] = [];
    if ('publicKeyString' in accountLike) {
      nestedSources.push(accountLike.publicKeyString);
    }
    if ('keeta_address' in accountLike) {
      nestedSources.push(accountLike.keeta_address);
    }
    if ('keetaAddress' in accountLike) {
      nestedSources.push(accountLike.keetaAddress);
    }
    if ('address' in accountLike) {
      nestedSources.push(accountLike.address);
    }
    if ('Account' in accountLike) {
      nestedSources.push(accountLike.Account);
    }
    if ('account' in accountLike) {
      nestedSources.push(accountLike.account);
    }
    if ('token' in accountLike) {
      nestedSources.push(accountLike.token);
    }
    if ('identifier' in accountLike) {
      nestedSources.push(accountLike.identifier);
    }
    if ('target' in accountLike) {
      nestedSources.push(accountLike.target);
    }

    for (const source of nestedSources) {
      const resolved = resolveAddressLike(source, depth + 1);
      if (resolved) {
        return resolved;
      }
    }

    const getter = (candidate as { get?: () => unknown }).get;
    if (typeof getter === 'function') {
      try {
        const result = getter.call(candidate);
        const resolved = resolveAddressLike(result, depth + 1);
        if (resolved) {
          return resolved;
        }
      } catch {
        // ignore getter errors
      }
    }
  }

  const normalized = normalizeAccountPublicKey(candidate);
  if (normalized && normalized !== '[object Object]') {
    return normalized;
  }

  return null;
};

const deriveTokenAdminDeltaFromEffects = (effects: unknown, tokenAddress: string): bigint | null => {
  if (!effects || typeof effects !== 'object') {
    return null;
  }

  const accounts = (effects as { accounts?: unknown }).accounts;
  if (!accounts || typeof accounts !== 'object') {
    return null;
  }

  const accountEffects = (accounts as Record<string, unknown>)[tokenAddress];
  if (!accountEffects || typeof accountEffects !== 'object') {
    return null;
  }

  const fields = (accountEffects as { fields?: unknown }).fields;
  if (!fields || typeof fields !== 'object') {
    return null;
  }

  const supply = (fields as { supply?: unknown }).supply;
  if (!Array.isArray(supply)) {
    return null;
  }

  let total = 0n;
  let hasAny = false;

  for (const entry of supply as Array<{ value?: unknown }>) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }

    const raw = (entry as { value?: unknown }).value;
    const parsed = toBigIntMaybe(raw);
    if (parsed === null) {
      continue;
    }
    total += parsed;
    hasAny = true;
  }

  return hasAny ? total : null;
};

const resolveIdentifierAddressFromRecord = (
  record: HistoryRecordData,
  accountAddress?: string,
  baseTokenAddress?: string | null
): string | null => {
  const direct = resolveAddressLike((record as { identifier?: unknown }).identifier);
  if (direct) {
    return direct;
  }

  const accountLower = typeof accountAddress === 'string' && accountAddress ? accountAddress.toLowerCase() : null;
  const baseLower = typeof baseTokenAddress === 'string' && baseTokenAddress ? baseTokenAddress.toLowerCase() : null;

  const effects = record.effects && typeof record.effects === 'object'
    ? (record.effects as {
      identifier?: unknown;
      account?: unknown;
      target?: unknown;
      possibleNewAccounts?: unknown;
      accounts?: unknown;
    })
    : undefined;

  if (effects) {
    const fromEffects =
      resolveAddressLike(effects.identifier) ??
      resolveAddressLike(effects.account) ??
      resolveAddressLike(effects.target);

    if (fromEffects) {
      return fromEffects;
    }

    const possibleNewAccounts = effects.possibleNewAccounts;
    if (possibleNewAccounts && typeof possibleNewAccounts === 'object') {
      const entries = Object.entries(possibleNewAccounts as Record<string, unknown>);
      for (const [key, value] of entries) {
        const trimmedKey = key.trim();
        if (trimmedKey) {
          const lower = trimmedKey.toLowerCase();
          if (accountLower && lower === accountLower) {
            continue;
          }
          if (baseLower && lower === baseLower) {
            continue;
          }
          return trimmedKey;
        }
        const fromValue = resolveAddressLike(value);
        if (fromValue) {
          return fromValue;
        }
      }
    }

    const accountsMap = effects.accounts;
    if (accountsMap && typeof accountsMap === 'object') {
      const candidates: string[] = [];
      for (const key of Object.keys(accountsMap as Record<string, unknown>)) {
        const trimmedKey = key.trim();
        if (!trimmedKey) {
          continue;
        }
        const lower = trimmedKey.toLowerCase();
        if (accountLower && lower === accountLower) {
          continue;
        }
        if (baseLower && lower === baseLower) {
          continue;
        }
        candidates.push(trimmedKey);
      }

      if (candidates.length === 1) {
        return candidates[0];
      }

      if (candidates.length > 1) {
        return candidates[0];
      }
    }
  }

  const voteStaple = record.voteStaple;
  if (voteStaple && typeof voteStaple === 'object') {
    const blocks = (voteStaple as { blocks?: unknown }).blocks;
    if (Array.isArray(blocks)) {
      for (const block of blocks) {
        if (!block || typeof block !== 'object') {
          continue;
        }
        const operations = (block as { operations?: unknown }).operations;
        if (!Array.isArray(operations)) {
          continue;
        }
        for (const op of operations) {
          if (!op || typeof op !== 'object') {
            continue;
          }

          const opRecord = op as { type?: unknown; identifier?: unknown; account?: unknown; token?: unknown };
          const typeValue = opRecord.type;

          let opType: string | null = null;
          if (typeof typeValue === 'number') {
            opType = numericToCanonicalOperationType(typeValue);
          } else if (typeof typeValue === 'string') {
            const trimmed = typeValue.trim();
            if (/^\d+$/.test(trimmed)) {
              opType = numericToCanonicalOperationType(Number.parseInt(trimmed, 10));
            } else {
              opType = trimmed.toUpperCase();
            }
          }

          if (opType === 'CREATE_IDENTIFIER') {
            const fromOp =
              resolveAddressLike(opRecord.identifier) ??
              resolveAddressLike((opRecord as { account?: unknown }).account) ??
              resolveAddressLike((opRecord as { token?: unknown }).token);
            if (fromOp) {
              return fromOp;
            }
          }
        }
      }
    }
  }

  return null;
};

const resolveCounterpartyAddress = (
  record: HistoryRecordData,
  accountAddress: string,
  tokenAddress?: string | null
): string | null => {
  if (!accountAddress) {
    return null;
  }

  const accountLower = accountAddress.toLowerCase();
  const tokenLower = tokenAddress ? tokenAddress.toLowerCase() : null;

  const shouldSkip = (value: string): boolean => {
    const lower = value.toLowerCase();
    if (lower === accountLower) {
      return true;
    }
    if (tokenLower && lower === tokenLower) {
      return true;
    }
    return false;
  };

  const tokenBalanceEntries = (): Array<{ account: string; delta: bigint }> => {
    const effectsValue = record.effects;
    if (!effectsValue || typeof effectsValue !== 'object') {
      return [];
    }

    const accounts = (effectsValue as { accounts?: unknown }).accounts;
    if (!accounts || typeof accounts !== 'object') {
      return [];
    }

    const result: Array<{ account: string; delta: bigint }> = [];
    for (const [accountKey, accountEntry] of Object.entries(accounts as Record<string, unknown>)) {
      if (!accountKey || shouldSkip(accountKey)) {
        continue;
      }
      if (!accountEntry || typeof accountEntry !== 'object') {
        continue;
      }
      const fieldsVal = (accountEntry as { fields?: unknown }).fields;
      if (!fieldsVal || typeof fieldsVal !== 'object') {
        continue;
      }
      const balanceVal = (fieldsVal as { balance?: unknown }).balance;
      if (!balanceVal || typeof balanceVal !== 'object') {
        continue;
      }

      const deltas = tokenAddress
        ? (balanceVal as Record<string, unknown>)[tokenAddress] ?? []
        : Object.values(balanceVal as Record<string, unknown>).flat();

      let aggregate = 0n;
      let hasDelta = false;
      for (const deltaEntry of deltas as Array<{ value?: unknown }>) {
        if (!deltaEntry || typeof deltaEntry !== 'object') {
          continue;
        }
        const parsed = toBigIntMaybe((deltaEntry as { value?: unknown }).value);
        if (parsed === null) {
          continue;
        }
        aggregate += parsed;
        hasDelta = true;
      }

      if (!hasDelta || aggregate === 0n) {
        continue;
      }

      result.push({ account: accountKey, delta: aggregate });
    }

    return result;
  };

  const balanceCandidates = tokenBalanceEntries();
  if (balanceCandidates.length === 1) {
    return balanceCandidates[0].account;
  }

  if (balanceCandidates.length > 1) {
    const opposing = balanceCandidates.find((entry) => entry.delta < 0n) ?? balanceCandidates[0];
    return opposing.account;
  }

  return null;
};

const resolvePermissionsTargetFromRecord = (record: HistoryRecordData): string | null => {
  const directCandidates: unknown[] = [
    (record as { target?: unknown }).target,
    (record as { account?: unknown }).account,
    (record as { identifier?: unknown }).identifier,
    (record as { token?: unknown }).token,
    (record as { tokenAddress?: unknown }).tokenAddress
  ];

  for (const candidate of directCandidates) {
    const resolved = resolveAddressLike(candidate);
    if (resolved) {
      return resolved;
    }
  }

  const voteStaple = record.voteStaple;
  if (voteStaple && typeof voteStaple === 'object') {
    const blocks = (voteStaple as { blocks?: unknown }).blocks;
    if (Array.isArray(blocks)) {
      for (const block of blocks) {
        if (!block || typeof block !== 'object') {
          continue;
        }
        const operations = (block as { operations?: unknown }).operations;
        if (!Array.isArray(operations)) {
          continue;
        }
        for (const op of operations) {
          if (!op || typeof op !== 'object') {
            continue;
          }
          const opRecord = op as { type?: unknown } & Record<string, unknown>;
          const typeValue = opRecord.type;
          let opType: string | null = null;
          if (typeof typeValue === 'number') {
            opType = numericToCanonicalOperationType(typeValue);
          } else if (typeof typeValue === 'string') {
            const trimmed = typeValue.trim();
            if (/^\d+$/.test(trimmed)) {
              opType = numericToCanonicalOperationType(Number.parseInt(trimmed, 10));
            } else {
              opType = trimmed.toUpperCase();
            }
          }

          if (opType === 'MODIFY_PERMISSIONS') {
            const candidate =
              opRecord.target ??
              opRecord.account ??
              opRecord.identifier ??
              opRecord.token ??
              opRecord.tokenAddress;
            const resolved = resolveAddressLike(candidate);
            if (resolved) {
              return resolved;
            }
          }
        }
      }
    }
  }

  return null;
};

const HistoryRecordSchema = z
  .object({
    id: z.string().optional(),
    block: z.string().optional(),
    to: z.unknown().optional(),
    from: z.unknown().optional(),
    amount: z.union([z.string(), z.number(), z.bigint()]).optional(),
    token: z.unknown().optional(),
    tokenAddress: z.unknown().optional(),
    target: z.unknown().optional(),
    account: z.unknown().optional(),
    identifier: z.unknown().optional(),
    method: z.unknown().optional(),
    timestamp: z.number().optional(),
    operationType: z.string().optional(),
    type: z.unknown().optional(),
    voteStaple: z.unknown().optional(),
    effects: z.unknown().optional()
  })
  .strip();

const HistoryEntryDbSchema: z.ZodType<HistoryEntryDB> = z
  .object({
    id: z.number().int().optional(),
    network: z.enum(['test', 'main']),
    accountAddress: z.string().min(1),
    tokenAddress: z.string().optional(),
    timestamp: z.number().int(),
    data: z.unknown(),
    fingerprint: z.string().min(1)
  })
  .strip();

const AnchorOutboundStatusSchema = z
  .object({
    kind: z.literal('anchor-outbound-status'),
    transferId: z.string(),
    status: z.string(),
    asset: z.string().optional(),
    displayAmount: z.string().optional(),
    ticker: z.string().optional(),
    recipient: z.string().optional(),
    evmTxHash: z.string().optional(),
    from: z.unknown().optional(),
    to: z.unknown().optional(),
    fee: z.unknown().optional(),
    updatedAt: z.number()
  })
  .strip();

const AnchorFxSwapStatusSchema = z
  .object({
    kind: z.literal('anchor-fx-swap-status'),
    exchangeId: z.string(),
    status: z.string(),
    fromToken: z.string(),
    toToken: z.string(),
    sendAmount: z.string(),
    sendTicker: z.string().optional(),
    receiveAmount: z.string(),
    receiveTicker: z.string().optional(),
    updatedAt: z.number()
  })
  .strip();

type HistoryRecordData = z.infer<typeof HistoryRecordSchema>;
type AnchorOutboundStatus = z.infer<typeof AnchorOutboundStatusSchema>;
type AnchorFxSwapStatus = z.infer<typeof AnchorFxSwapStatusSchema>;

interface ValidatedHistoryEntry extends HistoryEntryDB {
  data: HistoryRecordData;
}

type Direction = 'in' | 'out' | 'neutral';

interface HistoryRow {
  id: string;
  timestamp: number;
  type: string;
  label: string;
  direction: Direction;
  from: string;
  to: string;
  amountText: string;
  tokenTicker: string;
  tokenAddress: string | null;
  block?: string;
  age: string;
  identifierAddress?: string | null;
  identifierLabel?: string | null;
  permissionsTarget?: string | null;
  isSelfSend?: boolean;
}

const timeAgo = (ts: number): string => {
  const diff = Date.now() - ts;
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h`;
  const day = Math.floor(hr / 24);
  return `${day}d`;
};

const normaliseAnchorStatus = (
  status: string | undefined
): { label: string; tone: 'pending' | 'in_progress' | 'success' | 'error' | 'unknown' } => {
  if (!status) {
    return { label: 'Pending', tone: 'pending' };
  }

  const raw = status.trim();
  const lower = raw.toLowerCase();

  if (lower.includes('failed') || lower.includes('error') || lower.includes('cancelled') || lower.includes('canceled')) {
    return { label: 'Failed', tone: 'error' };
  }

  if (lower.includes('completed') || lower.includes('final') || lower.includes('success')) {
    return { label: 'Completed', tone: 'success' };
  }

  if (
    lower.includes('in_progress') ||
    lower.includes('in progress') ||
    lower.includes('processing') ||
    lower.includes('transferring')
  ) {
    return { label: 'In Progress', tone: 'in_progress' };
  }

  if (lower.includes('pending') || lower.includes('created') || lower.includes('initiated')) {
    return { label: 'Pending', tone: 'pending' };
  }

  return { label: raw, tone: 'unknown' };
};


const getOperationIcon = (operationType: string, incoming: boolean) => {
  switch (operationType) {
    case 'CREATE_IDENTIFIER':
      return <Plus size={12} className="text-success" />;
    case 'TOKEN_ADMIN_MODIFY_BALANCE':
      return incoming ? <Plus size={12} className="text-success" /> : <Minus size={12} className="text-danger" />;
    case 'TOKEN_ADMIN_SUPPLY':
      return incoming ? <Plus size={12} className="text-success" /> : <Minus size={12} className="text-danger" />;
    case 'SET_REP':
      return <Edit size={12} className="text-accent" />;
    case 'UPDATE_PERMISSIONS':
      return <Shield size={12} className="text-accent" />;
    case 'Network Fees':
      return <Minus size={12} className="text-warning" />;
    case 'Token Creation Fee':
      return <Minus size={12} className="text-accent" />;
    case 'SEND':
      return incoming ? <ArrowDownLeft size={12} className="text-success" /> : <ArrowUpRight size={12} className="text-danger" />;
    case 'RECEIVE':
      return <ArrowDownLeft size={12} className="text-success" />;
    default:
      return incoming ? <ArrowDownLeft size={12} className="text-success" /> : <ArrowUpRight size={12} className="text-danger" />;
  }
};

const resolveOperationType = (record: HistoryRecordData, _accountAddress?: string): string => {
  if (typeof record.operationType === 'string') {
    const trimmed = record.operationType.trim();
    if (!trimmed) {
      return 'UNKNOWN';
    }
    if (/^\d+$/.test(trimmed)) {
      return numericToCanonicalOperationType(Number.parseInt(trimmed, 10));
    }
    return trimmed.toUpperCase();
  }

  if (typeof record.type === 'number') {
    return numericToCanonicalOperationType(record.type);
  }

  if (typeof record.type === 'string' && /^\d+$/.test(record.type)) {
    return numericToCanonicalOperationType(Number.parseInt(record.type, 10));
  }

  return 'UNKNOWN';
};

const resolveTokenAddressFromRecord = (record: HistoryRecordData, baseTokenAddress?: string, accountAddress?: string): string | null => {
  const opType = resolveOperationType(record, accountAddress);

  if (opType === 'CREATE_IDENTIFIER') {
    return null;
  }

  // Prefer explicit token fields on the record itself
  const directCandidate =
    (record as { tokenAddress?: unknown }).tokenAddress ?? (record as { token?: unknown }).token;

  let resolved = resolveAddressLike(directCandidate);
  if (resolved) {
    return resolved;
  }

  // Fallback: inspect effects payload for token-like fields
  const effects = record.effects && typeof record.effects === 'object'
    ? (record.effects as {
      token?: unknown;
      account?: unknown;
      target?: unknown;
      identifier?: unknown;
    })
    : undefined;

  if (effects) {
    const tokenLike =
      (effects as { token?: unknown }).token ??
      (effects as { account?: unknown }).account ??
      (effects as { target?: unknown }).target ??
      (effects as { identifier?: unknown }).identifier;

    resolved = resolveAddressLike(tokenLike);
    if (resolved) {
      return resolved;
    }

    // NEXT: inspect computed account balance effects for token keys
    const accountsMap = (effects as { accounts?: unknown }).accounts;
    if (accountsMap && typeof accountsMap === 'object') {
      const tokenKeys = new Set<string>();

      for (const [_accountKey, accountVal] of Object.entries(accountsMap as Record<string, unknown>)) {
        if (!accountVal || typeof accountVal !== 'object') {
          continue;
        }

        const fieldsVal = (accountVal as { fields?: unknown }).fields;
        if (!fieldsVal || typeof fieldsVal !== 'object') {
          continue;
        }

        const balanceVal = (fieldsVal as { balance?: unknown }).balance;
        if (!balanceVal || typeof balanceVal !== 'object') {
          continue;
        }

        for (const tokenKey of Object.keys(balanceVal as Record<string, unknown>)) {
          if (!tokenKey) {
            continue;
          }
          const trimmed = tokenKey.trim();
          if (!trimmed) {
            continue;
          }
          tokenKeys.add(trimmed);
        }
      }

      if (tokenKeys.size > 0) {
        // Prefer non-base token keys when multiple are present
        if (baseTokenAddress && tokenKeys.has(baseTokenAddress) && tokenKeys.size > 1) {
          for (const candidateKey of tokenKeys) {
            if (candidateKey !== baseTokenAddress) {
              return candidateKey;
            }
          }
        }

        const [firstTokenKey] = tokenKeys;
        if (firstTokenKey) {
          return firstTokenKey;
        }
      }
    }
  }
  // As a last resort before falling back to base token, scan voteStaple blocks for a token field.
  const voteStaple = record.voteStaple;
  if (voteStaple && typeof voteStaple === 'object') {
    const blocks = (voteStaple as { blocks?: unknown }).blocks;
    if (Array.isArray(blocks)) {
      for (const stapleBlock of blocks) {
        if (!stapleBlock || typeof stapleBlock !== 'object') {
          continue;
        }

        // Block-level token hints
        const blockTokenLike =
          (stapleBlock as { token?: unknown }).token ??
          (stapleBlock as { tokenAddress?: unknown }).tokenAddress ??
          (stapleBlock as { identifier?: unknown }).identifier;

        const resolvedBlock = resolveAddressLike(blockTokenLike);
        if (resolvedBlock) {
          return resolvedBlock;
        }

        const operations = (stapleBlock as { operations?: unknown }).operations;
        if (!Array.isArray(operations)) {
          continue;
        }

        for (const op of operations) {
          if (!op || typeof op !== 'object') {
            continue;
          }

          const opRecord = op as {
            token?: unknown;
            tokenAddress?: unknown;
            identifier?: unknown;
          };

          const tokenLike = opRecord.token ?? opRecord.tokenAddress ?? opRecord.identifier;
          const resolvedOp = resolveAddressLike(tokenLike);
          if (resolvedOp) {
            return resolvedOp;
          }
        }
      }
    }
  }

  // If we still haven't resolved a token for SEND/RECEIVE, emit a focused debug log so we can
  // inspect where the token identifier actually lives inside the payload.
  if (!resolved && (opType === 'SEND' || opType === 'RECEIVE')) {
    let firstBlockToken: unknown;
    let firstOpToken: unknown;

    const voteStapleForDebug = record.voteStaple;
    if (voteStapleForDebug && typeof voteStapleForDebug === 'object') {
      const blocksForDebug = (voteStapleForDebug as { blocks?: unknown }).blocks;
      if (Array.isArray(blocksForDebug) && blocksForDebug.length > 0) {
        const primaryBlock = blocksForDebug[0];
        if (primaryBlock && typeof primaryBlock === 'object') {
          firstBlockToken =
            (primaryBlock as { token?: unknown }).token ??
            (primaryBlock as { tokenAddress?: unknown }).tokenAddress ??
            (primaryBlock as { identifier?: unknown }).identifier;

          const operationsForDebug = (primaryBlock as { operations?: unknown }).operations;
          if (Array.isArray(operationsForDebug) && operationsForDebug.length > 0) {
            const primaryOp = operationsForDebug[0];
            if (primaryOp && typeof primaryOp === 'object') {
              firstOpToken =
                (primaryOp as { token?: unknown }).token ??
                (primaryOp as { tokenAddress?: unknown }).tokenAddress ??
                (primaryOp as { identifier?: unknown }).identifier;
            }
          }
        }
      }
    }

    console.debug(
      '[HistoryTab.tokenDebug]',
      serializeForLog({
        id: (record as { id?: unknown }).id ?? '(unknown)',
        opType,
        directCandidate,
        effectsToken: effects?.token,
        effectsAccount: effects?.account,
        effectsTarget: effects?.target,
        effectsIdentifier: effects?.identifier,
        firstBlockToken,
        firstOpToken
      })
    );
  }

  // Only fall back to base token for operations that are inherently base-token oriented.
  // For SEND/RECEIVE, we avoid assuming base token so we don't mislabel non-base transfers.
  if (
    baseTokenAddress &&
    (opType === 'SET_REP' ||
      opType === 'SET_INFO' ||
      opType === 'UPDATE_PERMISSIONS' ||
      opType === 'TOKEN_ADMIN_SUPPLY')
  ) {
    return baseTokenAddress;
  }

  return null;
};

const normaliseAmount = (
  candidate: unknown,
  decimalPlaces: number,
  fieldType: 'decimalPlaces'
): { raw: string; value?: bigint } => {
  if (typeof candidate === 'bigint') {
    return { raw: candidate.toString(), value: candidate };
  }

  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    const intVal = BigInt(Math.trunc(candidate));
    return { raw: intVal.toString(), value: intVal };
  }

  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (!trimmed) {
      return { raw: '0' };
    }

    // If this is an integer-like string, treat it as an atomic amount and avoid rescaling by decimals.
    if (/^[-+]?\d+$/.test(trimmed)) {
      try {
        const intVal = BigInt(trimmed);
        return { raw: trimmed, value: intVal };
      } catch {
        return { raw: trimmed };
      }
    }

    // Fractional/decimal string – fall back to full decimal parsing using metadata
    try {
      const parsed = parseDecimalStringToBigInt(trimmed, decimalPlaces, fieldType);
      return { raw: trimmed, value: parsed };
    } catch {
      return { raw: trimmed };
    }
  }

  return { raw: '0' };
};

const HistoryCardSkeleton: React.FC = () => (
  <SkeletonCard
    className="activity-card activity-card--skeleton"
    iconSkeleton
    metaSkeletons={2}
    amountSkeleton
  />
);

const History: React.FC = () => {
  const { accountPublicKey, baseTokenAddress, network, getTokenMetadata, buildTokenCacheKey } = useTokenService();
  const { formatBalance } = useTokenBalance();

  const accountAddress = normalizeAccountPublicKey(accountPublicKey) ?? '';
  const accountKeyLower = accountAddress.toLowerCase();

  const normalizedNetwork = network === 'test' || network === 'main' ? network : null;
  const tokenCacheKey =
    typeof buildTokenCacheKey === 'function'
      ? buildTokenCacheKey(accountKeyLower || 'anonymous')
      : `keeta.tokenMetadata.${(accountKeyLower || 'anonymous').toLowerCase()}.${normalizedNetwork ?? 'unknown'}`;

  const [tokenInfoMap, setTokenInfoMap] = useState<TokenInfoMap>({});
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const previousRowCountRef = React.useRef<number>(0);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [anchorStatus, setAnchorStatus] = useState<AnchorOutboundStatus | null>(null);
  const anchorStatusMeta = React.useMemo(
    () => (anchorStatus ? normaliseAnchorStatus(anchorStatus.status) : null),
    [anchorStatus]
  );
  const [anchorFxStatus, setAnchorFxStatus] = useState<AnchorFxSwapStatus | null>(null);
  const anchorFxStatusMeta = React.useMemo(
    () => (anchorFxStatus ? normaliseAnchorStatus(anchorFxStatus.status) : null),
    [anchorFxStatus]
  );

  useEffect(() => {
    let mounted = true;
    const loadCache = async () => {
      const cached = await hydrateTokenInfoFromCache(tokenCacheKey);
      if (mounted) {
        setTokenInfoMap(cached);
      }
    };
    void loadCache();
    return () => { mounted = false; };
  }, [tokenCacheKey]);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.storage?.local) {
      return;
    }

    const readInitial = () => {
      try {
        chrome.storage.local.get(['lastAnchorOutboundStatus', 'lastAnchorFxSwapStatus'], (result) => {
          const outboundCandidate = (result as { lastAnchorOutboundStatus?: unknown })?.lastAnchorOutboundStatus;
          const outboundParsed = AnchorOutboundStatusSchema.safeParse(outboundCandidate);
          if (outboundParsed.success) {
            setAnchorStatus(outboundParsed.data);
          } else {
            setAnchorStatus(null);
          }

          const fxCandidate = (result as { lastAnchorFxSwapStatus?: unknown })?.lastAnchorFxSwapStatus;
          const fxParsed = AnchorFxSwapStatusSchema.safeParse(fxCandidate);
          if (fxParsed.success) {
            setAnchorFxStatus(fxParsed.data);
          } else {
            setAnchorFxStatus(null);
          }
        });
      } catch (error) {
        secureLogger.warn('[History] Failed to read lastAnchorOutboundStatus', error);
      }
    };

    void readInitial();

    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: chrome.storage.AreaName
    ) => {
      if (areaName !== 'local') {
        return;
      }

      if (changes.lastAnchorOutboundStatus) {
        const candidate = changes.lastAnchorOutboundStatus.newValue as unknown;
        const parsed = AnchorOutboundStatusSchema.safeParse(candidate);
        if (parsed.success) {
          setAnchorStatus(parsed.data);
        } else {
          setAnchorStatus(null);
        }
      }

      if (changes.lastAnchorFxSwapStatus) {
        const fxCandidate = changes.lastAnchorFxSwapStatus.newValue as unknown;
        const fxParsed = AnchorFxSwapStatusSchema.safeParse(fxCandidate);
        if (fxParsed.success) {
          setAnchorFxStatus(fxParsed.data);
        } else {
          setAnchorFxStatus(null);
        }
      }
    };

    chrome.storage.onChanged.addListener(handleStorageChange);

    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  // Trigger background sync on mount
  useEffect(() => {
    if (accountKeyLower) {
      chrome.runtime.sendMessage({ type: 'SYNC_HISTORY' });
    }
  }, [accountKeyLower]);

  const rawData = useLiveQuery(
    async () => {
      if (!normalizedNetwork || !accountAddress) {
        return { history: [] as HistoryEntryDB[], syncState: undefined };
      }

      const [history, syncStates] = await Promise.all([
        db.history
          .where('[network+accountAddress]')
          .equals([normalizedNetwork, accountAddress])
          .reverse()
          .sortBy('timestamp'),
        db.syncState
          .where('[network+accountAddress]')
          .equals([normalizedNetwork, accountAddress])
          .toArray()
      ]);

      secureLogger.debug('[History] useLiveQuery fetched', {
        historyCount: history.length,
        firstTimestamp: history[0]?.timestamp,
        lastTimestamp: history[history.length - 1]?.timestamp,
        syncState: syncStates[0]
      });

      return { history, syncState: syncStates[0] };
    },
    [normalizedNetwork, accountAddress]
  );

  const rawHistory = rawData?.history;
  const hasMore = rawData?.syncState?.hasMore ?? false;

  const handleLoadMore = useCallback(async () => {
    secureLogger.debug('[History] Load More clicked', { isLoadingMore, hasMore });
    setIsLoadingMore(true);
    try {
      secureLogger.debug('[History] Sending LOAD_MORE_HISTORY message');
      await chrome.runtime.sendMessage({ type: 'LOAD_MORE_HISTORY' });
      secureLogger.debug('[History] LOAD_MORE_HISTORY message sent successfully');
    } catch (error) {
      secureLogger.error('[History] Failed to load more history', error);
      // Reset loading state on error
      setIsLoadingMore(false);
    }
  }, [isLoadingMore, hasMore]);

  const validatedEntries: ValidatedHistoryEntry[] = useMemo(() => {
    if (!rawHistory || !rawHistory.length) {
      return [];
    }

    const entries: ValidatedHistoryEntry[] = [];

    for (const entry of rawHistory) {
      const parsedEntry = HistoryEntryDbSchema.safeParse(entry);
      if (!parsedEntry.success) {
        secureLogger.warn('HistoryTab.invalidHistoryEntry', { issues: parsedEntry.error.issues });
        continue;
      }

      const parsedRecord = HistoryRecordSchema.safeParse(parsedEntry.data.data);
      if (!parsedRecord.success) {
        secureLogger.warn('HistoryTab.invalidHistoryRecord', { issues: parsedRecord.error.issues });
        continue;
      }

      entries.push({ ...parsedEntry.data, data: parsedRecord.data });
    }

    return entries;
  }, [rawHistory]);

  useEffect(() => {
    if (!validatedEntries.length || !getTokenMetadata) {
      return;
    }

    const missingTokens = new Set<string>();

    const isIncompleteTokenInfo = (info: (TokenInfoMap[string]) | undefined): boolean => {
      if (!info) return true;
      if (!info.ticker && info.decimalPlaces === 0) return true;
      if (Number.isNaN(info.decimalPlaces)) return true;
      return false;
    };

    if (baseTokenAddress) {
      const baseInfo = tokenInfoMap[baseTokenAddress];
      if (isIncompleteTokenInfo(baseInfo)) {
        missingTokens.add(baseTokenAddress);
      }
    }

    for (const entry of validatedEntries) {
      const tokenAddress = resolveTokenAddressFromRecord(entry.data, baseTokenAddress ?? undefined, accountAddress);
      if (tokenAddress) {
        const existing = tokenInfoMap[tokenAddress];
        const isBase = Boolean(baseTokenAddress && tokenAddress === baseTokenAddress);
        const looksLikeBaseTicker = existing && existing.ticker === 'KTA';
        if ((isIncompleteTokenInfo(existing) || (!isBase && looksLikeBaseTicker)) && !missingTokens.has(tokenAddress)) {
          missingTokens.add(tokenAddress);
        }
      }

      // Also fetch metadata for identifier addresses in CREATE_IDENTIFIER operations
      const opType = resolveOperationType(entry.data, accountAddress);
      if (opType === 'CREATE_IDENTIFIER') {
        const identifierAddress = resolveIdentifierAddressFromRecord(entry.data, accountAddress, baseTokenAddress ?? null);
        if (identifierAddress && !missingTokens.has(identifierAddress)) {
          const existing = tokenInfoMap[identifierAddress];
          if (isIncompleteTokenInfo(existing)) {
            missingTokens.add(identifierAddress);
          }
        }
      }
    }

    if (!missingTokens.size) {
      return;
    }

    const fetchMissing = async () => {
      if (!getTokenMetadata) return;

      const newInfoMap: TokenInfoMap = { ...tokenInfoMap };
      let changed = false;

      await Promise.all(
        Array.from(missingTokens).map(async (address) => {
          try {
            const processed = await processTokenMetadata(
              address,
              undefined,
              undefined,
              baseTokenAddress,
              getTokenMetadata
            );

            newInfoMap[address] = {
              ticker: processed.ticker,
              currencyCode: processed.currencyCode,
              decimalPlaces: processed.decimalPlaces,
              fieldType: processed.fieldType,
              name: processed.name,
              metadata: processed.metadata
            };
            changed = true;
          } catch (error) {
            secureLogger.warn('HistoryTab.tokenMetadataError', { address, error });
          }
        })
      );

      if (changed) {
        setTokenInfoMap(newInfoMap);
        persistTokenInfoToCache(tokenCacheKey, newInfoMap);
      }
    };

    void fetchMissing();
  }, [validatedEntries, baseTokenAddress, getTokenMetadata, tokenCacheKey, tokenInfoMap, accountAddress]);

  const rows: HistoryRow[] = useMemo(() => {
    if (!validatedEntries.length) {
      return [];
    }

    const accountLower = accountAddress.toLowerCase();
    const resolveDirectionFromEffects = (
      record: HistoryRecordData,
      tokenAddress: string | null,
      canonicalType: string
    ): { direction: Direction; canonicalType: string } | null => {
      const isTransferLike = canonicalType === 'SEND' || canonicalType === 'RECEIVE' || canonicalType === 'TRANSFER';
      if (!isTransferLike || !accountAddress || !record.effects) {
        return null;
      }

      const effects = record.effects as { accounts?: unknown };
      if (!effects.accounts || typeof effects.accounts !== 'object') {
        return null;
      }

      const accountsMap = effects.accounts as Record<string, unknown>;
      const accountEntryDirect = accountsMap[accountAddress];
      const accountEntry =
        accountEntryDirect ?? Object.entries(accountsMap).find(([key]) => key.trim().toLowerCase() === accountLower)?.[1];
      if (!accountEntry || typeof accountEntry !== 'object') {
        return null;
      }

      const fieldsVal = (accountEntry as { fields?: unknown }).fields;
      if (!fieldsVal || typeof fieldsVal !== 'object') {
        return null;
      }

      const balanceVal = (fieldsVal as { balance?: unknown }).balance;
      if (!balanceVal || typeof balanceVal !== 'object') {
        return null;
      }

      const rawDeltas = tokenAddress
        ? (balanceVal as Record<string, unknown>)[tokenAddress] ?? []
        : Object.values(balanceVal as Record<string, unknown>).flat();

      if (!Array.isArray(rawDeltas) || rawDeltas.length === 0) {
        return null;
      }

      let totalDelta = 0n;
      let hasDelta = false;
      for (const deltaEntry of rawDeltas) {
        if (!deltaEntry || typeof deltaEntry !== 'object') {
          continue;
        }
        const parsed = toBigIntMaybe((deltaEntry as { value?: unknown }).value);
        if (parsed === null) {
          continue;
        }
        totalDelta += parsed;
        hasDelta = true;
      }

      if (!hasDelta || totalDelta === 0n) {
        return null;
      }

      const direction: Direction = totalDelta > 0n ? 'in' : 'out';
      return { direction, canonicalType };
    };

    const buildLabel = (type: string, direction: Direction): string => {
      if (type === 'SEND' || type === 'RECEIVE') {
        if (direction === 'in') {
          return 'Received';
        }
        if (direction === 'out') {
          return 'Sent';
        }
        return type === 'SEND' ? 'Sent' : 'Received';
      }
      if (type === 'MODIFY_PERMISSIONS') {
        return 'Modified Permissions';
      }
      if (type === 'TOKEN_ADMIN_MODIFY_BALANCE') {
        return 'Distribute';
      }
      if (type === 'TOKEN_ADMIN_SUPPLY') {
        return 'Mint/Burn';
      }
      return type || 'UNKNOWN';
    };

    const rowsAccum: HistoryRow[] = [];

    for (const entry of validatedEntries) {
      const record = entry.data;
      let canonicalType = resolveOperationType(record, accountAddress);

      if (canonicalType.includes('FEE')) {
        continue;
      }

      const ts = typeof record.timestamp === 'number' ? record.timestamp : entry.timestamp;
      const block = typeof record.block === 'string' ? record.block : undefined;

      let fromAddress = resolveAddressLike((record as { from?: unknown }).from) ?? '';
      let toAddress = resolveAddressLike((record as { to?: unknown }).to) ?? '';

      const tokenAddress = resolveTokenAddressFromRecord(record, baseTokenAddress ?? undefined, accountAddress);

      const fromMatchesAccount = accountLower && fromAddress && fromAddress.toLowerCase() === accountLower;
      const toMatchesAccount = accountLower && toAddress && toAddress.toLowerCase() === accountLower;

      let isSelfSend = false;

      let direction: Direction = 'neutral';

      if (toMatchesAccount && !fromMatchesAccount) {
        direction = 'in';
      } else if (fromMatchesAccount && !toMatchesAccount) {
        direction = 'out';
      }

      const deltaDirection = resolveDirectionFromEffects(record, tokenAddress, canonicalType);
      if (deltaDirection) {
        direction = deltaDirection.direction;
        canonicalType = deltaDirection.canonicalType;
      }

      if ((canonicalType === 'SEND' || canonicalType === 'RECEIVE') && accountAddress) {
        const counterparty = resolveCounterpartyAddress(record, accountAddress, tokenAddress ?? null);
        if (counterparty) {
          if (canonicalType === 'SEND') {
            if (!fromAddress || fromMatchesAccount) {
              fromAddress = accountAddress;
            }
            if (!toAddress) {
              toAddress = counterparty;
            }
            if (direction === 'neutral') {
              direction = 'out';
            }
          } else if (canonicalType === 'RECEIVE') {
            if (!fromAddress) {
              fromAddress = counterparty;
            }
            if (!toAddress || toMatchesAccount) {
              toAddress = accountAddress;
            }
            if (direction === 'neutral') {
              direction = 'in';
            }
          }
        }
      }

      if (direction === 'neutral') {
        const canonicalDirection: Direction =
          canonicalType === 'SEND' ? 'out' : canonicalType === 'RECEIVE' ? 'in' : 'neutral';
        direction = canonicalDirection;
      }

      if (canonicalType === 'SEND' || canonicalType === 'RECEIVE') {
        const finalFromMatches = Boolean(
          accountLower && fromAddress && fromAddress.toLowerCase() === accountLower
        );
        const finalToMatches = Boolean(
          accountLower && toAddress && toAddress.toLowerCase() === accountLower
        );

        if (finalFromMatches && finalToMatches) {
          isSelfSend = true;
        }
      }

      const tokenInfo = tokenAddress ? tokenInfoMap[tokenAddress] ?? createDefaultTokenInfo(tokenAddress) : createDefaultTokenInfo();

      let adminDelta: bigint | null = null;
      if ((canonicalType === 'TOKEN_ADMIN_MODIFY_BALANCE' || canonicalType === 'TOKEN_ADMIN_SUPPLY') && tokenAddress && record.effects) {
        adminDelta = deriveTokenAdminDeltaFromEffects(record.effects, tokenAddress);
      }

      const { raw: rawAmount, value: baseAmountValue } = normaliseAmount(record.amount, tokenInfo.decimalPlaces, tokenInfo.fieldType);

      let amountValue = baseAmountValue;
      if (adminDelta !== null && (amountValue === undefined || amountValue === 0n)) {
        amountValue = adminDelta;
      }

      let formattedAmount = '';
      if (amountValue !== undefined && amountValue !== 0n) {
        const unsigned = amountValue < 0n ? -amountValue : amountValue;
        const unsignedFormatted = formatBalance(unsigned, tokenInfo.decimalPlaces, tokenInfo.fieldType, tokenInfo.ticker);
        const sign =
          canonicalType === 'TOKEN_ADMIN_MODIFY_BALANCE' || canonicalType === 'TOKEN_ADMIN_SUPPLY'
            ? (amountValue > 0n ? '+' : amountValue < 0n ? '-' : '')
            : direction === 'out'
              ? '-'
              : direction === 'in'
                ? '+'
                : '';
        formattedAmount = sign ? `${sign}${unsignedFormatted}` : unsignedFormatted;
      } else if (rawAmount && rawAmount !== '0') {
        const sign = direction === 'out' ? '-' : direction === 'in' ? '+' : '';
        const unsignedRaw = rawAmount.replace(/^[+-]/, '');
        formattedAmount = sign ? `${sign}${unsignedRaw}` : unsignedRaw;
      }

      const id = record.id || `${entry.fingerprint}:${ts}`;
      const age = timeAgo(ts);
      const label = isSelfSend ? 'Self Transfer' : buildLabel(canonicalType, direction);

      let identifierAddress: string | null = null;
      let identifierLabel: string | null = null;
      let permissionsTarget: string | null = null;
      if (canonicalType === 'MODIFY_PERMISSIONS') {
        permissionsTarget = resolvePermissionsTargetFromRecord(record);
      }

      if (canonicalType === 'CREATE_IDENTIFIER') {
        identifierAddress = resolveIdentifierAddressFromRecord(record, accountAddress, baseTokenAddress ?? null);

        if (identifierAddress) {
          // Try to get actual token metadata from tokenInfoMap
          const identifierInfo = tokenInfoMap[identifierAddress] ?? createDefaultTokenInfo(identifierAddress);
          // Use ticker if available, otherwise use name, otherwise fall back to shortened address
          if (identifierInfo.ticker && identifierInfo.ticker !== identifierAddress.slice(0, 10)) {
            identifierLabel = identifierInfo.ticker;
          } else if (identifierInfo.name && identifierInfo.name !== identifierAddress) {
            identifierLabel = identifierInfo.name;
          } else {
            // Fallback to shortened address if no meaningful ticker/name
            identifierLabel = identifierAddress.length > 8
              ? `${identifierAddress.slice(0, 6)}...${identifierAddress.slice(-6)}`
              : identifierAddress;
          }
        }
      }

      const rowPayload: HistoryRow = {
        id,
        timestamp: ts,
        type: canonicalType,
        label,
        direction,
        from: fromAddress,
        to: toAddress,
        amountText: formattedAmount,
        tokenTicker: tokenInfo.ticker,
        tokenAddress: tokenAddress ?? null,
        block,
        age,
        identifierAddress,
        identifierLabel,
        permissionsTarget,
        isSelfSend
      };

      logHistoryRow({
        id,
        canonicalType,
        direction,
        tokenAddress,
        tokenTicker: tokenInfo.ticker,
        rawAmount,
        amountValue: amountValue?.toString(),
        tokenAdminDelta: adminDelta?.toString(),
        formattedAmount,
        from: fromAddress,
        to: toAddress,
        identifierAddress,
        identifierLabel,
        rawTokenAddress: serializeForLog(record.tokenAddress),
        rawToken: serializeForLog(record.token),
        rawFrom: serializeForLog((record as { from?: unknown }).from),
        rawTo: serializeForLog((record as { to?: unknown }).to),
        effects: record.effects,
        voteStaple: record.voteStaple
      });

      rowsAccum.push(rowPayload);
    }

    rowsAccum.sort((a, b) => b.timestamp - a.timestamp);
    return rowsAccum;
  }, [validatedEntries, accountAddress, baseTokenAddress, formatBalance, tokenInfoMap]);

  const accountBase = useMemo(() => {
    if (normalizedNetwork === 'main') {
      return 'https://explorer.keeta.com/account/';
    }
    return 'https://explorer.test.keeta.com/account/';
  }, [normalizedNetwork]);

  const blockBase = useMemo(() => {
    if (normalizedNetwork === 'main') {
      return 'https://explorer.keeta.com/block/';
    }
    return 'https://explorer.test.keeta.com/block/';
  }, [normalizedNetwork]);

  const skeletonItems = useMemo(
    () => Array.from({ length: 6 }, (_, index) => <HistoryCardSkeleton key={`history-skeleton-${index}`} />),
    []
  );

  const loading = rawHistory === undefined;
  const hasSyncState = Boolean(rawData?.syncState);

  // Set isInitialLoad to false once we've received first data (either with data or empty)
  React.useEffect(() => {
    if (isInitialLoad && rawHistory !== undefined) {
      // If we have history data, we are definitely loaded
      if (rawHistory.length > 0) {
        setIsInitialLoad(false);
        return;
      }

      // If history is empty, we only consider it loaded if we have a sync state
      // (meaning the background worker has confirmed there is no history or finished syncing)
      if (hasSyncState) {
        setIsInitialLoad(false);
      }
    }
  }, [isInitialLoad, rawHistory, hasSyncState]);

  // Reset loading state when new rows arrive
  useEffect(() => {
    if (isLoadingMore) {
      // Store current count when loading starts
      if (previousRowCountRef.current === 0) {
        previousRowCountRef.current = rows.length;
        secureLogger.debug('[History] Stored initial row count for Load More', { count: rows.length });
      } else if (rows.length > previousRowCountRef.current) {
        // New rows detected!
        secureLogger.debug('[History] New rows loaded, resetting loading state', {
          previousCount: previousRowCountRef.current,
          newCount: rows.length
        });
        previousRowCountRef.current = 0; // Reset for next load
        setIsLoadingMore(false);
      }
    }
  }, [rows.length, isLoadingMore]);

  const renderHistoryCard = (row: HistoryRow, index: number) => {
    const counterparty = row.direction === 'in' ? row.from : row.to;
    const hasCounterparty = Boolean(counterparty);

    // Fallback self-send detection: treat cards rendered as "Sent" with no counterparty as self transfers
    const isSelfSend = row.isSelfSend ?? (row.label === 'Sent' && !hasCounterparty);

    const hasIdentifier = Boolean(row.identifierAddress);

    const shorten = (value: string): string => {
      if (value.startsWith('keeta_')) {
        return `keeta...${value.slice(-5)}`;
      }
      if (value.length <= 8) {
        return value;
      }
      return `${value.slice(0, 4)}...${value.slice(-4)}`;
    };

    const amountColorClass = !row.amountText
      ? 'text-muted'
      : row.direction === 'in'
        ? 'text-success'
        : row.direction === 'out'
          ? 'text-danger'
          : 'text-text';

    const explorerHref = row.block ? `${blockBase}${row.block}` : undefined;
    const counterpartyHref = hasCounterparty && counterparty.startsWith('keeta_') ? `${accountBase}${counterparty}` : undefined;
    const identifierHref = hasIdentifier && row.identifierAddress && row.identifierAddress.startsWith('keeta_')
      ? `${accountBase}${row.identifierAddress}`
      : undefined;
    const identifierDisplay = row.identifierLabel ?? (row.identifierAddress ? shorten(row.identifierAddress) : '');

    const iconMetadataKey = row.tokenAddress ?? row.identifierAddress ?? null;
    const tokenInfoForRow = iconMetadataKey ? tokenInfoMap[iconMetadataKey] : undefined;
    const tokenDisplayNameForRow = tokenInfoForRow?.name && tokenInfoForRow.name.trim().length > 0
      ? tokenInfoForRow.name
      : tokenInfoForRow?.ticker && tokenInfoForRow.ticker.trim().length > 0
        ? tokenInfoForRow.ticker
        : undefined;
    const tickerForIcon =
      (tokenInfoForRow && tokenInfoForRow.ticker) ||
      (row.type === 'CREATE_IDENTIFIER' && row.identifierLabel ? row.identifierLabel.charAt(0).toUpperCase() : '') ||
      row.tokenTicker ||
      'T';

    let iconSrc: string | null = null;

    const metadataForRow = tokenInfoForRow?.metadata;
    let tokenIcon = metadataForRow ? getTokenIconFromMetadata(metadataForRow) : null;
    if (!tokenIcon && tickerForIcon === 'KTA') {
      tokenIcon = getBaseTokenIcon();
    }
    if (!tokenIcon) {
      tokenIcon = createFallbackTokenIcon(tickerForIcon);
    }
    if (tokenIcon) {
      const src = getTokenIconDataUrl(tokenIcon);
      if (src && src.length > 0) {
        iconSrc = src;
      }
    }

    return (
      <div
        className="activity-card activity-card--clickable"
        key={row.id || `history-${index}`}
        data-activity-id={row.id}
      >
        <div className="activity-card-icon" aria-hidden="true">
          {iconSrc ? <img src={iconSrc} alt={`${tickerForIcon} icon`} /> : null}
        </div>
        <div className="activity-card-meta">
          <div className="activity-card-header">
            <div className="activity-card-type">
              <div className="activity-card-icon-wrapper">
                {getOperationIcon(row.type, row.direction === 'in')}
              </div>
              <span className="activity-card-operation">{row.label}</span>
              <span className="activity-card-age">{row.age}</span>
            </div>
            {explorerHref && (
              <a
                href={explorerHref}
                target="_blank"
                rel="noopener noreferrer"
                className="activity-card-block"
                title={row.block}
              >
                <SquareArrowOutUpRight className="w-4 h-4" />
              </a>
            )}
          </div>
          <div className="activity-card-second-row">
            <div className="activity-card-addresses">
              {row.type === 'TOKEN_ADMIN_MODIFY_BALANCE' && tokenDisplayNameForRow && (
              <div className="activity-card-address">
                <span className="activity-card-label">Token:</span>
                <span className="activity-card-text" title={tokenDisplayNameForRow}>
                  {tokenDisplayNameForRow}
                </span>
              </div>
              )}
              {isSelfSend ? (
              <div className="activity-card-address" aria-label="Self transfer">
                <span className="activity-card-label">Self transfer</span>
                <ArrowLeftRight className="w-4 h-4 text-gray-300" aria-hidden="true" />
              </div>
              ) : hasCounterparty && (
              <div className="activity-card-address">
                <span className="activity-card-label">{row.direction === 'in' ? 'From:' : row.direction === 'out' ? 'To:' : 'Party:'}</span>
                {counterpartyHref ? (
                  <a
                    href={counterpartyHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="activity-card-link"
                    title={counterparty}
                    style={{ display: 'flex', alignItems: 'center', gap: 4 }}
                  >
                    {counterparty.startsWith('keeta_') && <Wallet size={12} className="text-muted" />}
                    {shorten(counterparty)}
                  </a>
                ) : (
                  <span className="activity-card-text" title={counterparty} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {counterparty.startsWith('keeta_') && <Wallet size={12} className="text-muted" />}
                    {shorten(counterparty)}
                  </span>
                )}
              </div>
              )}
              {hasIdentifier && identifierDisplay && (
              <div className="activity-card-address">
                <span className="activity-card-label">Identifier:</span>
                {identifierHref ? (
                  <a
                    href={identifierHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="activity-card-link"
                    title={row.identifierAddress ?? undefined}
                    style={{ display: 'flex', alignItems: 'center', gap: 4 }}
                  >
                    {!row.identifierLabel && row.identifierAddress?.startsWith('keeta_') && <Wallet size={12} className="text-muted" />}
                    {identifierDisplay}
                  </a>
                ) : (
                  <span className="activity-card-text" title={row.identifierAddress ?? undefined} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {!row.identifierLabel && row.identifierAddress?.startsWith('keeta_') && <Wallet size={12} className="text-muted" />}
                    {identifierDisplay}
                  </span>
                )}
              </div>
              )}
              {row.type === 'SET_REP' && row.tokenAddress && row.tokenTicker && (
              <div className="activity-card-address">
                <span className="activity-card-label">Token:</span>
                {row.tokenAddress.startsWith('keeta_') ? (
                  <a
                    href={`${accountBase}${row.tokenAddress}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="activity-card-link"
                    title={row.tokenAddress}
                  >
                    {row.tokenTicker}
                  </a>
                ) : (
                  <span className="activity-card-text" title={row.tokenAddress}>
                    {row.tokenTicker}
                  </span>
                )}
              </div>
              )}
              {row.type === 'MODIFY_PERMISSIONS' && row.permissionsTarget && (
              <div className="activity-card-address">
                <span className="activity-card-label">Target:</span>
                {row.permissionsTarget.startsWith('keeta_') ? (
                  <a
                    href={`${accountBase}${row.permissionsTarget}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="activity-card-link"
                    title={row.permissionsTarget}
                  >
                    {shorten(row.permissionsTarget)}
                  </a>
                ) : (
                  <span className="activity-card-text" title={row.permissionsTarget}>
                    {row.permissionsTarget}
                  </span>
                )}
              </div>
              )}
            </div>
            {row.amountText && (
              <div className="activity-card-amount">
                <div className={`activity-card-amount-value ${amountColorClass}`}>
                  <span className="activity-card-amount-number">{row.amountText}</span>
                  {row.tokenTicker && (
                    <span className="activity-card-token text-muted">{row.tokenTicker}</span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="virtualized-card-list activity-tab-container">
      <div className="activity-card-list" aria-live="polite">
        {anchorStatus && anchorStatusMeta && !loading && !isInitialLoad && (
          <div className="activity-card" data-activity-id={anchorStatus.transferId}>
            <div className="activity-card-meta">
              <div className="activity-card-header">
                <div className="activity-card-type">
                  <div className="activity-card-icon-wrapper">
                    {getOperationIcon('SEND', false)}
                  </div>
                  <span className="activity-card-operation">Anchor payout</span>
                  <span className="activity-card-age">{timeAgo(anchorStatus.updatedAt)}</span>
                </div>
                <div className="activity-card-amount">
                  <div className="activity-card-amount-value text-text">
                    <span
                      className={`activity-card-amount-number${anchorStatusMeta.tone === 'success'
                          ? ' text-success'
                          : anchorStatusMeta.tone === 'error'
                            ? ' text-error'
                            : anchorStatusMeta.tone === 'pending' || anchorStatusMeta.tone === 'in_progress'
                              ? ' text-muted'
                              : ''
                        }`}
                    >
                      {anchorStatusMeta.label}
                    </span>
                  </div>
                </div>
              </div>

              {anchorStatus.displayAmount && (
                <div className="activity-card-address">
                  <span className="activity-card-label">Amount</span>
                  <span className="activity-card-text">
                    {anchorStatus.displayAmount}
                    {anchorStatus.ticker ? ` ${anchorStatus.ticker}` : ''}
                  </span>
                </div>
              )}

              {anchorStatus.recipient && (
                <div className="activity-card-address">
                  <span className="activity-card-label">To (Base)</span>
                  <span className="activity-card-text" title={anchorStatus.recipient}>
                    {shorten(anchorStatus.recipient)}
                  </span>
                </div>
              )}

              {anchorStatus.evmTxHash && (
                <div className="activity-card-address">
                  <span className="activity-card-label">Base tx</span>
                  <a
                    href={`https://basescan.org/tx/${anchorStatus.evmTxHash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="activity-card-block"
                    title={anchorStatus.evmTxHash}
                  >
                    <SquareArrowOutUpRight className="w-4 h-4" />
                  </a>
                </div>
              )}
            </div>
          </div>
        )}
        {anchorFxStatus && anchorFxStatusMeta && !loading && !isInitialLoad && (
          <div className="activity-card" data-activity-id={anchorFxStatus.exchangeId}>
            <div className="activity-card-meta">
              <div className="activity-card-header">
                <div className="activity-card-type">
                  <div className="activity-card-icon-wrapper">
                    {getOperationIcon('SEND', false)}
                  </div>
                  <span className="activity-card-operation">FX swap</span>
                  <span className="activity-card-age">{timeAgo(anchorFxStatus.updatedAt)}</span>
                </div>
                <div className="activity-card-amount">
                  <div className="activity-card-amount-value text-text">
                    <span
                      className={`activity-card-amount-number${anchorFxStatusMeta.tone === 'success'
                          ? ' text-success'
                          : anchorFxStatusMeta.tone === 'error'
                            ? ' text-error'
                            : anchorFxStatusMeta.tone === 'pending' || anchorFxStatusMeta.tone === 'in_progress'
                              ? ' text-muted'
                              : ''
                        }`}
                    >
                      {anchorFxStatusMeta.label}
                    </span>
                  </div>
                </div>
              </div>

              <div className="activity-card-address">
                <span className="activity-card-label">Pair</span>
                <span className="activity-card-text">
                  {anchorFxStatus.sendTicker ?? 'Token'} → {anchorFxStatus.receiveTicker ?? 'Token'}
                </span>
              </div>

              <div className="activity-card-address">
                <span className="activity-card-label">Amount</span>
                <span className="activity-card-text">
                  {anchorFxStatus.sendAmount}
                  {anchorFxStatus.sendTicker ? ` ${anchorFxStatus.sendTicker}` : ''} →{' '}
                  {anchorFxStatus.receiveAmount}
                  {anchorFxStatus.receiveTicker ? ` ${anchorFxStatus.receiveTicker}` : ''}
                </span>
              </div>
            </div>
          </div>
        )}
        {loading || isInitialLoad ? (
          skeletonItems
        ) : rows.length === 0 ? (
          <div className="virtual-table-empty">No history found</div>
        ) : (
          <>
            {rows.map((row, index) => renderHistoryCard(row, index))}
            {isLoadingMore && (
              <>
                {Array.from({ length: 3 }, (_, index) => (
                  <HistoryCardSkeleton key={`loading-skeleton-${index}`} />
                ))}
              </>
            )}
            {!loading && rows.length > 0 && (
              <>
                {hasMore ? (
                  <div className="virtualized-list-end">
                    <Button
                      type="button"
                      className="virtualized-load-more"
                      onClick={handleLoadMore}
                      disabled={isLoadingMore}
                      variant="surface"
                      size="compact"
                    >
                      {isLoadingMore ? 'Loading...' : 'Load More'}
                    </Button>
                  </div>
                ) : (
                  <div className="virtualized-list-end">
                    <div className="flex flex-col items-center gap-1">
                      <span className="text-[13px] font-semibold text-text">You've reached the beginning</span>
                      <span className="text-[11px] text-muted">
                        {rows.length} {rows.length === 1 ? 'transaction' : 'transactions'} in total
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default History;
