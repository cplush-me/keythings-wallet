import React, { useMemo } from 'react';
import { Info, Loader2, Clock } from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import { z } from 'zod';
import { useLiveQuery } from 'dexie-react-hooks';
import { useUserClient } from '../lib/use-user-client';
import { db, type HistoryEntryDB } from '../lib/db';
import { numericToCanonicalOperationType } from '../lib/keeta-sdk-service';
import './pages/storage.css';

type StorageRecentActivityProps = {
	storageAddress: string;
	onBack: () => void;
};

const HistoryRecordSchema = z
	.object({
		operationType: z.string().optional(),
		type: z.union([z.string(), z.number()]).optional(),
		method: z.unknown().optional(),
		timestamp: z.number().optional(),
		amount: z.union([z.string(), z.number(), z.bigint()]).optional(),
		token: z.unknown().optional(),
		tokenAddress: z.unknown().optional()
	})
	.strip();

type HistoryRecordData = z.infer<typeof HistoryRecordSchema>;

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

const timeAgo = (ts: number): string => {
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

const resolveOperationType = (record: HistoryRecordData): string => {
	if (typeof record.operationType === 'string') {
		const trimmed = record.operationType.trim();
		if (!trimmed) {
			return'UNKNOWN';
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

	return'UNKNOWN';
};

const toAmountString = (candidate: unknown): string | null => {
	if (typeof candidate === 'bigint') {
		return candidate.toString();
	}
	if (typeof candidate === 'number' && Number.isFinite(candidate)) {
		return Math.trunc(candidate).toString();
	}
	if (typeof candidate === 'string') {
		const trimmed = candidate.trim();
		return trimmed.length > 0 ? trimmed : null;
	}
	return null;
};

const resolveSimpleTokenAddress = (record: HistoryRecordData): string | null => {
	const direct =
        (record as { tokenAddress?: unknown }).tokenAddress ??
        (record as { token?: unknown }).token;

	if (typeof direct === 'string') {
		const trimmed = direct.trim();
		return trimmed.length > 0 ? trimmed : null;
	}

	return null;
};

const shortenAddress = (value: string): string =>
	value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

const buildLabel = (canonicalType: string): string => {
	if (canonicalType === 'SEND') return'Sent';
	if (canonicalType === 'RECEIVE') return'Received';
	if (canonicalType === 'MODIFY_PERMISSIONS' || canonicalType === 'UPDATE_PERMISSIONS') {
		return'Modified Permissions';
	}
	if (canonicalType === 'SET_INFO') return'Updated Info';
	if (canonicalType === 'CREATE_IDENTIFIER') return'Created Identifier';
	return canonicalType || 'UNKNOWN';
};

export const StorageRecentActivity: React.FC<StorageRecentActivityProps> = ({ storageAddress, onBack }) => {
	const { account, network } = useUserClient();

	const normalizedNetwork = network === 'test' || network === 'main' ? network : null;
	const walletAddress = account?.publicKeyString?.toString?.() ?? '';

	const storageHistory = useLiveQuery(
		async () => {
			if (!normalizedNetwork || !walletAddress || !storageAddress) {
				return[] as HistoryEntryDB[];
			}

			const history = await db.history
				.where('[network+accountAddress]')
				.equals([normalizedNetwork, walletAddress])
				.reverse()
				.sortBy('timestamp');

			const target = storageAddress.toLowerCase();

			const filtered = history.filter((entry) => {
				try {
					const serialized = JSON.stringify(entry.data);
					return serialized.toLowerCase().includes(target);
				} catch {
					return false;
				}
			});

			return filtered.slice(0, 10);
		},
		[normalizedNetwork, walletAddress, storageAddress]
	);

	const activityRows = useMemo(() => {
		if (!storageHistory || !storageHistory.length) {
			return[] as {
				id: string;
				timestamp: number;
				type: string;
				label: string;
				method?: string;
				amountText?: string;
				tokenAddress?: string;
			}[];
		}

		const rows: {
			id: string;
			timestamp: number;
			type: string;
			label: string;
			method?: string;
			amountText?: string;
			tokenAddress?: string;
		}[] = [];

		for (const entry of storageHistory) {
			const parsedEntry = HistoryEntryDbSchema.safeParse(entry);
			if (!parsedEntry.success) {
				continue;
			}

			const recordResult = HistoryRecordSchema.safeParse(parsedEntry.data.data);
			if (!recordResult.success) {
				continue;
			}

			const record = recordResult.data;
			const type = resolveOperationType(record);
			const allowedTypes = [
				'SEND',
				'RECEIVE',
				'MODIFY_PERMISSIONS',
				'UPDATE_PERMISSIONS',
				'SET_INFO',
				'CREATE_IDENTIFIER'
			];
			if (!allowedTypes.includes(type)) {
				continue;
			}
			const method = typeof record.method === 'string' ? record.method : undefined;

			const label = buildLabel(type);
			const amountText = toAmountString(record.amount);
			const tokenAddress = resolveSimpleTokenAddress(record);

			rows.push({
				id: String(parsedEntry.data.id ?? parsedEntry.data.timestamp),
				timestamp: parsedEntry.data.timestamp,
				type,
				label,
				method,
				amountText: amountText ?? undefined,
				tokenAddress: tokenAddress ?? undefined
			});
		}

		return rows;
	}, [storageHistory]);

	return(
		<PopupShellAction
			title="Recent Activity"
			titleIcon={<Clock size={16} />}
			onBack={onBack}
			className="storage-detail-page"
		>
			<div className="manage-storage-content">
				<PopupPageHeader
					title="Recent Activity"
					subtitle="History of operations for this storage account."
				/>

				<div className="manage-storage-scroll-container">
					<div className="virtualized-card-list">
						<div className="activity-card-list" aria-live="polite">
							{!storageHistory ? (
								<div className="contacts-empty">
									<Loader2 size={16} className="animate-spin" />
									<span>Loading activity...</span>
								</div>
							) : activityRows.length === 0 ? (
								<div className="contacts-empty">
									<Info size={16} />
									<span>No recent activity.</span>
								</div>
							) : (
								activityRows.map((row) => (
									<div key={row.id} className="activity-card storage-detail-activity-card">
										<div className="activity-card-meta">
											<div className="activity-card-title storage-detail-activity-title">{row.label}</div>
											<div className="activity-card-subtitle storage-detail-activity-subtitle">
												{row.amountText && <span>{row.amountText}</span>}
												{row.amountText && row.tokenAddress && <span> · </span>}
												{row.tokenAddress && <span>{shortenAddress(row.tokenAddress)}</span>}
											</div>
										</div>
										<div className="activity-card-amount">
											<span className="activity-card-timestamp storage-detail-activity-timestamp">{timeAgo(row.timestamp)}</span>
										</div>
									</div>
								))
							)}
						</div>
					</div>
				</div>
			</div>
		</PopupShellAction>
	);
};
