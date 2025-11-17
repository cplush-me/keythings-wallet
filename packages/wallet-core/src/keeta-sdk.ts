import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { UserClient } from '@keetanetwork/keetanet-client';

const { Account, Permissions } = KeetaNet.lib;

export type AccountClass = typeof Account;
export type PermissionsClass = typeof Permissions;
export type GenericAccount = InstanceType<AccountClass>;
export type NonIdentifierAccount = ReturnType<GenericAccount['assertAccount']>;
export type TokenAccount = ReturnType<AccountClass['fromTokenPublicKey']>;
export type PermissionsInstance = InstanceType<PermissionsClass>;

type PermissionsAcceptedInput = Parameters<(typeof Permissions)['FromAcceptedTypes']>[0];
export type PermissionFlagNames = Extract<
  Parameters<(typeof Permissions)['BaseSet']['Create']>[0],
  string[]
>;

export type PermissionsInput =
  | PermissionsInstance
  | PermissionsAcceptedInput
  | PermissionFlagNames
  | null
  | undefined;

const DEFAULT_ACCESS_PERMISSION_INPUT: PermissionsAcceptedInput = [['ACCESS'], [] as number[]];

export { Account, Permissions };

const HEX_PATTERN = /^[0-9a-fA-F]+$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const normalisePermissionsInput = (
  value?: PermissionsInput,
): PermissionsInstance | PermissionsAcceptedInput | undefined => {
  if (!value) return undefined;

  if (value instanceof Permissions) {
    return value;
  }

  if (Array.isArray(value) && value.every((flag) => typeof flag === 'string')) {
    try {
      return new Permissions(value as PermissionFlagNames);
    } catch {
      return undefined;
    }
  }

  return value;
};

export const permissionsFromAcceptedTypes = (
  value?: PermissionsInput,
): PermissionsInstance | undefined => {
  const normalised = normalisePermissionsInput(value);
  if (!normalised) return undefined;

  if (normalised instanceof Permissions) {
    return normalised;
  }

  try {
    return Permissions.FromAcceptedTypes(normalised);
  } catch {
    return undefined;
  }
};

export const ensurePermissions = (
  value?: PermissionsInput,
  fallback: PermissionsAcceptedInput = DEFAULT_ACCESS_PERMISSION_INPUT,
): PermissionsInstance => {
  const resolved = permissionsFromAcceptedTypes(value);
  if (resolved) return resolved;

  const normalisedFallback =
    fallback instanceof Permissions ? fallback : normalisePermissionsInput(fallback) ?? DEFAULT_ACCESS_PERMISSION_INPUT;

  if (normalisedFallback instanceof Permissions) {
    return normalisedFallback;
  }

  return Permissions.FromAcceptedTypes(normalisedFallback);
};

export async function fetchAccountDefaultPermissions(
  client: UserClient,
  account: GenericAccount | string,
): Promise<PermissionsInstance> {
  try {
    const accountInstance =
      typeof account === 'string' ? (Account.fromPublicKeyString(account) as GenericAccount) : account;
    const state = await client.state({ account: accountInstance });
    return ensurePermissions(state.info?.defaultPermission ?? undefined);
  } catch {
    return ensurePermissions(DEFAULT_ACCESS_PERMISSION_INPUT);
  }
}

export function permissionFlags(permission?: PermissionsInstance | null): string[] {
  if (!permission) return [];

  try {
    const baseFlags = permission.base?.flags;
    return Array.isArray(baseFlags) ? [...baseFlags] : [];
  } catch {
    return [];
  }
}

export interface HistoryRecord extends Record<string, unknown> {
  id?: string;
  block?: string;
  to?: unknown;
  from?: unknown;
  amount?: string | bigint | number;
  token?: unknown;
  tokenAddress?: unknown;
  target?: unknown;
  account?: unknown;
  identifier?: unknown;
  method?: unknown;
  timestamp?: number;
  operationType?: string;
  type?: unknown;
  voteStaple?: unknown;
  effects?: unknown;
}

export interface HistoryPageOptions {
  cursor?: string | null;
  depth?: number;
}

export interface HistoryPageResult {
  records: HistoryRecord[];
  cursor: string | null;
  hasMore: boolean;
}

const toBigIntSafe = (value: unknown): bigint | null => {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number' && Number.isInteger(value)) return BigInt(value);
  if (typeof value === 'string' && value.trim().length > 0) {
    try {
      return BigInt(value);
    } catch {
      return null;
    }
  }
  return null;
};

const assignOperationField = (
  record: HistoryRecord,
  operation: Record<string, unknown>,
  key: Extract<keyof HistoryRecord, string>,
) => {
  if (key in operation) {
    (record as Record<string, unknown>)[key] = operation[key];
  }
};

const normalisePublicKeyValue = (value: unknown): string | null => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed && trimmed !== '[object Object]' ? trimmed : null;
  }

  if (value && typeof (value as { toString?: () => string }).toString === 'function') {
    try {
      const str = (value as { toString: () => string }).toString();
      if (typeof str === 'string') {
        const trimmed = str.trim();
        if (trimmed && trimmed !== '[object Object]') {
          return trimmed;
        }
      }
    } catch {
      return null;
    }
  }

  return null;
};

const extractPublicKeyString = (
  candidate: unknown,
): { token: string; account?: GenericAccount } | null => {
  if (!candidate) return null;

  if (typeof candidate === 'string') {
    const normalised = normalisePublicKeyValue(candidate);
    return normalised ? { token: normalised } : null;
  }

  if (KeetaNet.lib.Account.isInstance?.(candidate)) {
    const account = candidate as GenericAccount;
    const direct = normalisePublicKeyValue(
      (account.publicKeyString as { get?: () => unknown })?.get?.() ?? account.publicKeyString,
    );
    if (direct) {
      return { token: direct, account };
    }

    const fallback = normalisePublicKeyValue(candidate);
    return fallback ? { token: fallback, account } : null;
  }

  if (typeof candidate === 'object') {
    const candidateWithPk = candidate as { publicKeyString?: unknown };
    const fromField = normalisePublicKeyValue(candidateWithPk.publicKeyString);
    if (fromField) {
      return { token: fromField };
    }

    const fallback = normalisePublicKeyValue(candidate);
    return fallback ? { token: fallback } : null;
  }

  const fallback = normalisePublicKeyValue(candidate);
  return fallback ? { token: fallback } : null;
};

const normaliseBalanceEntry = (
  entry: Record<string, unknown>,
  keyHint?: string,
): HistoryRecord | null => {
  const tokenInfo = extractPublicKeyString(entry.token ?? keyHint) ?? (keyHint ? { token: keyHint } : null);
  if (!tokenInfo) return null;

  const balanceValue = toBigIntSafe(entry.balance ?? entry.amount) ?? 0n;
  const metadata = typeof entry.metadata === 'string' ? entry.metadata : undefined;

  return {
    token: tokenInfo.token,
    balance: balanceValue,
    tokenAccount: tokenInfo.account,
    metadata,
    raw: entry,
  } as HistoryRecord;
};

const normaliseOperationAmount = (amount: unknown): string | undefined => {
  const bigIntValue = toBigIntSafe(amount);
  if (bigIntValue !== null) {
    return bigIntValue.toString();
  }

  if (typeof amount === 'string') {
    const trimmed = amount.trim();
    if (trimmed.length === 0) {
      return undefined;
    }

    const parsed = toBigIntSafe(trimmed);
    return parsed !== null ? parsed.toString() : trimmed;
  }

  if (amount && typeof amount === 'object') {
    if ('value' in amount) {
      return normaliseOperationAmount((amount as { value?: unknown }).value);
    }

    if ('amount' in amount) {
      return normaliseOperationAmount((amount as { amount?: unknown }).amount);
    }

    if (typeof (amount as { toString?: () => string }).toString === 'function') {
      const str = (amount as { toString: () => string }).toString();
      if (typeof str === 'string') {
        return normaliseOperationAmount(str);
      }
    }
  }

  return undefined;
};

const normaliseBalancesPayload = (payload: unknown): HistoryRecord[] => {
  if (Array.isArray(payload)) {
    return payload
      .map((item) => (isRecord(item) ? normaliseBalanceEntry(item) : null))
      .filter((item): item is HistoryRecord => item !== null);
  }

  if (isRecord(payload)) {
    if ('balances' in payload) {
      return normaliseBalancesPayload(payload.balances);
    }

    return Object.entries(payload)
      .map(([key, value]) => (isRecord(value) ? normaliseBalanceEntry(value, key) : null))
      .filter((item): item is HistoryRecord => item !== null);
  }

  return [];
};

const toUpperHexString = (data: Uint8Array): string =>
  Array.from(data, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();

const fromHexString = (hex: string): Uint8Array => {
  const output = new Uint8Array(hex.length / 2);
  for (let index = 0; index < output.length; index += 1) {
    const position = index * 2;
    output[index] = parseInt(hex.slice(position, position + 2), 16);
  }
  return output;
};

export const seedBytesToString = (arr: Uint8Array): string => toUpperHexString(arr);

const normaliseSeedInput = (input: string): string => {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Seed string is empty');
  }

  const withoutPrefix = trimmed.replace(/^0x/i, '');
  const collapsed = withoutPrefix.replace(/\s+/g, '');

  if (!collapsed || collapsed.length % 2 !== 0 || !HEX_PATTERN.test(collapsed)) {
    throw new Error('Invalid seed string');
  }

  return collapsed.toUpperCase();
};

export const hexStringToBytes = (hex: string): Uint8Array => {
  const clean = normaliseSeedInput(hex);
  return fromHexString(clean);
};

const asSeedBuffer = async (seed: string | Uint8Array | ArrayBuffer): Promise<ArrayBuffer | string> => {
  if (typeof seed === 'string') {
    try {
      const normalised = normaliseSeedInput(seed);
      return normalised;
    } catch {
      const derived = await Account.seedFromPassphrase(seed.trim(), { asString: false });
      if (derived instanceof ArrayBuffer) {
        return derived;
      }
      const bytes = new Uint8Array(derived as ArrayBuffer);
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }
  }

  if (seed instanceof Uint8Array) {
    return seed.slice().buffer;
  }

  if (seed instanceof ArrayBuffer) {
    return seed;
  }

  throw new Error('Unsupported seed type');
};

export async function accountFromSeed(
  seed: string | Uint8Array | ArrayBuffer,
  index = 0,
): Promise<NonIdentifierAccount> {
  const seedBuffer = await asSeedBuffer(seed);
  const account = Account.fromSeed(seedBuffer, index) as GenericAccount;
  if (account.isIdentifier()) {
    throw new Error('Unsupported account type for signing operations');
  }
  return account.assertAccount() as NonIdentifierAccount;
}

export async function seedToBytes(seed: string): Promise<Uint8Array> {
  const buffer = await asSeedBuffer(seed);
  if (typeof buffer === 'string') {
    return fromHexString(buffer);
  }
  return new Uint8Array(buffer.slice(0));
}

export const deriveAccountPublicKeys = (
  seedBytes: Uint8Array,
  count = 1,
  startIndex = 0,
): string[] => {
  const seedHex = seedBytesToString(seedBytes);
  const addresses: string[] = [];
  for (let index = startIndex; index < startIndex + count; index += 1) {
    const acct = Account.fromSeed(seedHex, index);
    addresses.push(Account.toPublicKeyString(acct) as string);
  }
  return addresses;
};

export const normaliseBalances = (payload: unknown): HistoryRecord[] => normaliseBalancesPayload(payload);

export async function fetchHistoryPage(
  client: UserClient,
  options: HistoryPageOptions = {},
): Promise<HistoryPageResult> {
  const depth = Math.max(1, Math.min(options.depth ?? 15, 100));
  const query: Parameters<UserClient['history']>[0] = { depth };

  if (options.cursor) {
    query.startBlocksHash = options.cursor;
  }

  const response = await client.history(query);
  if (!Array.isArray(response) || response.length === 0) {
    return { records: [], cursor: null, hasMore: false };
  }

  type UserClientHistoryEntry = Awaited<ReturnType<UserClient['history']>>[number];
  type FilteredStapleMap = ReturnType<UserClient['filterStapleOperations']>;
  type StapleGroup = FilteredStapleMap[keyof FilteredStapleMap];
  type StapleEntry = StapleGroup extends Array<infer Entry> ? Entry : never;
  type StapleOperation = StapleEntry extends { filteredOperations: infer Ops }
    ? Ops extends Array<infer Operation>
      ? Operation
      : never
    : never;

  type VoteStaple = UserClientHistoryEntry['voteStaple'];
  type ComputedEffectOfBlocks = UserClientHistoryEntry['effects'];

  const staplesWithEffects = response.filter(
    (entry): entry is { voteStaple: VoteStaple; effects: ComputedEffectOfBlocks } =>
      Boolean(entry?.voteStaple && entry?.effects),
  );

  if (!staplesWithEffects.length) {
    return { records: [], cursor: null, hasMore: false };
  }

  const voteStaples = staplesWithEffects.map((entry) => entry.voteStaple);
  const filtered = client.filterStapleOperations(voteStaples);

  const stapleExtras = new Map<string, { voteStaple: VoteStaple; effects: ComputedEffectOfBlocks }>();
  for (const entry of staplesWithEffects) {
    const stapleHash = typeof entry.voteStaple.blocksHash?.toString === 'function'
      ? entry.voteStaple.blocksHash.toString()
      : undefined;

    if (stapleHash) {
      stapleExtras.set(stapleHash, entry);
    }
  }

  const historyRecords: HistoryRecord[] = [];

  for (const [stapleHash, blocks] of Object.entries(filtered)) {
    const extras = stapleExtras.get(stapleHash);

    for (let bIndex = 0; bIndex < blocks.length; bIndex += 1) {
      const { block, filteredOperations } = blocks[bIndex];
      const ts = block.date instanceof Date ? block.date.getTime() : 0;
      const blockHash = typeof block.hash?.toString === 'function' ? block.hash.toString() : undefined;

      for (let oIndex = 0; oIndex < filteredOperations.length; oIndex += 1) {
        const op = filteredOperations[oIndex] as StapleOperation;
        const operationDetails = op as unknown as Record<string, unknown>;
        const operationTypeValue = (op as { type?: unknown })?.type;
        const opIdFromOp =
          (typeof (operationDetails as { id?: unknown }).id === 'string'
            ? (operationDetails as { id: string }).id
            : undefined) ||
          (typeof (operationDetails as { hash?: unknown }).hash === 'string'
            ? (operationDetails as { hash: string }).hash
            : undefined);
        const stableId =
          opIdFromOp && opIdFromOp.length > 0
            ? opIdFromOp
            : typeof stapleHash === 'string' && stapleHash.length > 0
              ? `${stapleHash}:${bIndex}:${oIndex}`
              : blockHash
                ? `${blockHash}:${oIndex}`
                : `b${bIndex}:o${oIndex}`;

        const record: HistoryRecord = {
          id: stableId,
          block: blockHash,
          timestamp: ts,
          operationType: operationTypeValue !== undefined ? String(operationTypeValue) : 'UNKNOWN',
          type: operationTypeValue,
        };

        if ('amount' in operationDetails) {
          const normalisedAmount = normaliseOperationAmount((operationDetails as { amount?: unknown }).amount);
          if (normalisedAmount !== undefined) {
            record.amount = normalisedAmount;
          }
        }

        assignOperationField(record, operationDetails, 'from');
        assignOperationField(record, operationDetails, 'to');
        assignOperationField(record, operationDetails, 'token');
        assignOperationField(record, operationDetails, 'tokenAddress');
        assignOperationField(record, operationDetails, 'target');
        assignOperationField(record, operationDetails, 'account');
        assignOperationField(record, operationDetails, 'identifier');
        assignOperationField(record, operationDetails, 'method');

        if (extras) {
          record.voteStaple = extras.voteStaple;
          record.effects = extras.effects;
        }

        historyRecords.push(record);
      }
    }
  }

  historyRecords.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));

  const lastStaple = voteStaples[voteStaples.length - 1];
  const nextCursorCandidate = typeof lastStaple?.blocksHash?.toString === 'function'
    ? lastStaple.blocksHash.toString()
    : null;

  const cursor = nextCursorCandidate && nextCursorCandidate !== options.cursor ? nextCursorCandidate : null;
  const hasMore = Boolean(cursor);

  return {
    records: historyRecords,
    cursor,
    hasMore,
  };
}

export type KeetaSdkNetwork = 'test' | 'main' | 'staging' | 'dev';

export interface UserClientBootstrapResult {
  client: UserClient;
  account: NonIdentifierAccount;
  accountAddress: string;
  network: KeetaSdkNetwork;
}

export interface CreateUserClientOptions {
  accountIndex?: number;
  expectedAccountAddress?: string;
}

export async function createUserClientForSeed(
  network: KeetaSdkNetwork,
  seed: string | Uint8Array | ArrayBuffer,
  options: CreateUserClientOptions = {},
): Promise<UserClientBootstrapResult> {
  if (options.expectedAccountAddress) {
    const maxSearchIndex = 10;

    for (let index = 0; index <= maxSearchIndex; index++) {
      const testAccount = await accountFromSeed(seed, index);
      const testAddress = Account.toPublicKeyString(testAccount);

      if (testAddress === options.expectedAccountAddress) {
        const account = testAccount;
        const accountAddress = testAddress;
        const client = KeetaNet.UserClient.fromNetwork(network, account);

        return {
          client,
          account,
          accountAddress,
          network,
        };
      }
    }
  }

  const account = await accountFromSeed(seed, options.accountIndex ?? 0);
  const accountAddress = Account.toPublicKeyString(account);
  const client = KeetaNet.UserClient.fromNetwork(network, account);

  return {
    client,
    account,
    accountAddress,
    network,
  };
}

export async function destroyUserClient(client: UserClient | null | undefined): Promise<void> {
  if (!client || client.destroyed) return;

  try {
    await client.destroy();
  } catch {
    return;
  }
}

export async function recoverFromVotingConflict(client: UserClient): Promise<void> {
  try {
    await client.recover();
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(`Failed to recover from voting conflict: ${message}`);
  }
}

export async function quoteBuilderFee(
  client: UserClient,
  builder: ReturnType<UserClient['initBuilder']>,
): Promise<bigint> {
  await builder.computeBlocks();

  const quotes = await client.getQuotes(builder.blocks);
  type VoteQuote = Awaited<ReturnType<UserClient['getQuotes']>>[number];
  const amounts = quotes
    .map((quote: VoteQuote) => toBigIntSafe((quote as unknown as { fee?: { amount?: unknown } }).fee?.amount))
    .filter((amount): amount is bigint => amount !== null);

  if (!amounts.length) {
    throw new Error('No fee quotes returned');
  }

  return amounts.reduce((lowest: bigint, current: bigint) => (current < lowest ? current : lowest));
}
