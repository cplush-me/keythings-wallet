import React, { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { z } from 'zod';
import { SquareArrowOutUpRight } from 'lucide-react';

import { db, type HistoryEntryDB } from '~/lib/db';
import { useTokenService, processTokenMetadata, hydrateTokenInfoFromCache, persistTokenInfoToCache, createDefaultTokenInfo, type TokenInfoMap } from '~/lib/token-service';
import { useTokenBalance } from '~/lib/use-token-balance';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';
import { secureLogger } from '~/lib/secure-logger';
import { parseDecimalStringToBigInt } from '~/lib/keeta-amount-utils';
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

const logHistoryRow = (payload: Record<string, unknown>): void => {
  console.debug('[HistoryTab.rowSource]', serializeForLog(payload));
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

    if (typeof raw === 'bigint') {
      total += raw;
      hasAny = true;
      continue;
    }

    if (typeof raw === 'number' && Number.isFinite(raw) && Number.isInteger(raw)) {
      total += BigInt(raw);
      hasAny = true;
      continue;
    }

    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) {
        continue;
      }
      try {
        const parsed = BigInt(trimmed);
        total += parsed;
        hasAny = true;
      } catch {
        // ignore invalid numeric strings
      }
    }
  }

  return hasAny ? total : null;
};

const resolveIdentifierAddressFromRecord = (
  record: HistoryRecordData,
  accountAddress?: string,
  baseTokenAddress?: string | null,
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
  tokenAddress?: string | null,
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

  const considerCandidate = (candidate: unknown): string | null => {
    const resolved = resolveAddressLike(candidate);
    if (!resolved) {
      return null;
    }
    if (shouldSkip(resolved)) {
      return null;
    }
    return resolved;
  };

  const primaryCandidates: unknown[] = [
    (record as { target?: unknown }).target,
    (record as { account?: unknown }).account,
    (record as { identifier?: unknown }).identifier,
  ];

  for (const candidate of primaryCandidates) {
    const resolved = considerCandidate(candidate);
    if (resolved) {
      return resolved;
    }
  }

  const effectsValue = record.effects;
  if (effectsValue && typeof effectsValue === 'object') {
    const accounts = (effectsValue as { accounts?: unknown }).accounts;
    if (accounts && typeof accounts === 'object') {
      const accountKeys = Object.keys(accounts as Record<string, unknown>);
      for (const key of accountKeys) {
        if (!key) {
          continue;
        }
        if (shouldSkip(key)) {
          continue;
        }
        return key;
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
          const opRecord = op as Record<string, unknown>;
          const opCandidates: unknown[] = [];
          if ('account' in opRecord) opCandidates.push(opRecord.account);
          if ('target' in opRecord) opCandidates.push(opRecord.target);
          if ('identifier' in opRecord) opCandidates.push(opRecord.identifier);
          if ('from' in opRecord) opCandidates.push(opRecord.from);
          if ('to' in opRecord) opCandidates.push(opRecord.to);

          for (const candidate of opCandidates) {
            const resolved = considerCandidate(candidate);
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
    effects: z.unknown().optional(),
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
    fingerprint: z.string().min(1),
  })
  .strip();

type HistoryRecordData = z.infer<typeof HistoryRecordSchema>;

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

const numericToCanonicalOperationType = (numericType: unknown): string => {
  if (typeof numericType !== 'number' || Number.isNaN(numericType)) {
    return 'UNKNOWN';
  }

  switch (numericType) {
    case 0:
      return 'SEND';
    case 1:
      return 'RECEIVE';
    case 2:
      return 'CREATE_IDENTIFIER';
    case 3:
      return 'SET_REP';
    case 4:
    case 5:
      return 'TOKEN_ADMIN_MODIFY_BALANCE';
    case 6:
      return 'TOKEN_ADMIN_SUPPLY';
    case 8:
      return 'SET_INFO';
    case 9:
      return 'UPDATE_PERMISSIONS';
    default:
      return 'UNKNOWN';
  }
};

const resolveOperationType = (record: HistoryRecordData, accountAddress?: string): string => {
  if (record.operationType && !/^\d+$/.test(record.operationType)) {
    return record.operationType.toUpperCase();
  }

  const numericFromType =
    typeof record.type === 'number'
      ? record.type
      : record.operationType && /^\d+$/.test(record.operationType)
        ? Number.parseInt(record.operationType, 10)
        : null;

  if (numericFromType !== null && Number.isFinite(numericFromType)) {
    let canonicalType = numericToCanonicalOperationType(numericFromType);

    // Operation type 0 represents a SEND/RECEIVE transaction.
    // Per Keeta docs, the concrete direction depends on this wallet's balance change in effects.
    if (numericFromType === 0 && accountAddress && record.effects) {
      const accountLower = accountAddress.toLowerCase();
      const effects = record.effects as { accounts?: unknown };
      const accounts = effects.accounts;

      if (accounts && typeof accounts === 'object') {
        for (const [accountKey, accountData] of Object.entries(accounts as Record<string, unknown>)) {
          if (typeof accountKey !== 'string') {
            continue;
          }
          if (accountKey.toLowerCase() !== accountLower) {
            continue;
          }
          if (!accountData || typeof accountData !== 'object') {
            continue;
          }

          const fields = (accountData as { fields?: unknown }).fields;
          if (!fields || typeof fields !== 'object') {
            continue;
          }

          const balanceField = (fields as { balance?: unknown }).balance;
          if (!balanceField || typeof balanceField !== 'object') {
            continue;
          }

          // balanceField is a map tokenPubKey -> TokenEntry[] where TokenEntry has { value: bigint; isReceive: boolean; ... }.
          for (const [_tokenKey, entryList] of Object.entries(balanceField as Record<string, unknown>)) {
            if (!Array.isArray(entryList)) {
              continue;
            }

            for (const entry of entryList) {
              if (!entry || typeof entry !== 'object') {
                continue;
              }

              const tokenEntry = entry as { isReceive?: unknown; value?: unknown };

              if (typeof tokenEntry.isReceive === 'boolean') {
                return tokenEntry.isReceive ? 'RECEIVE' : 'SEND';
              }

              const value = tokenEntry.value;
              if (typeof value === 'bigint') {
                if (value > 0n) return 'RECEIVE';
                if (value < 0n) return 'SEND';
              } else if (typeof value === 'number' && Number.isFinite(value) && value !== 0) {
                return value > 0 ? 'RECEIVE' : 'SEND';
              } else if (typeof value === 'string') {
                const trimmed = value.trim();
                if (!trimmed) {
                  continue;
                }
                if (trimmed.startsWith('-')) {
                  return 'SEND';
                }
                if (trimmed !== '0') {
                  return 'RECEIVE';
                }
              }
            }
          }
        }
      }
    }

    // Fallback: If we couldn't determine direction from balance changes (e.g. 0 amount),
    // try to determine from/to addresses by inspecting the record, effects, and voteStaple.
    if (numericFromType === 0 && accountAddress) {
      const accountLower = accountAddress.toLowerCase();

      // Helper to resolve address from various sources
      const resolve = (val: unknown) => resolveAddressLike(val);

      // 1. Check top-level record
      let from = resolve(record.from);
      let to = resolve(record.to);

      // 2. Check effects
      if (record.effects && typeof record.effects === 'object') {
        const effects = record.effects as { from?: unknown; to?: unknown };
        if (!from) from = resolve(effects.from);
        if (!to) to = resolve(effects.to);
      }

      // 3. Check voteStaple (first operation of first block)
      if ((!from || !to) && record.voteStaple && typeof record.voteStaple === 'object') {
        const blocks = (record.voteStaple as { blocks?: unknown }).blocks;
        if (Array.isArray(blocks) && blocks.length > 0) {
          const firstBlock = blocks[0];
          if (firstBlock && typeof firstBlock === 'object') {
            const operations = (firstBlock as { operations?: unknown }).operations;
            if (Array.isArray(operations) && operations.length > 0) {
              const firstOp = operations[0];
              if (firstOp && typeof firstOp === 'object') {
                if (!from) from = resolve((firstOp as { from?: unknown }).from);
                if (!to) to = resolve((firstOp as { to?: unknown }).to);
              }
            }
          }
        }
      }

      // Determine direction based on resolved addresses
      if (to && to.toLowerCase() === accountLower && (!from || from.toLowerCase() !== accountLower)) {
        return 'RECEIVE';
      }
      if (from && from.toLowerCase() === accountLower && (!to || to.toLowerCase() !== accountLower)) {
        return 'SEND';
      }
    }

    return canonicalType;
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
        firstOpToken,
      }),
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
  decimals: number,
  fieldType: 'decimalPlaces' | 'decimals',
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
      const parsed = parseDecimalStringToBigInt(trimmed, decimals, fieldType);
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
  const tokenCacheKey = buildTokenCacheKey(accountKeyLower || 'anonymous');

  const [tokenInfoMap, setTokenInfoMap] = useState<TokenInfoMap>(() => hydrateTokenInfoFromCache(tokenCacheKey));

  useEffect(() => {
    setTokenInfoMap(hydrateTokenInfoFromCache(tokenCacheKey));
  }, [tokenCacheKey]);

  const rawHistory = useLiveQuery(
    async () => {
      if (!normalizedNetwork || !accountAddress) {
        return [] as HistoryEntryDB[];
      }

      return await db.history
        .where('[network+accountAddress]')
        .equals([normalizedNetwork, accountAddress])
        .reverse()
        .sortBy('timestamp');
    },
    [normalizedNetwork, accountAddress],
  );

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
      if (!info.ticker && info.decimals === 0) return true;
      if (Number.isNaN(info.decimals)) return true;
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
              getTokenMetadata,
            );

            newInfoMap[address] = {
              ticker: processed.ticker,
              decimals: processed.decimals,
              fieldType: processed.fieldType,
              name: processed.name,
              metadata: processed.metadata,
            };
            changed = true;
          } catch (error) {
            secureLogger.warn('HistoryTab.tokenMetadataError', { address, error });
          }
        }),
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

    // Show raw canonical operation type from the blockchain without friendly mapping
    const buildLabel = (type: string, _direction: Direction): string => {
      return type || 'UNKNOWN';
    };

    const rowsAccum: HistoryRow[] = [];

    for (const entry of validatedEntries) {
      const record = entry.data;
      const canonicalType = resolveOperationType(record, accountAddress);

      if (canonicalType.includes('FEE')) {
        continue;
      }

      const ts = typeof record.timestamp === 'number' ? record.timestamp : entry.timestamp;
      const block = typeof record.block === 'string' ? record.block : undefined;

      // Debug log for direction resolution
      const recordId = record.id || `${entry.fingerprint}:${ts}`;

      // Log raw from/to before resolution
      console.debug('[HistoryTab.rawData]', {
        id: recordId,
        canonicalType,
        rawFrom: (record as { from?: unknown }).from,
        rawTo: (record as { to?: unknown }).to,
        hasEffects: !!record.effects,
      });

      let fromAddress = resolveAddressLike((record as { from?: unknown }).from) ?? '';
      let toAddress = resolveAddressLike((record as { to?: unknown }).to) ?? '';

      const tokenAddress = resolveTokenAddressFromRecord(record, baseTokenAddress ?? undefined, accountAddress);

      let direction: Direction = 'neutral';

      // First, try to determine direction from from/to addresses
      if (accountLower && toAddress && toAddress.toLowerCase() === accountLower && (!fromAddress || fromAddress.toLowerCase() !== accountLower)) {
        direction = 'in';
      } else if (accountLower && fromAddress && fromAddress.toLowerCase() === accountLower && (!toAddress || toAddress.toLowerCase() !== accountLower)) {
        direction = 'out';
      } else if ((canonicalType === 'SEND' || canonicalType === 'RECEIVE') && accountAddress) {
        // Only use canonicalType as fallback if we don't have clear from/to addresses
        const counterparty = resolveCounterpartyAddress(record, accountAddress, tokenAddress ?? null);
        if (counterparty) {
          if (canonicalType === 'SEND') {
            fromAddress = accountAddress;
            toAddress = counterparty;
            direction = 'out';
          } else if (canonicalType === 'RECEIVE') {
            fromAddress = counterparty;
            toAddress = accountAddress;
            direction = 'in';
          }
        }
      }

      // CRITICAL FIX: Re-validate direction based on actual from/to after resolution
      // The canonicalType is from the SENDER's perspective, not ours.
      // If we are the recipient (to), it's incoming regardless of canonicalType

      // Debug: Log the address comparison details
      console.debug('[HistoryTab.addressCheck]', {
        id: recordId,
        canonicalType,
        currentDirection: direction,
        accountAddress,
        accountLower,
        fromAddress,
        fromLower: fromAddress?.toLowerCase(),
        toAddress,
        toLower: toAddress?.toLowerCase(),
        accountMatchesTo: accountLower && toAddress && toAddress.toLowerCase() === accountLower,
        accountMatchesFrom: accountLower && fromAddress && fromAddress.toLowerCase() === accountLower,
        fromNotAccount: fromAddress && fromAddress.toLowerCase() !== accountLower,
        toNotAccount: toAddress && toAddress.toLowerCase() !== accountLower,
      });

      if (accountLower && toAddress && toAddress.toLowerCase() === accountLower && fromAddress && fromAddress.toLowerCase() !== accountLower) {
        if (direction !== 'in') {
          console.debug('[HistoryTab.directionFix]', {
            id: recordId,
            canonicalType,
            previousDirection: direction,
            correctedDirection: 'in',
            from: fromAddress,
            to: toAddress,
            account: accountAddress,
          });
          direction = 'in';
        }
      } else if (accountLower && fromAddress && fromAddress.toLowerCase() === accountLower && toAddress && toAddress.toLowerCase() !== accountLower) {
        if (direction !== 'out') {
          console.debug('[HistoryTab.directionFix]', {
            id: recordId,
            canonicalType,
            previousDirection: direction,
            correctedDirection: 'out',
            from: fromAddress,
            to: toAddress,
            account: accountAddress,
          });
          direction = 'out';
        }
      }

      const tokenInfo = tokenAddress ? tokenInfoMap[tokenAddress] ?? createDefaultTokenInfo(tokenAddress) : createDefaultTokenInfo();

      let adminDelta: bigint | null = null;
      if ((canonicalType === 'TOKEN_ADMIN_MODIFY_BALANCE' || canonicalType === 'TOKEN_ADMIN_SUPPLY') && tokenAddress && record.effects) {
        adminDelta = deriveTokenAdminDeltaFromEffects(record.effects, tokenAddress);
      }

      const { raw: rawAmount, value: baseAmountValue } = normaliseAmount(record.amount, tokenInfo.decimals, tokenInfo.fieldType);

      let amountValue = baseAmountValue;
      if (adminDelta !== null && (amountValue === undefined || amountValue === 0n)) {
        amountValue = adminDelta;
      }

      let formattedAmount = '';
      if (amountValue !== undefined && amountValue !== 0n) {
        const unsigned = amountValue < 0n ? -amountValue : amountValue;
        const unsignedFormatted = formatBalance(unsigned, tokenInfo.decimals, tokenInfo.fieldType, tokenInfo.ticker);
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
      const label = buildLabel(canonicalType, direction);

      let identifierAddress: string | null = null;
      let identifierLabel: string | null = null;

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
        voteStaple: record.voteStaple,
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
    [],
  );

  const loading = rawHistory === undefined;

  const renderHistoryCard = (row: HistoryRow, index: number) => {
    const counterparty = row.direction === 'in' ? row.from : row.to;
    const hasCounterparty = Boolean(counterparty);

    const hasIdentifier = Boolean(row.identifierAddress);

    const shorten = (value: string): string => {
      if (value.length <= 8) {
        return value;
      }
      return `${value.slice(0, 4)}...${value.slice(-4)}`;
    };

    const amountClassName = !row.amountText
      ? 'text-gray-400'
      : row.direction === 'in'
        ? 'text-green-400'
        : row.direction === 'out'
          ? 'text-red-400'
          : 'text-gray-300';

    const explorerHref = row.block ? `${blockBase}${row.block}` : undefined;
    const counterpartyHref = hasCounterparty && counterparty.startsWith('keeta_') ? `${accountBase}${counterparty}` : undefined;
    const identifierHref = hasIdentifier && row.identifierAddress && row.identifierAddress.startsWith('keeta_')
      ? `${accountBase}${row.identifierAddress}`
      : undefined;
    const identifierDisplay = row.identifierLabel ?? (row.identifierAddress ? shorten(row.identifierAddress) : '');

    return (
      <div
        className="activity-card activity-card--clickable"
        key={row.id || `history-${index}`}
        data-activity-id={row.id}
      >
        <div className="activity-card-meta">
          <div className="activity-card-type">
            <span className="activity-card-operation">{row.label}</span>
            <span className="activity-card-age">{row.age}</span>
          </div>
          <div className="activity-card-addresses">
            {hasCounterparty && (
              <div className="activity-card-address">
                <span className="activity-card-label">{row.direction === 'in' ? 'From:' : row.direction === 'out' ? 'To:' : 'Party:'}</span>
                {counterpartyHref ? (
                  <a
                    href={counterpartyHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="activity-card-link"
                    title={counterparty}
                  >
                    {shorten(counterparty)}
                  </a>
                ) : (
                  <span className="activity-card-text" title={counterparty}>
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
                  >
                    {identifierDisplay}
                  </a>
                ) : (
                  <span className="activity-card-text" title={row.identifierAddress ?? undefined}>
                    {identifierDisplay}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="activity-card-amount">
          <div className={`activity-card-amount-value ${amountClassName}`}>
            {row.amountText ? (
              <>
                <span>{row.amountText}</span>
                {row.tokenTicker && !row.amountText.includes(row.tokenTicker) && (
                  <span className="activity-card-token">{row.tokenTicker}</span>
                )}
              </>
            ) : null}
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
      </div>
    );
  };

  return (
    <div className="virtualized-card-list activity-tab-container">
      <div className="activity-card-list" aria-live="polite">
        {loading ? (
          skeletonItems
        ) : rows.length === 0 ? (
          <div className="virtual-table-empty">No history found</div>
        ) : (
          <>
            {rows.map((row, index) => renderHistoryCard(row, index))}
          </>
        )}
      </div>
    </div>
  );
};

export default History;
