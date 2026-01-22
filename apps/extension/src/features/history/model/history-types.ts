import { Schema, Either } from 'effect';
import type { HistoryEntryDB } from '~/lib/db';

export const HistoryRecordSchema = Schema.Struct({
	id: Schema.optional(Schema.String),
	block: Schema.optional(Schema.String),
	to: Schema.optional(Schema.Unknown),
	from: Schema.optional(Schema.Unknown),
	amount: Schema.optional(Schema.Union(Schema.String, Schema.Number, Schema.BigInt)),
	token: Schema.optional(Schema.Unknown),
	tokenAddress: Schema.optional(Schema.Unknown),
	target: Schema.optional(Schema.Unknown),
	account: Schema.optional(Schema.Unknown),
	identifier: Schema.optional(Schema.Unknown),
	method: Schema.optional(Schema.Unknown),
	memo: Schema.optional(Schema.Unknown),
	external: Schema.optional(Schema.Unknown),
	timestamp: Schema.optional(Schema.Union(Schema.Number, Schema.String, Schema.BigInt)),
	operationType: Schema.optional(Schema.Union(Schema.String, Schema.Number)),
	type: Schema.optional(Schema.Union(Schema.String, Schema.Number)),
	voteStaple: Schema.optional(Schema.Unknown),
	effects: Schema.optional(Schema.Unknown)
});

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
): { ok: true; data: HistoryRecordData } | { ok: false; issues: unknown } => {
	const result = Schema.decodeUnknownEither(HistoryRecordSchema)(value);
	if (Either.isLeft(result)) {
		return ({ ok: false, issues: result.left });
	}
	return ({ ok: true, data: result.right });
};

export const HistoryEntryDbSchema: Schema.Schema<HistoryEntryDB, HistoryEntryDB, never> = Schema.Struct({
	id: Schema.optional(Schema.Number.pipe(Schema.int())),
	network: Schema.Union(Schema.Literal('test'), Schema.Literal('main')),
	accountAddress: Schema.String.pipe(Schema.minLength(1)),
	tokenAddress: Schema.optional(Schema.String),
	timestamp: Schema.Number.pipe(Schema.int()),
	data: Schema.Any,
	fingerprint: Schema.String.pipe(Schema.minLength(1))
});

export const AnchorOutboundStatusSchema = Schema.Struct({
	kind: Schema.Literal('anchor-outbound-status'),
	transferId: Schema.String,
	status: Schema.String,
	asset: Schema.optional(Schema.String),
	displayAmount: Schema.optional(Schema.String),
	ticker: Schema.optional(Schema.String),
	recipient: Schema.optional(Schema.String),
	evmTxHash: Schema.optional(Schema.String),
	from: Schema.optional(Schema.Unknown),
	to: Schema.optional(Schema.Unknown),
	fee: Schema.optional(Schema.Unknown),
	updatedAt: Schema.Number
});

export const AnchorFxSwapStatusSchema = Schema.Struct({
	kind: Schema.Literal('anchor-fx-swap-status'),
	exchangeId: Schema.String,
	status: Schema.String,
	fromToken: Schema.String,
	toToken: Schema.String,
	sendAmount: Schema.String,
	sendTicker: Schema.optional(Schema.String),
	receiveAmount: Schema.String,
	receiveTicker: Schema.optional(Schema.String),
	updatedAt: Schema.Number
});

export type HistoryRecordData = Schema.Schema.Type<typeof HistoryRecordSchema>;
export type AnchorOutboundStatus = Schema.Schema.Type<typeof AnchorOutboundStatusSchema>;
export type AnchorFxSwapStatus = Schema.Schema.Type<typeof AnchorFxSwapStatusSchema>;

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
	amountValue?: string;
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
	if (sec < 60) { return (`${sec}s`); }
	const min = Math.floor(sec / 60);
	if (min < 60) { return (`${min}m`); }
	const hr = Math.floor(min / 60);
	if (hr < 24) { return (`${hr}h`); }
	const day = Math.floor(hr / 24);
	return (`${day}d`);
};
