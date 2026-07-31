import { Schema } from 'effect';

export const HISTORY_UNSEEN_STORAGE_KEY = 'keythings:history:unseen';

const HistoryUnseenCountSchema = Schema.Struct({
	count: Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(0)),
	lastSeenTimestamp: Schema.optional(Schema.Union(Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(0)), Schema.Null))
});

export const HistoryUnseenStateSchema = Schema.Struct({
	v: Schema.Literal(1),
	stateByScope: Schema.Record({ key: Schema.String, value: HistoryUnseenCountSchema })
});

export type HistoryUnseenState = Schema.Schema.Type<typeof HistoryUnseenStateSchema>;

export type HistoryUnseenScope = {
	network: 'test' | 'main';
	accountAddress: string;
};

export const buildHistoryUnseenScopeKey = ({ network, accountAddress }: HistoryUnseenScope): string =>
	`${network}:${accountAddress.toLowerCase()}`;

export const defaultHistoryUnseenState = (): HistoryUnseenState => ({
	v: 1,
	stateByScope: {}
});
