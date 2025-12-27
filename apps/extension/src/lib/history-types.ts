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
		memo: z.unknown().optional(),
		external: z.unknown().optional(),
		timestamp: z.union([z.number(), z.string(), z.bigint()]).optional(),
		operationType: z.union([z.string(), z.number()]).optional(),
		type: z.union([z.string(), z.number()]).optional(),
		voteStaple: z.unknown().optional(),
		effects: z.unknown().optional()
	})
	.strip();

export const normalizeHistoryTimestamp = (value: unknown): number | null => {
	if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
		return (Math.trunc(value));
	}

	if (typeof value === 'bigint' && value > 0n) {
		const asNumber = Number(value);
		return (Number.isFinite(asNumber) ? Math.trunc(asNumber) : null);
	}

	if (typeof value === 'string') {
		const trimmed = value.trim();
		if (!trimmed) {
			return (null);
		}
		const parsed = Number(trimmed);
		if (!Number.isFinite(parsed) || parsed <= 0) {
			return (null);
		}
		return (Math.trunc(parsed));
	}

	return (null);
};

export const safeParseHistoryRecord = (
	value: unknown
): { ok: true; data: HistoryRecordData } | { ok: false; issues: z.ZodError['issues'] } => {
	const parsed = HistoryRecordSchema.safeParse(value);
	if (!parsed.success) {
		return ({ ok: false, issues: parsed.error.issues });
	}
	return ({ ok: true, data: parsed.data });
};

export const HistoryEntryDbSchema: z.ZodType<HistoryEntryDB> = z
	.object({
		id: z.number().int().optional(),
		network: z.enum(['test', 'main']),
		accountAddress: z.string().min(1),
		tokenAddress: z.string().optional(),
		timestamp: z.number().int(),
		data: z.any(),
		fingerprint: z.string().min(1)
	})
	.strip() as z.ZodType<HistoryEntryDB>;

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
	if (sec < 60) { return(`${sec}s`); }
	const min = Math.floor(sec / 60);
	if (min < 60) { return(`${min}m`); }
	const hr = Math.floor(min / 60);
	if (hr < 24) { return(`${hr}h`); }
	const day = Math.floor(hr / 24);
	return(`${day}d`);
};
