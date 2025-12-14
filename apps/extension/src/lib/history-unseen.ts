import { z } from 'zod';

export const HISTORY_UNSEEN_STORAGE_KEY = 'keythings:history:unseen';

export const HistoryUnseenStateSchema = z
	.object({
		v: z.literal(1),
		stateByScope: z.record(
			z.string(),
			z
				.object({
					count: z.number().int().nonnegative(),
					lastSeenTimestamp: z.number().int().nonnegative().nullable().optional()
				})
				.strip()
		)
	})
	.strip();

export type HistoryUnseenState = z.infer<typeof HistoryUnseenStateSchema>;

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
