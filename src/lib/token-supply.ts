import * as KeetaNet from '@keetanetwork/keetanet-client';
import { formatTokenAmount } from './token-service';
import type { TokenFieldType } from './token-service';
import type { GenericAccount, TokenAccount } from '@keetanetwork/wallet-core';
import { assertSignerAccount } from './keeta-account-types';
import { secureLogger } from './secure-logger';

type HistoryEntry = Awaited<ReturnType<KeetaNet.UserClient['history']>>[number];
type FilteredStapleMap = ReturnType<KeetaNet.UserClient['filterStapleOperations']>;
type FilteredStapleGroup = FilteredStapleMap[keyof FilteredStapleMap];
type FilteredStapleEntry = FilteredStapleGroup extends (infer Entry)[] ? Entry : never;
type StapleOperation = FilteredStapleEntry extends { filteredOperations: infer Ops }
  ? Ops extends (infer Operation)[]
    ? Operation
    : never
  : never;

type SupplyOperation = InstanceType<typeof KeetaNet.lib.Block.Operation.TOKEN_ADMIN_SUPPLY>;
type ModifyBalanceOperation = InstanceType<typeof KeetaNet.lib.Block.Operation.TOKEN_ADMIN_MODIFY_BALANCE>;
type SendOperation = InstanceType<typeof KeetaNet.lib.Block.Operation.SEND>;

const isSupplyOperation = (operation: StapleOperation): operation is SupplyOperation =>
  KeetaNet.lib.Block.Operation.TOKEN_ADMIN_SUPPLY.isInstance(operation);

const isModifyBalanceOperation = (
  operation: StapleOperation
): operation is ModifyBalanceOperation =>
  KeetaNet.lib.Block.Operation.TOKEN_ADMIN_MODIFY_BALANCE.isInstance(operation);

const isSendOperation = (operation: StapleOperation): operation is SendOperation =>
  KeetaNet.lib.Block.Operation.SEND.isInstance(operation);

const getSignedAmount = (amount: bigint, method: number | undefined): bigint => {
  if (method === KeetaNet.lib.Block.AdjustMethod.SUBTRACT) {
    return(-amount);
  }
  return(amount);
};

export type TokenSupplyState = {
  total: bigint;
  distributed: bigint;
  unallocated: bigint;
  decimals: number;
  fieldType: TokenFieldType;
  history: SupplyHistoryEntry[];
};

export type SupplyHistoryEntry = {
  id: string;
  timestamp: number;
  type: 'mint' | 'burn' | 'distribute';
  amount: bigint;
  formattedAmount: string;
  counterparty?: string;
};

export const formatSupplyAmount = (value: bigint, decimals: number, fieldType: TokenFieldType): string => {
  try {
    return(formatTokenAmount(value, {
      decimals,
      fieldType,
      ticker: ''
    }));
  } catch (error) {
    secureLogger.error('Failed to format supply amount:', error);
    return(value.toString());
  }
};

export const fetchTokenSupplyHistory = async (
  client: KeetaNet.UserClient,
  tokenAccount: TokenAccount,
  decimals: number,
  fieldType: TokenFieldType,
  depth = 50
): Promise<SupplyHistoryEntry[]> => {
  const entries = await client.history({ depth }, { account: tokenAccount });
  const voteStaples = entries.map((entry) => entry.voteStaple);
  const filtered = client.filterStapleOperations(voteStaples, { account: tokenAccount });
  const records: SupplyHistoryEntry[] = [];

  const tokenAccountKey = tokenAccount.publicKeyString.get();
  const entriesByHash = new Map<string, HistoryEntry>();

  for (const entry of entries) {
    const hash = entry.voteStaple.blocksHash?.toString();
    if (hash) {
      entriesByHash.set(hash, entry);
    }
  }

  for (const [hash, blocks] of Object.entries(filtered)) {
    const stapleEntry = entriesByHash.get(hash);

    for (const { block, filteredOperations } of blocks) {
      const blockTimestamp = block.date instanceof Date ? block.date.getTime() : Date.now();

      for (const operation of filteredOperations) {
        if (isSupplyOperation(operation)) {
          const amount = operation.amount;
          const type = operation.type === 'TokenSupplyIncrease' ? 'mint' : 'burn';
          const formattedAmount = formatSupplyAmount(amount, decimals, fieldType);

          records.push({
            id: `${hash}-supply`,
            timestamp: blockTimestamp,
            type,
            amount,
            formattedAmount,
            counterparty: undefined
          });
        } else if (isModifyBalanceOperation(operation)) {
          const amount = operation.amount;
          const type = operation.type === 'TokenModifyBalanceIncrease' ? 'mint' : 'burn';
          const formattedAmount = formatSupplyAmount(amount, decimals, fieldType);

          records.push({
            id: `${hash}-modify`,
            timestamp: blockTimestamp,
            type,
            amount,
            formattedAmount,
            counterparty: undefined // account property doesn't exist on this type
          });
        }
      }
    }
  }

  return(records.sort((a, b) => b.timestamp - a.timestamp));
};


export const executeSupplyOperation = async (
  client: KeetaNet.UserClient,
  tokenAccount: TokenAccount,
  amount: bigint,
  action: 'mint' | 'burn',
  _targetAccount?: GenericAccount
): Promise<void> => {
  const builder = client.initBuilder();

  // CRITICAL: Update accounts context to establish proper permission checks
  const signerAccount = assertSignerAccount(client.account);
  builder.updateAccounts({ signer: signerAccount, account: client.account });

  const currentAccount = client.account;
  const delta = action === 'mint' ? amount : -amount;

  // For burning, we only need to modify the supply (negative amount)
  // For minting, we modify the supply first, then the balance of the current account
  if (action === 'burn') {
    // Burn: reduce supply only
    builder.modifyTokenSupply(delta, { account: tokenAccount });
  } else {
    // Mint: increase supply first, then increase balance of current account
    builder.modifyTokenSupply(delta, { account: tokenAccount });
    builder.modifyTokenBalance(tokenAccount, delta, false, { account: currentAccount });
  }

  await client.publishBuilder(builder);
};

export const fetchTokenSupplyState = async (
  client: KeetaNet.UserClient,
  tokenAccount: TokenAccount,
  decimals: number,
  fieldType: TokenFieldType
): Promise<TokenSupplyState> => {
  const state = await client.state({ account: tokenAccount });
  const totalSupply = state.info?.supply ?? 0n;
  const balances = state.balances ?? [];

  // Find the token account's own balance (unallocated tokens)
  const tokenAccountBalance = balances.find(
    (balanceEntry) => balanceEntry.token.publicKeyString.get() === tokenAccount.publicKeyString.get()
  )?.balance ?? 0n;

  // Unallocated tokens are held by the token account itself
  const unallocated = tokenAccountBalance;

  // Distributed tokens = total supply - unallocated tokens
  const distributed = totalSupply - unallocated;

  const history = await fetchTokenSupplyHistory(client, tokenAccount, decimals, fieldType);

  return({
    total: totalSupply,
    distributed,
    unallocated,
    decimals,
    fieldType,
    history
  });
};
