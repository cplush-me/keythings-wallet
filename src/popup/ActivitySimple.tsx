import React from 'react';
import { useKeeta } from '~/lib/keeta-provider';
import { z } from 'zod';
import { formatTokenAmount as formatAmount } from '~/lib/keeta-amount-utils';
import { SquareArrowOutUpRight, ArrowUpRight, ArrowDownLeft, Plus, Minus, Edit, Shield } from 'lucide-react';
import SkeletonCard from './components/SkeletonCard';
import {
  useTokenService,
  processTokenMetadata,
  hydrateTokenInfoFromCache,
  persistTokenInfoToCache,
  type TokenInfoMap,
} from '~/lib/token-service';

type ExplorerOperation = {
  type: string;
  voteStapleHash?: string;
  block: { $hash: string; date: string; account?: string };
  operation?: Record<string, unknown>;
  amount?: string | number | bigint;
  rawAmount?: string | number | bigint;
  formattedAmount?: string;
  token?: string;
  tokenAddress?: string;
  tokenTicker?: string;
  tokenDecimals?: number;
  tokenMetadata?: { name?: string | null; ticker?: string | null; decimals?: number | null; fieldType?: 'decimalPlaces' | 'decimals' | null; metadataBase64?: string | null } | string | null;
  from?: string;
  to?: string;
  operationType?: string | number;
};

const tokenMetadataSchema = z
  .union([
    z
      .object({
        name: z.string().optional().nullable(),
        ticker: z.string().optional().nullable(),
        decimals: z.number().optional().nullable(),
        decimalPlaces: z.number().optional().nullable(),
        fieldType: z.enum(['decimalPlaces', 'decimals']).optional().nullable(),
        metadata: z.string().optional().nullable(),
        metadataBase64: z.string().optional().nullable(),
      })
      .passthrough(),
    z.string(),
  ])
  .optional()
  .nullable();

const explorerOperationSchema = z
  .object({
    type: z.string(),
    voteStapleHash: z.string().optional(),
    block: z
      .object({
        $hash: z.string(),
        date: z.union([z.string(), z.date()]),
        account: z.string().optional(),
      })
      .passthrough(),
    operation: z.record(z.string(), z.unknown()).optional(),
    amount: z.union([z.string(), z.number(), z.bigint()]).optional(),
    rawAmount: z.union([z.string(), z.number(), z.bigint()]).optional(),
    formattedAmount: z.string().optional(),
    token: z.string().optional(),
    tokenAddress: z.string().optional(),
    tokenTicker: z.string().optional(),
    tokenDecimals: z.number().optional(),
    tokenMetadata: tokenMetadataSchema,
    from: z.string().optional(),
    to: z.string().optional(),
    operationType: z.union([z.string(), z.number()]).optional(),
  })
  .passthrough();

type NormalizedOp = z.infer<typeof explorerOperationSchema>;

function sx(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  try {
    if (v && typeof (v as { toString?: () => string }).toString === 'function') {
      const s = String((v as { toString: () => string }).toString());
      if (s && s !== '[object Object]') return s;
    }
  } catch (e) { void e; }
  return undefined;
}

function toRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
}

function deriveSenderFromEffects(
  effects: Record<string, unknown> | undefined,
  accountKey?: string,
  currentTo?: string,
): string | undefined {
  if (!effects) return undefined;

  const direct = sx(effects['from']);
  if (direct && direct.trim()) return direct.trim();

  const accounts = toRecord(effects['accounts']);
  if (!accounts) return undefined;

  const acctLower = typeof accountKey === 'string' ? accountKey.toLowerCase() : undefined;
  const toLower = typeof currentTo === 'string' ? currentTo.toLowerCase() : undefined;

  for (const key of Object.keys(accounts)) {
    if (typeof key !== 'string') continue;
    const trimmed = key.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (acctLower && lower === acctLower) continue;
    if (toLower && lower === toLower) continue;
    return trimmed;
  }

  return undefined;
}

function gDebug(message: string, metadata?: unknown) {
  try {
    const g = globalThis as unknown as { loggel?: (m: string, md?: unknown) => void; logger?: { debug?: (m: string, md?: unknown) => void } };
    if (typeof g.loggel === 'function') { g.loggel(message, metadata); return; }
    if (g.logger && typeof g.logger.debug === 'function') { g.logger.debug(message, metadata); return; }
  } catch (e) { void e; }
  try { console.debug(message, metadata); } catch (e) { void e; }
}

function normalizeHistoryRecords(records: unknown[], account: string): NormalizedOp[] {
  const out: NormalizedOp[] = [];
  for (const rec of records) {
    const recObj = (rec && typeof rec === 'object') ? (rec as Record<string, unknown>) : {};
    const blockHash = sx(recObj['block']) || sx(recObj['id']);
    if (!blockHash) continue;
    const tsCandidate = recObj['timestamp'];
    const tsNumber = typeof tsCandidate === 'number' ? tsCandidate : Date.now();
    const effectsCandidate = recObj['effects'];
    const fx = (effectsCandidate && typeof effectsCandidate === 'object') ? (effectsCandidate as Record<string, unknown>) : undefined;

    const tokenResolved =
      sx(recObj['token']) ||
      sx(recObj['tokenAddress']) ||
      (fx ? (sx(fx['token']) || sx(fx['account']) || sx(fx['target']) || sx(fx['identifier'])) : undefined);

    const operationCandidate = recObj['operation'];
    const opObj = (operationCandidate && typeof operationCandidate === 'object') ? (operationCandidate as Record<string, unknown>) : undefined;

    const fromResolved = sx(recObj['from']) || (fx ? sx(fx['from']) : undefined) || (opObj ? sx(opObj['from']) : undefined);
    const toResolved = sx(recObj['to']) || (fx ? sx(fx['to']) : undefined) || (opObj ? sx(opObj['to']) : undefined);
    const tokenMetaCandidate = recObj['tokenMetadata'];
    const normalizedTokenMeta: { name?: string | null; ticker?: string | null; decimals?: number | null; fieldType?: 'decimalPlaces' | 'decimals' | null; metadataBase64?: string | null } | string | null | undefined =
      typeof tokenMetaCandidate === 'string'
        ? tokenMetaCandidate
        : tokenMetaCandidate && typeof tokenMetaCandidate === 'object'
          ? (tokenMetaCandidate as Record<string, unknown>) as unknown as { name?: string | null; ticker?: string | null; decimals?: number | null; fieldType?: 'decimalPlaces' | 'decimals' | null; metadataBase64?: string | null }
          : undefined;

    const base: ExplorerOperation = {
      type: typeof recObj['type'] === 'string' ? String(recObj['type']).toUpperCase() : (typeof recObj['operationType'] === 'string' ? String(recObj['operationType']).toUpperCase() : 'UNKNOWN'),
      voteStapleHash: (() => {
        const vs = recObj['voteStaple'];
        const vso = (vs && typeof vs === 'object') ? (vs as Record<string, unknown>) : undefined;
        return sx(vso?.['hash']) || blockHash;
      })(),
      block: { $hash: blockHash, date: new Date(tsNumber).toISOString(), account: sx(recObj['account']) },
      operation: opObj,
      amount: recObj['amount'] as string | number | bigint | undefined,
      rawAmount: recObj['rawAmount'] as string | number | bigint | undefined,
      formattedAmount: typeof recObj['formattedAmount'] === 'string' ? (recObj['formattedAmount'] as string) : undefined,
      token: sx(recObj['token']) || tokenResolved || undefined,
      tokenAddress: sx(recObj['tokenAddress']) || tokenResolved || undefined,
      tokenTicker: sx(recObj['tokenTicker']) || (() => {
        const tokenObj = recObj['token'];
        return (tokenObj && typeof tokenObj === 'object') ? sx((tokenObj as Record<string, unknown>)['ticker']) : undefined;
      })(),
      tokenDecimals: typeof recObj['tokenDecimals'] === 'number' ? (recObj['tokenDecimals'] as number) : undefined,
      tokenMetadata: normalizedTokenMeta,
      from: fromResolved || undefined,
      to: toResolved || undefined,
      operationType: (typeof recObj['operationType'] === 'string' || typeof recObj['operationType'] === 'number') ? (recObj['operationType'] as string | number) : undefined,
    };

    const parsed = explorerOperationSchema.safeParse(base);
    if (!parsed.success) continue;

    let type = parsed.data.type;
    const from = parsed.data.from || (opObj ? sx(opObj['from']) : undefined);
    const to = parsed.data.to || (opObj ? sx(opObj['to']) : undefined);
    if (account) {
      if (from && from === account && (!to || to !== account)) type = 'SEND';
      else if (to && to === account && (!from || from !== account)) type = 'RECEIVE';
    }
    const acctLower = typeof account === 'string' ? account.toLowerCase() : '';
    let fromFixed = from;
    let toFixed = to;
    if ((!fromFixed || (typeof fromFixed === 'string' && !fromFixed.trim())) && (type === 'RECEIVE' || (to && acctLower && String(to).toLowerCase() === acctLower))) {
      const senderFromEffects = deriveSenderFromEffects(fx, account, toFixed);
      if (senderFromEffects && (!toFixed || senderFromEffects !== toFixed)) {
        fromFixed = senderFromEffects;
      }
    }

    let tokenDecimals = parsed.data.tokenDecimals;
    let fieldType: 'decimalPlaces' | 'decimals' = 'decimals';
    let ticker = parsed.data.tokenTicker;
    const meta = parsed.data.tokenMetadata;
    if (meta && typeof meta === 'object') {
      const metaObj = meta as Record<string, unknown>;
      const decPlaces = metaObj['decimalPlaces'];
      const decs = metaObj['decimals'];
      const ft = metaObj['fieldType'];
      if (typeof decPlaces === 'number') {
        tokenDecimals = tokenDecimals ?? decPlaces;
        fieldType = 'decimalPlaces';
      } else if (typeof decs === 'number') {
        tokenDecimals = tokenDecimals ?? decs;
        fieldType = ft === 'decimalPlaces' ? 'decimalPlaces' : 'decimals';
      }
      if (!ticker) ticker = sx(metaObj['ticker']) || undefined;
    }

    let formattedAmount = parsed.data.formattedAmount;
    const raw = sx(parsed.data.rawAmount ?? parsed.data.amount);
    if ((!formattedAmount || typeof formattedAmount !== 'string' || !formattedAmount.trim()) && raw && tokenDecimals !== undefined) {
      try {
        const bi = BigInt(raw);
        const base = formatAmount(bi < 0n ? -bi : bi, tokenDecimals, fieldType);
        const sign = type === 'SEND' ? '-' : type === 'RECEIVE' ? '+' : '';
        formattedAmount = `${sign}${base}${ticker && ticker !== 'UNKNOWN' ? ` ${ticker}` : ''}`.trim();
      } catch (e) { void e; }
    }

    out.push({ ...parsed.data, type, from: fromFixed, to: toFixed, tokenDecimals, formattedAmount, tokenTicker: ticker, effects: fx } as NormalizedOp);
  }
  return out;
}

function groupOperationsByBlock(
  ops: NormalizedOp[],
  infoMap?: TokenInfoMap,
  baseTokenAddress?: string,
): NormalizedOp[] {
  if (!ops.length) return [];
  const byHash = new Map<string, NormalizedOp[]>();
  const orphans: NormalizedOp[] = [];
  for (const op of ops) {
    const hash = typeof op.block?.$hash === 'string' ? op.block.$hash : undefined;
    if (hash) {
      const list = byHash.get(hash) ?? [];
      list.push(op);
      byHash.set(hash, list);
    } else {
      orphans.push(op);
    }
  }

  const toBig = (v: unknown): bigint => {
    if (typeof v === 'bigint') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return BigInt(Math.trunc(v));
    if (typeof v === 'string' && v.trim()) {
      try { return BigInt(v.trim()); } catch { return 0n; }
    }
    return 0n;
  };

  const result: NormalizedOp[] = [];
  for (const [, list] of byHash) {
    if (list.length <= 1) {
      result.push(list[0]);
      continue;
    }

    const sums = new Map<string, { sum: bigint; decimals: number; ticker: string; fieldType?: 'decimalPlaces' | 'decimals' }>();
    let net = 0n;
    let firstSend: NormalizedOp | null = null;
    let firstReceive: NormalizedOp | null = null;

    for (const op of list) {
      const t = (op.type || '').toUpperCase();
      const sign = t === 'SEND' ? -1n : t === 'RECEIVE' ? 1n : 0n;
      const opOperation = op.operation;
      const amountCandidate = op.rawAmount ?? op.amount ?? (opOperation && typeof opOperation === 'object' ? (opOperation as Record<string, unknown>)['amount'] : undefined);
      const raw = toBig(amountCandidate);
      net += raw * sign;
      const tokenKey =
        (op as unknown as Record<string, unknown>)['token'] as string ||
        (op as unknown as Record<string, unknown>)['tokenAddress'] as string ||
        (opOperation && typeof opOperation === 'object' ? (opOperation as Record<string, unknown>)['token'] as string : undefined) ||
        (op as unknown as Record<string, unknown>)['tokenTicker'] as string ||
        '';

      const meta = (op.tokenMetadata && typeof op.tokenMetadata === 'object') ? (op.tokenMetadata as Record<string, unknown>) : undefined;
      // Prefer fetched token info map; fall back to record metadata, and finally base token defaults
      const cached = (tokenKey && infoMap && infoMap[tokenKey]) ? infoMap[tokenKey] : undefined;
      const isBase = tokenKey && baseTokenAddress && tokenKey === baseTokenAddress;
      const tokenDecimalsFromOp = (op as unknown as Record<string, unknown>)['tokenDecimals'];
      const decimals =
        typeof cached?.decimals === 'number' ? cached.decimals
        : (typeof tokenDecimalsFromOp === 'number'
          ? (tokenDecimalsFromOp as number)
          : (meta && typeof meta['decimals'] === 'number'
            ? (meta['decimals'] as number)
            : (isBase ? 9 : 0)));
      const fieldType =
        cached?.fieldType === 'decimalPlaces' || cached?.fieldType === 'decimals' ? cached.fieldType
        : (meta && (meta['fieldType'] === 'decimalPlaces' || meta['fieldType'] === 'decimals')) ? (meta['fieldType'] as 'decimalPlaces' | 'decimals')
        : isBase ? 'decimalPlaces'
        : 'decimals';
      const ticker =
        cached?.ticker || (op as unknown as Record<string, unknown>)['tokenTicker'] as string || (meta?.['ticker'] as string | undefined) || (isBase ? 'KTA' : '');
      const entry = sums.get(tokenKey) ?? { sum: 0n, decimals, ticker, fieldType };
      entry.sum += raw * sign;
      if (!entry.decimals && decimals) entry.decimals = decimals;
      if (!entry.ticker && ticker) entry.ticker = ticker;
      if (!entry.fieldType && fieldType) entry.fieldType = fieldType;
      sums.set(tokenKey, entry);
      if (sign < 0n && !firstSend) firstSend = op;
      if (sign > 0n && !firstReceive) firstReceive = op;
    }

    const parts: string[] = [];
    for (const [, info] of sums) {
      if (info.sum === 0n) continue;
      const isNeg = info.sum < 0n;
      const abs = isNeg ? -info.sum : info.sum;
      try {
        const base = formatAmount(abs, info.decimals || 9, info.fieldType ?? 'decimalPlaces');
        const sign = isNeg ? '-' : '+';
        parts.push(`${sign}${base}${info.ticker ? ` ${info.ticker}` : ''}`);
      } catch {
        const sign = isNeg ? '-' : '+';
        parts.push(`${sign}${abs.toString()} ${info.ticker || ''}`.trim());
      }
    }
    const combined = parts.join(' + ');

    const base = list[0] as NormalizedOp;
    const synthetic: Partial<NormalizedOp> = { ...base };
    synthetic.type = net < 0n ? 'SEND' : net > 0n ? 'RECEIVE' : base.type || 'Transaction';
    synthetic.formattedAmount = combined
      || (typeof base.formattedAmount === 'string' ? base.formattedAmount : undefined)
      || (base.amount !== undefined ? String(base.amount) : undefined)
      || (base.rawAmount !== undefined ? String(base.rawAmount) : undefined)
      || '';

    const pick = (net < 0n ? firstSend : net > 0n ? firstReceive : list[0]) ?? list[0];
    const fromPick = (pick as unknown as Record<string, unknown>)['from'] as string | undefined ?? (pick.operation && typeof pick.operation === 'object' ? (pick.operation as Record<string, unknown>)['from'] as string | undefined : undefined);
    const toPick = (pick as unknown as Record<string, unknown>)['to'] as string | undefined ?? (pick.operation && typeof pick.operation === 'object' ? (pick.operation as Record<string, unknown>)['to'] as string | undefined : undefined);
    synthetic.from = fromPick;
    synthetic.to = toPick;
    synthetic.operationType = (pick as unknown as Record<string, unknown>)['operationType'] as string | number | undefined ?? base.operationType;
    synthetic.operation = { ...(base.operation || {}), from: fromPick, to: toPick } as Record<string, unknown>;

    if (sums.size > 1) {
      synthetic.tokenMetadata = { name: 'Multiple tokens' } as { name?: string | null; ticker?: string | null; decimals?: number | null; fieldType?: 'decimalPlaces' | 'decimals' | null; metadataBase64?: string | null };
      delete synthetic.tokenTicker;
    } else {
      const single = Array.from(sums.values())[0];
      synthetic.tokenTicker = single?.ticker || synthetic.tokenTicker;
      synthetic.tokenDecimals = typeof single?.decimals === 'number' ? single.decimals : synthetic.tokenDecimals;
      if (single?.fieldType) {
        const prevMeta = (synthetic.tokenMetadata && typeof synthetic.tokenMetadata === 'object') ? (synthetic.tokenMetadata as Record<string, unknown>) : {};
        synthetic.tokenMetadata = { ...prevMeta, fieldType: single.fieldType } as { name?: string | null; ticker?: string | null; decimals?: number | null; fieldType?: 'decimalPlaces' | 'decimals' | null; metadataBase64?: string | null };
      }
    }

    result.push(synthetic as NormalizedOp);
  }

  return result.sort((a, b) => {
    const ta = typeof a.block?.date === 'string' ? new Date(a.block.date).getTime() : (a.block?.date instanceof Date ? a.block.date.getTime() : 0);
    const tb = typeof b.block?.date === 'string' ? new Date(b.block.date).getTime() : (b.block?.date instanceof Date ? b.block.date.getTime() : 0);
    return tb - ta;
  });
}

function relTime(iso: string): string {
  const now = Date.now();
  const t = new Date(iso).getTime();
  const d = Math.max(0, Math.floor((now - t) / 1000));
  if (d < 60) return `${d}s ago`;
  if (d < 3600) return `${Math.floor(d / 60)}m ago`;
  if (d < 86400) return `${Math.floor(d / 3600)}h ago`;
  return `${Math.floor(d / 86400)}d ago`;
}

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

export default function ActivitySimple(): React.JSX.Element {
  const { account, history } = useKeeta((s) => ({ account: s.account, history: s.history }));
  const { accountPublicKey, baseTokenAddress, getTokenMetadata, buildTokenCacheKey, network } = useTokenService();
  const accountKey = React.useMemo(() => account?.publicKeyString?.toString?.() ?? '', [account]);
  const tokenCacheKey = React.useMemo(
    () => buildTokenCacheKey(accountPublicKey || 'anonymous'),
    [buildTokenCacheKey, accountPublicKey],
  );

  // State and derived values declared before callbacks to avoid TDZ
  const [records, setRecords] = React.useState<unknown[]>([]);
  const cursorRef = React.useRef<string | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [tokenInfoMap, setTokenInfoMap] = React.useState<TokenInfoMap>({});

  const blockBase = React.useMemo(() => (
    network === 'main' ? 'https://explorer.keeta.com/block/' : 'https://explorer.test.keeta.com/block/'
  ), [network]);

  const accountBase = React.useMemo(() => (
    network === 'main' ? 'https://explorer.keeta.com/account/' : 'https://explorer.test.keeta.com/account/'
  ), [network]);

  const ActivityCardSkeleton: React.FC = React.useCallback(() => (
    <SkeletonCard
      className="activity-card activity-card--skeleton"
      iconSkeleton={true}
      metaSkeletons={2}
      amountSkeleton={true}
    />
  ), []);

  const skeletonItems = React.useMemo(
    () => Array.from({ length: 6 }, (_, i) => <ActivityCardSkeleton key={`activity-skeleton-${i}`} />),
    [ActivityCardSkeleton],
  );

  const resolveTokenKey = React.useCallback((op: NormalizedOp | Record<string, unknown>): string | null => {
    const candidates = [
      (op as NormalizedOp).token,
      (op as NormalizedOp).tokenAddress,
      (op as NormalizedOp).operation && typeof (op as NormalizedOp).operation === 'object' ? ((op as NormalizedOp).operation as Record<string, unknown>)['token'] : undefined,
      (op as Record<string, unknown>)['account'],
      (op as Record<string, unknown>)['target'],
      (op as Record<string, unknown>)['identifier'],
      (op as Record<string, unknown>)['effects'] && typeof (op as Record<string, unknown>)['effects'] === 'object' ? ((op as Record<string, unknown>)['effects'] as Record<string, unknown>)['token'] : undefined,
      (op as Record<string, unknown>)['effects'] && typeof (op as Record<string, unknown>)['effects'] === 'object' ? ((op as Record<string, unknown>)['effects'] as Record<string, unknown>)['account'] : undefined,
      (op as Record<string, unknown>)['effects'] && typeof (op as Record<string, unknown>)['effects'] === 'object' ? ((op as Record<string, unknown>)['effects'] as Record<string, unknown>)['target'] : undefined,
      (op as Record<string, unknown>)['effects'] && typeof (op as Record<string, unknown>)['effects'] === 'object' ? ((op as Record<string, unknown>)['effects'] as Record<string, unknown>)['identifier'] : undefined,
    ];

    for (const c of candidates) {
      if (typeof c === 'string' && c) return c;
      if (c && typeof (c as { toString?: () => string }).toString === 'function') {
        try {
          const s = String((c as { toString: () => string }).toString());
          if (s && s !== '[object Object]') return s;
        } catch (e) { void e; }
      }
    }
    return null;
  }, []);

  const deriveTypeLabel = React.useCallback((op: NormalizedOp | Record<string, unknown>, acct: string): string => {
    const rawType = typeof (op as NormalizedOp).type === 'string' ? String((op as NormalizedOp).type) : '';
    const upper = rawType.toUpperCase();
    if (upper === 'SEND') return 'Sent';
    if (upper === 'RECEIVE') return 'Received';
    if (upper === 'UPDATED') return 'Updated';
    if (upper === 'TOKEN UPDATED') return 'Token Updated';
    if (upper === 'PERMISSIONS UPDATED') return 'Permissions Updated';
    if (upper === 'TOKEN PERMISSIONS UPDATED') return 'Token Permissions Updated';
    if (upper === 'CREATED') return 'Created';
    if (upper === 'MINTED') return 'Minted';
    if (upper === 'BURNED') return 'Burned';
    if (upper === 'SUPPLY INCREASED') return 'Supply Increased';
    if (upper === 'SUPPLY DECREASED') return 'Supply Decreased';
    // Numeric code handling (either type or operationType are numeric)
    const opTypeRaw = (op as NormalizedOp).operationType;
    const opTypeNum = typeof opTypeRaw === 'number' ? opTypeRaw : (typeof opTypeRaw === 'string' && /^\d+$/.test(opTypeRaw) ? Number(opTypeRaw) : undefined);
    const typeNum = typeof op?.type === 'number' ? op.type as number : (typeof rawType === 'string' && /^\d+$/.test(rawType) ? Number(rawType) : undefined);
    if (/^\d+$/.test(rawType) || typeof opTypeNum === 'number' || typeof typeNum === 'number') {
      const from = typeof (op as NormalizedOp).from === 'string' ? (op as NormalizedOp).from : undefined;
      const to = typeof (op as NormalizedOp).to === 'string' ? (op as NormalizedOp).to : undefined;
      if (acct) {
        if (from && from === acct && (!to || to !== acct)) return 'Sent';
        if (to && to === acct && (!from || from !== acct)) return 'Received';
      }
      // Map well-known numeric codes to canonical operation kinds
      const codeMap: Record<number, string> = {
        0: 'SEND',
        1: 'RECEIVE',
        2: 'CREATE_IDENTIFIER',
        3: 'UPDATE_PERMISSIONS',
        4: 'SET_INFO',
        5: 'TOKEN_ADMIN_SUPPLY',
        6: 'TOKEN_ADMIN_MODIFY_BALANCE',
        7: 'SET_REP',
      };
      const mapped = typeof opTypeNum === 'number' ? (codeMap[opTypeNum] || '') : (typeof typeNum === 'number' ? (codeMap[typeNum] || '') : '');
      const opType = (mapped || String(op?.operationType ?? '')).toUpperCase();
      if (opType.includes('SET_INFO')) return 'Updated';
      if (opType.includes('UPDATE_PERMISSIONS')) return 'Permissions Updated';
      if (opType.includes('SET_REP')) return 'Updated';
      if (opType.includes('CREATE_IDENTIFIER')) return 'Created';
      if (opType.includes('TOKEN_ADMIN_SUPPLY')) return 'Supply Increased';
      if (opType.includes('TOKEN_ADMIN_MODIFY_BALANCE')) return 'Updated';
      // Inspect operation payload keys for hints when operationType is numeric
      const operation = (op as NormalizedOp).operation && typeof (op as NormalizedOp).operation === 'object' ? (op as NormalizedOp).operation as Record<string, unknown> : undefined;
      if (operation) {
        const keys = Object.keys(operation).map((k) => k.toLowerCase());
        if (keys.some((k) => k.includes('info') || k === 'name' || k.includes('certificate'))) {
          return 'Updated';
        }
        if (keys.some((k) => k.includes('permissions') || k.includes('grant') || k.includes('delegate'))) {
          return 'Permissions Updated';
        }
        if (keys.some((k) => k.includes('identifier') || (k === 'token' && !('amount' in operation) && !('to' in operation)))) {
          return 'Created';
        }
        if ('amount' in operation && (('to' in operation) || ('from' in operation))) {
          // Fallback transfer classification
          if (acct) {
            if ((operation['from'] as string | undefined) === acct && (operation['to'] as string | undefined) !== acct) return 'Sent';
            if ((operation['to'] as string | undefined) === acct && (operation['from'] as string | undefined) !== acct) return 'Received';
          }
        }
        // Deep scan string values for hints
        const values = Object.values(operation).map((v) => typeof v === 'string' ? v.toLowerCase() : '');
        if (values.some((v) => v.includes('set_info'))) return 'Updated';
        if (values.some((v) => v.includes('update_permissions'))) return 'Permissions Updated';
        if (values.some((v) => v.includes('create_identifier'))) return 'Created';
      }
      const fallback = 'Transaction';
      try { gDebug('[Activity] Fallback type label used', { reason: 'numeric-type-inconclusive', op: { type: (op as NormalizedOp).type, operationType: (op as NormalizedOp).operationType, from: (op as NormalizedOp).from, to: (op as NormalizedOp).to, token: (op as NormalizedOp).token || (op as NormalizedOp).tokenAddress, block: (op as NormalizedOp).block?.$hash } }); } catch (e) { void e; }
      return fallback;
    }
    // Sign-based inference if type/opType are inconclusive
    const fmt = typeof (op as NormalizedOp).formattedAmount === 'string' ? String((op as NormalizedOp).formattedAmount).trim() : '';
    if (fmt.startsWith('-')) return 'Sent';
    if (fmt.startsWith('+')) return 'Received';
    if (upper.includes('UPDATED')) return 'Updated';
    if (upper.includes('PERMISSIONS')) return 'Permissions Updated';
    if (upper.includes('CREATED')) return 'Created';
    if (upper.includes('MINT')) return 'Minted';
    if (upper.includes('BURN')) return 'Burned';
    if (upper.includes('SUPPLY')) return 'Supply Increased';
    const finalFallback = rawType || 'Transaction';
    try { gDebug('[Activity] Fallback type label (sign/strings) used', { reason: 'sign-or-string-inconclusive', op: { type: (op as NormalizedOp).type, operationType: (op as NormalizedOp).operationType, from: (op as NormalizedOp).from, to: (op as NormalizedOp).to, token: (op as NormalizedOp).token || (op as NormalizedOp).tokenAddress, block: (op as NormalizedOp).block?.$hash } }); } catch (e) { void e; }
    return finalFallback;
  }, []);

  const renderActivityCard = React.useCallback((op: NormalizedOp, idx: number) => {
    const tUpper = typeof op?.type === 'string' ? String(op.type).toUpperCase() : '';
    const typeLabel = deriveTypeLabel(op, accountKey);
    const isInfoOperation = ['Token Updated', 'Updated', 'Permissions Updated'].includes(typeLabel);
    const isFeeOperation = ['Network Fees', 'Token Creation Fee'].includes(typeLabel);
    const isTokenOperation = !isFeeOperation && [
      'Created',
      'Minted',
      'Burned',
      'Supply Increased',
      'Supply Decreased',
      'Token Creation Fee',
    ].includes(typeLabel);

    const isMerged = false;
    const operationCount = 1;

    const rawAmountText = String(op?.formattedAmount || op?.amount || op?.rawAmount || '').trim();
    const amountWithoutSign = rawAmountText.replace(/^[+-]/, '').replace(/,/g, '');
    const isZeroAmount = amountWithoutSign.length > 0 && /^0*(?:\.0+)?$/.test(amountWithoutSign);
    const shouldShowAmount = rawAmountText.length > 0 && !isZeroAmount;

    const operationRecord = toRecord(op?.operation);
    const effects = toRecord((op as unknown as Record<string, unknown>)['effects']);

    const to: string | undefined = (() => {
      const direct = typeof op?.to === 'string' ? op.to : undefined;
      if (direct && direct.trim()) return direct.trim();
      const opTo = operationRecord ? sx(operationRecord['to']) : undefined;
      if (opTo && opTo.trim()) return opTo.trim();
      const effTo = effects ? sx(effects['to']) : undefined;
      if (effTo && effTo.trim()) return effTo.trim();
      return undefined;
    })();

    const from: string | undefined = (() => {
      const direct = typeof op?.from === 'string' ? op.from : undefined;
      if (direct && direct.trim()) return direct.trim();
      const opFrom = operationRecord ? sx(operationRecord['from']) : undefined;
      if (opFrom && opFrom.trim()) return opFrom.trim();
      const effFrom = deriveSenderFromEffects(effects, accountKey, to);
      if (effFrom && effFrom.trim()) return effFrom.trim();
      return undefined;
    })();
    const blockHash: string | undefined = typeof op?.block?.$hash === 'string' ? op.block.$hash : undefined;
    const age = relTime(String((op?.block?.date instanceof Date ? op.block.date.toISOString() : op?.block?.date) ?? new Date().toISOString()));

    const tokenKey = resolveTokenKey(op);
    const tokenTicker = tokenKey ? (tokenInfoMap[tokenKey]?.ticker || (op as unknown as Record<string, unknown>)['tokenTicker'] as string || '') : '';

    const opTypeRaw = op.operationType as string | number | undefined;
    const opType = typeof opTypeRaw === 'string' ? opTypeRaw : String(opTypeRaw || '').toUpperCase();
    const fmt = typeof op?.formattedAmount === 'string' ? String(op.formattedAmount).trim() : '';
    const incoming = (typeof to === 'string' && to === accountKey) || tUpper === 'RECEIVE' || typeLabel === 'Received' || fmt.startsWith('+');

    const unsignedAmountText = rawAmountText.replace(/^[+-]/, '');
    const displayAmountText = shouldShowAmount
      ? (typeLabel === 'Sent'
        ? `-${unsignedAmountText}`
        : typeLabel === 'Received'
          ? `+${unsignedAmountText}`
          : rawAmountText)
      : rawAmountText;

    const handleCardClick = (event: React.MouseEvent | React.KeyboardEvent) => {
      if ((event.target as Element).closest('.activity-card-block')) return;
      if (blockHash) {
        window.open(`${blockBase}${blockHash}`, '_blank', 'noopener,noreferrer');
      }
    };

    const operationCategory: 'fee' | 'token' | 'info' | 'standard' = isFeeOperation ? 'fee' : isTokenOperation ? 'token' : isInfoOperation ? 'info' : 'standard';

    return (
      <div
        className="activity-card activity-card--clickable"
        key={`${blockHash || 'activity'}-${idx}`}
        data-operation-type={operationCategory}
        data-merged={isMerged}
        onClick={handleCardClick}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleCardClick(e);
          }
        }}
      >
        <div className="activity-card-icon">
          {getOperationIcon(opType, typeLabel, Boolean(incoming))}
        </div>
        <div className="activity-card-meta">
          <div className="activity-card-type">
            <span className="activity-card-operation" data-type={typeLabel}>
              {typeLabel}
              {isMerged && operationCount > 1 ? (
                <span className="activity-card-merged-indicator" title={`Merged ${operationCount} operations`}>
                  {' '}({operationCount})
                </span>
              ) : null}
            </span>
            <span className="activity-card-age">{age}</span>
          </div>
          <div className="activity-card-addresses">
            {isTokenOperation && to && typeLabel !== 'Token Creation Fee' ? (
              <div className="activity-card-address">
                <span className="activity-card-label">Token:</span>
                <span className="activity-card-text" title={to}>
                  {to.startsWith('Token:') ? to.replace('Token: ', '') : to}
                </span>
              </div>
            ) : null}

            {isInfoOperation && to ? (
              <div className="activity-card-address">
                <span className="activity-card-label">Target:</span>
                <span className="activity-card-text" title={to}>
                  {to.startsWith('Token:') ? to.replace('Token: ', '') : to}
                </span>
              </div>
            ) : null}

            {typeLabel === 'Received' && from ? (
              <div className="activity-card-address">
                <span className="activity-card-label">From:</span>
                <a href={`${accountBase}${from}`} target="_blank" rel="noopener noreferrer" className="activity-card-link" title={from}>
                  {from.length <= 8 ? from : `${from.slice(0, 4)}...${from.slice(-4)}`}
                </a>
              </div>
            ) : null}

            {typeLabel === 'Sent' && to ? (
              <div className="activity-card-address">
                <span className="activity-card-label">To:</span>
                <a href={`${accountBase}${to}`} target="_blank" rel="noopener noreferrer" className="activity-card-link" title={to}>
                  {to.length <= 8 ? to : `${to.slice(0, 4)}...${to.slice(-4)}`}
                </a>
              </div>
            ) : null}

            {typeLabel !== 'Sent' && typeLabel !== 'Received' && !isTokenOperation && !isInfoOperation ? (
              <>
                {from ? (
                  <div className="activity-card-address">
                    <span className="activity-card-label">From:</span>
                    <a href={`${accountBase}${from}`} target="_blank" rel="noopener noreferrer" className="activity-card-link" title={from}>
                      {from.length <= 8 ? from : `${from.slice(0, 4)}...${from.slice(-4)}`}
                    </a>
                  </div>
                ) : null}
                {to ? (
                  <div className="activity-card-address">
                    <span className="activity-card-label">To:</span>
                    <a href={`${accountBase}${to}`} target="_blank" rel="noopener noreferrer" className="activity-card-link" title={to}>
                      {to.length <= 8 ? to : `${to.slice(0, 4)}...${to.slice(-4)}`}
                    </a>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </div>
        <div className="activity-card-amount">
          <div
            className={`activity-card-amount-value ${
              !shouldShowAmount ? 'text-gray-400' : displayAmountText.startsWith('+') ? 'text-green-400' : 'text-red-400'
            }`}
          >
            {shouldShowAmount ? (
              <>
                <span>{displayAmountText}</span>
                {tokenTicker && !displayAmountText.includes(tokenTicker) ? (
                  <span className="activity-card-token">{tokenTicker}</span>
                ) : null}
              </>
            ) : (
              <span className="activity-card-token" aria-hidden="true">—</span>
            )}
          </div>
          {blockHash ? (
            <a className="activity-card-block" href={`${blockBase}${blockHash}`} target="_blank" rel="noopener noreferrer" title={`View block ${blockHash}`}>
              <SquareArrowOutUpRight className="w-4 h-4" />
            </a>
          ) : null}
        </div>
      </div>
    );
  }, [accountBase, blockBase, accountKey, tokenInfoMap, deriveTypeLabel, resolveTokenKey]);

  

  // Hydrate token info map from cache on key change
  React.useEffect(() => {
    const hydrated = hydrateTokenInfoFromCache(tokenCacheKey);
    setTokenInfoMap(hydrated);
  }, [tokenCacheKey]);

  const loadFirstPage = React.useCallback(async () => {
    if (!history || !accountKey) return;
    setLoading(true);
    try {
      const resp = await history({ depth: 20, cursor: null });
      const recs = Array.isArray(resp?.records) ? resp.records : [];
      setRecords(recs);
      const nextCur = typeof resp?.cursor === 'string' ? resp.cursor : null;
      cursorRef.current = nextCur;
      setHasMore(Boolean(resp?.hasMore));
      try {
        const sample = recs.slice(0, 5).map((r: unknown) => {
          const o = (r && typeof r === 'object') ? (r as Record<string, unknown>) : {};
          const eff = (o['effects'] && typeof o['effects'] === 'object') ? (o['effects'] as Record<string, unknown>) : undefined;
          return {
            id: o['id'],
            block: o['block'],
            type: o['type'],
            operationType: o['operationType'],
            from: typeof o['from'] === 'string' ? (o['from'] as string) : sx(o['from']),
            to: typeof o['to'] === 'string' ? (o['to'] as string) : sx(o['to']),
            token: sx(o['token']) || sx(o['tokenAddress']),
            effects: eff ? { token: sx(eff['token']), from: sx(eff['from']), to: sx(eff['to']) } : undefined,
          };
        });
        gDebug('[Activity] Loaded first history page', { count: recs.length, cursor: nextCur, hasMore: Boolean(resp?.hasMore), sample });
      } catch (e) { void e; }
    } finally {
      setLoading(false);
    }
  }, [history, accountKey]);

  const loadMore = React.useCallback(async () => {
    if (!history || !accountKey || !cursorRef.current) return;
    setLoading(true);
    try {
      const resp = await history({ depth: 20, cursor: cursorRef.current });
      const recs = Array.isArray(resp?.records) ? resp.records : [];
      setRecords((prev) => [...prev, ...recs]);
      const nextCur = typeof resp?.cursor === 'string' ? resp.cursor : null;
      cursorRef.current = nextCur;
      setHasMore(Boolean(resp?.hasMore));
      try {
        const sample = recs.slice(0, 5).map((r: unknown) => {
          const o = (r && typeof r === 'object') ? (r as Record<string, unknown>) : {};
          const eff = (o['effects'] && typeof o['effects'] === 'object') ? (o['effects'] as Record<string, unknown>) : undefined;
          return {
            id: o['id'],
            block: o['block'],
            type: o['type'],
            operationType: o['operationType'],
            from: typeof o['from'] === 'string' ? (o['from'] as string) : sx(o['from']),
            to: typeof o['to'] === 'string' ? (o['to'] as string) : sx(o['to']),
            token: sx(o['token']) || sx(o['tokenAddress']),
            effects: eff ? { token: sx(eff['token']), from: sx(eff['from']), to: sx(eff['to']) } : undefined,
          };
        });
        gDebug('[Activity] Appended history page', { count: recs.length, newCursor: nextCur, hasMore: Boolean(resp?.hasMore), sample });
      } catch (e) { void e; }
    } finally {
      setLoading(false);
    }
  }, [history, accountKey]);

  React.useEffect(() => {
    setRecords([]);
    cursorRef.current = null;
    setHasMore(false);
    if (accountKey && history) {
      void loadFirstPage();
    } else {
      setLoading(false);
    }
  }, [accountKey, history, loadFirstPage]);

  const normalized = React.useMemo(() => normalizeHistoryRecords(records, accountKey), [records, accountKey]);

  React.useEffect(() => {
    try {
      const sample = normalized.slice(0, 5).map((op) => ({ type: op?.type, operationType: op?.operationType, from: op?.from, to: op?.to, token: (op as unknown as Record<string, unknown>)['token'] || (op as unknown as Record<string, unknown>)['tokenAddress'], fmt: op?.formattedAmount }));
      gDebug('[Activity] Normalized records', { count: normalized.length, sample });
    } catch (e) { void e; }
  }, [normalized]);

  // Ensure token metadata is available for tokens present in normalized records
  const ensureTokenInfos = React.useCallback(async () => {
    const tokens = new Set<string>();
    for (const op of normalized) {
      const t = (op as unknown as Record<string, unknown>)['token'] as string | undefined || (op as unknown as Record<string, unknown>)['tokenAddress'] as string | undefined || (op.operation && typeof op.operation === 'object' ? (op.operation as Record<string, unknown>)['token'] as string | undefined : undefined);
      if (typeof t === 'string' && t) tokens.add(t);
    }
    if (tokens.size === 0) return;

    const updates: TokenInfoMap = {};
    await Promise.all(
      Array.from(tokens).map(async (token) => {
        if (tokenInfoMap[token]) return;
        try {
          const processed = await processTokenMetadata(
            token,
            undefined,
            undefined,
            baseTokenAddress,
            getTokenMetadata,
          );
          updates[token] = {
            ticker: processed.ticker,
            decimals: typeof processed.decimals === 'number' ? processed.decimals : 0,
            fieldType: processed.fieldType || 'decimals',
            name: processed.name,
            metadata: processed.metadata,
          };
        } catch (e) {
          console.error(`Error processing token metadata for ${token}:`, e);
        }
      }),
    );

    if (Object.keys(updates).length > 0) {
      setTokenInfoMap((prev) => {
        const next = { ...prev, ...updates } as TokenInfoMap;
        persistTokenInfoToCache(tokenCacheKey, next);
        return next;
      });
    }
  }, [normalized, tokenInfoMap, baseTokenAddress, getTokenMetadata, tokenCacheKey]);

  React.useEffect(() => {
    void ensureTokenInfos();
  }, [ensureTokenInfos]);

  const grouped = React.useMemo(
    () => groupOperationsByBlock(normalized, tokenInfoMap, baseTokenAddress),
    [normalized, tokenInfoMap, baseTokenAddress],
  );

  React.useEffect(() => {
    try {
      const sample = grouped.slice(0, 5).map((op) => ({ type: op?.type, from: op?.from, to: op?.to, fmt: op?.formattedAmount, tokenTicker: (op as unknown as Record<string, unknown>)['tokenTicker'] }));
      gDebug('[Activity] Grouped operations ready', { count: grouped.length, sample });
    } catch (e) { void e; }
  }, [grouped]);

  

  

  if (!accountKey) {
    return (
      <div className="virtualized-card-list activity-tab-container">
        <div className="virtual-table-empty">Connect your Keeta wallet to pull on-chain activity.</div>
      </div>
    );
  }

  return (
    <div className="virtualized-card-list activity-tab-container">
      <div className="activity-card-list" aria-live="polite">
        {loading && grouped.length === 0 ? (
          skeletonItems
        ) : grouped.length === 0 ? (
          <div className="virtual-table-empty">No activity found</div>
        ) : (
          <>
            {grouped.map(renderActivityCard)}
            {loading ? <ActivityCardSkeleton /> : null}
            {hasMore ? (
              <button type="button" className="virtualized-load-more" onClick={() => void loadMore()} disabled={loading}>
                {loading ? 'Loading…' : 'Load more'}
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
