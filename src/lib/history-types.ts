import { z } from 'zod';
import type { HistoryEntryDB } from '~/lib/db';

export const HistoryRecordSchema = z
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

export const HistoryEntryDbSchema: z.ZodType<HistoryEntryDB> = z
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

export const AnchorOutboundStatusSchema = z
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

export const AnchorFxSwapStatusSchema = z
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

export type HistoryRecordData = z.infer<typeof HistoryRecordSchema>;
export type AnchorOutboundStatus = z.infer<typeof AnchorOutboundStatusSchema>;
export type AnchorFxSwapStatus = z.infer<typeof AnchorFxSwapStatusSchema>;

export interface ValidatedHistoryEntry extends HistoryEntryDB {
  data: HistoryRecordData;
}

export type Direction = 'in' | 'out' | 'neutral';

export interface HistoryRow {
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

export const timeAgo = (ts: number): string => {
  const diff = Date.now() - ts;
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return`${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return`${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return`${hr}h`;
  const day = Math.floor(hr / 24);
  return`${day}d`;
};
