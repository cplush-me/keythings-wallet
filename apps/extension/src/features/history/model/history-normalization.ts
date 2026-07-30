import { numericToCanonicalOperationType } from '~/lib/keeta-sdk-service';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';
import { parseDecimalStringToBigInt } from '~/lib/keeta-amount-utils';
import type { TokenInfoMap } from '~/lib/token-service';
import type { Direction, HistoryRecordData, HistoryRow, ValidatedHistoryEntry } from './history-types';
import { timeAgo } from './history-types';
import { createDefaultTokenInfo } from '~/lib/token-service';
import type { TokenFieldType } from '~/lib/token-service';
import { secureLogger } from '~/lib/secure-logger';

const isObject = (val: unknown): val is { [key: string]: unknown } => {
	return (typeof val === 'object' && val !== null && !Array.isArray(val));
};

const hasCustomToString = (val: unknown): val is { toString(): string } => {
	return (typeof val === 'object' &&
		val !== null &&
		'toString' in val &&
		typeof val.toString === 'function' &&
		val.toString !== Object.prototype.toString);
};

export const serializeForLog = (value: unknown, depth = 0): unknown => {
	if (depth > 3) {
		return ('[MaxDepth]');
	}

	if (value === null || value === undefined) {
		return (value);
	}

	if (typeof value === 'bigint') {
		return (value.toString());
	}

	if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
		return (value);
	}

	if (Array.isArray(value)) {
		return (value.map((entry) => serializeForLog(entry, depth + 1)));
	}

	if (typeof value === 'function') {
		return (`[Function ${value.name || 'anonymous'}]`);
	}

	if (isObject(value)) {
		const result: { [key: string]: unknown } = {};
		for (const key of Object.getOwnPropertyNames(value)) {
			try {
				result[key] = serializeForLog(value[key], depth + 1);
			} catch {
				result[key] = '[Unserializable]';
			}
		}

		if (hasCustomToString(value)) {
			try {
				const printable: { toString(): string } = value;
				const toStringValue = printable.toString();
				if (toStringValue !== '[object Object]') {
					result.__toString = toStringValue;
				}
			} catch {
				// ignore toString errors
			}
		}

		return (result);
	}

	return ('[Unsupported]');
};

export const toBigIntMaybe = (value: unknown): bigint | null => {
	if (typeof value === 'bigint') {
		return (value);
	}

	if (typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value)) {
		return (BigInt(value));
	}

	if (typeof value === 'string') {
		const trimmed = value.trim();
		if (!trimmed) {
			return (null);
		}
		try {
			return (BigInt(trimmed));
		} catch {
			return (null);
		}
	}

	return (null);
};

const isFunction = (val: unknown): val is (...args: unknown[]) => unknown => {
	return (typeof val === 'function');
};

export const resolveAddressLike = (candidate: unknown, depth = 0): string | null => {
	if (depth > 5 || candidate === null || candidate === undefined) {
		return (null);
	}

	if (typeof candidate === 'string') {
		const trimmed = candidate.trim();
		return (trimmed.length > 0 ? trimmed : null);
	}

	if (typeof candidate === 'bigint') {
		return (candidate.toString());
	}

	if (typeof candidate === 'number' && Number.isFinite(candidate)) {
		return (candidate.toString());
	}

	if (isFunction(candidate)) {
		try {
			const result = candidate();
			return (resolveAddressLike(result, depth + 1));
		} catch {
			return (null);
		}
	}

	if (isObject(candidate)) {
		const accountLike = candidate;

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
				return (resolved);
			}
		}

		const getter = 'get' in candidate && typeof candidate.get === 'function' ? candidate.get : undefined;
		if (typeof getter === 'function') {
			try {
				const result: unknown = getter.call(candidate);
				const resolved = resolveAddressLike(result, depth + 1);
				if (resolved) {
					return (resolved);
				}
			} catch {
				// ignore getter errors
			}
		}
	}

	const normalized = normalizeAccountPublicKey(candidate);
	if (normalized && normalized !== '[object Object]') {
		return (normalized);
	}

	return (null);
};

const toStringMaybe = (val: unknown): string | undefined => {
	if (val === null || val === undefined) { return (undefined); }
	if (typeof val === 'string') { return (val); }
	if (typeof val === 'number' || typeof val === 'bigint') { return (String(val)); }
	return (undefined);
};

export const operationTypeToLabel = (operationType: number | string | undefined): string => {
	if (operationType === undefined) { return ('Transfer'); }
	const opType = typeof operationType === 'string' ? parseInt(operationType, 10) : operationType;
	const canonicalOp = numericToCanonicalOperationType(opType);
	switch (canonicalOp) {
		case 'SEND': return ('Transfer');
		case 'SET_REP': return ('Reputation');
		case 'SET_INFO': return ('Update Info');
		case 'MODIFY_PERMISSIONS': return ('Permissions');
		case 'CREATE_IDENTIFIER': return ('Identifier');
		case 'TOKEN_ADMIN_SUPPLY': return ('Mint');
		case 'TOKEN_ADMIN_MODIFY_BALANCE': return ('Modify Balance');
		case 'RECEIVE': return ('Receive');
		case 'ANCHOR_INBOUND': return ('Anchor Inbound');
		case 'ANCHOR_OUTBOUND': return ('Anchor Outbound');
		case 'ANCHOR_FX_SWAP': return ('Anchor FX Swap');
		default: return (`Transfer`);
	}
};

export const normalizeHistoryEntry = (
	entry: ValidatedHistoryEntry,
	tokenInfoMap: TokenInfoMap
): HistoryRow => {
	const data = entry.data;
	const fromStr = toStringMaybe(data?.from) ?? '';
	const toStr = toStringMaybe(data?.to) ?? '';
	const direction: Direction = entry.accountAddress === normalizeAccountPublicKey(fromStr)
		? 'out'
		: 'in';

	const operationType = data?.operationType ?? data?.type;
	const label = operationTypeToLabel(operationType);

	const fromAddress = fromStr;
	const toAddress = toStr;
	const amountRaw = data?.amount;
	let amountText = '0';
	let amountValue: string | undefined;
	const tokenTicker = 'TBD';
	const tokenAddress = toStringMaybe(data?.tokenAddress) ?? null;

	if (amountRaw !== undefined) {
		const amountBigInt = toBigIntMaybe(amountRaw);
		if (amountBigInt !== null) {
			const tokenInfo = tokenAddress ? tokenInfoMap[tokenAddress] : undefined;
			const decimalPlaces = tokenInfo?.decimalPlaces ?? 9;
			const displayAmount = parseDecimalStringToBigInt(amountBigInt.toString(), decimalPlaces);
			amountText = displayAmount.toString();
			amountValue = amountBigInt.toString();
		} else if (typeof amountRaw === 'string') {
			amountText = amountRaw;
		}
	}

	const timestampValue = data?.timestamp ?? entry.timestamp;
	let normalizedTimestamp: number;
	if (typeof timestampValue === 'bigint') {
		normalizedTimestamp = Number(timestampValue);
	} else if (typeof timestampValue === 'string') {
		normalizedTimestamp = Number(timestampValue);
	} else {
		normalizedTimestamp = timestampValue;
	}
	const age = timeAgo(normalizedTimestamp);

	return ({
		id: entry.fingerprint,
		timestamp: normalizedTimestamp,
		type: label,
		label,
		direction,
		from: fromAddress,
		to: toAddress,
		amountText,
		amountValue,
		tokenTicker,
		tokenAddress,
		age,
		block: toStringMaybe(data?.block) ?? undefined,
		identifierAddress: toStringMaybe(data?.identifier) ?? null,
		identifierLabel: undefined,
		permissionsTarget: toStringMaybe(data?.target) ?? null,
		isSelfSend: direction === 'out' && fromAddress === toAddress
	});
};

export const filterHistoryBySearch = (
	rows: HistoryRow[],
	searchTerm: string
): HistoryRow[] => {
	const normalizedSearch = searchTerm.trim().toLowerCase();
	if (!normalizedSearch) { return (rows); }
	return (rows.filter((row) => {
		const searchableText = [
			row.from,
			row.to,
			row.amountText,
			row.tokenTicker,
			row.label,
			row.identifierAddress ?? '',
			row.identifierLabel ?? ''
		].join(' ').toLowerCase();
		return (searchableText.includes(normalizedSearch));
	}));
};

export const deriveTokenAdminDeltaFromEffects = (effects: unknown, tokenAddress: string): bigint | null => {
	if (!isObject(effects)) {
		return (null);
	}

	const accounts = effects.accounts;
	if (!isObject(accounts)) {
		return (null);
	}

	const accountEffects = accounts[tokenAddress];
	if (!isObject(accountEffects)) {
		return (null);
	}

	const fields = accountEffects.fields;
	if (!isObject(fields)) {
		return (null);
	}

	const supply = fields.supply;
	if (!Array.isArray(supply)) {
		return (null);
	}

	let total = 0n;
	let hasAny = false;

	for (const entry of supply) {
		if (!isObject(entry)) {
			continue;
		}

		const raw = entry.value;
		const parsed = toBigIntMaybe(raw);
		if (parsed === null) {
			continue;
		}
		total += parsed;
		hasAny = true;
	}

	return (hasAny ? total : null);
};

export const resolveIdentifierAddressFromRecord = (
	record: HistoryRecordData,
	accountAddress?: string,
	baseTokenAddress?: string | null
): string | null => {
	const direct = resolveAddressLike(record.identifier);
	if (direct) {
		return (direct);
	}

	const accountLower = typeof accountAddress === 'string' && accountAddress ? accountAddress.toLowerCase() : null;
	const baseLower = typeof baseTokenAddress === 'string' && baseTokenAddress ? baseTokenAddress.toLowerCase() : null;

	const effects = record.effects;
	if (isObject(effects)) {
		const fromEffects =
			resolveAddressLike(effects.identifier) ??
			resolveAddressLike(effects.account) ??
			resolveAddressLike(effects.target);

		if (fromEffects) {
			return (fromEffects);
		}

		const possibleNewAccounts = effects.possibleNewAccounts;
		if (isObject(possibleNewAccounts)) {
			for (const [key, value] of Object.entries(possibleNewAccounts)) {
				const trimmedKey = key.trim();
				if (trimmedKey) {
					const lower = trimmedKey.toLowerCase();
					if (accountLower && lower === accountLower) {
						continue;
					}
					if (baseLower && lower === baseLower) {
						continue;
					}
					return (trimmedKey);
				}
				const fromValue = resolveAddressLike(value);
				if (fromValue) {
					return (fromValue);
				}
			}
		}

		const accountsMap = effects.accounts;
		if (isObject(accountsMap)) {
			const candidates: string[] = [];
			for (const key of Object.keys(accountsMap)) {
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
				return (candidates[0]);
			}

			if (candidates.length > 1) {
				return (candidates[0]);
			}
		}
	}

	const voteStaple = record.voteStaple;
	if (isObject(voteStaple)) {
		const blocks = voteStaple.blocks;
		if (Array.isArray(blocks)) {
			for (const block of blocks) {
				if (!isObject(block)) {
					continue;
				}
				const operations = block.operations;
				if (!Array.isArray(operations)) {
					continue;
				}
				for (const op of operations) {
					if (!isObject(op)) {
						continue;
					}

					const typeValue = op.type;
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
							resolveAddressLike(op.identifier) ??
							resolveAddressLike(op.account) ??
							resolveAddressLike(op.token);
						if (fromOp) {
							return (fromOp);
						}
					}
				}
			}
		}
	}

	return (null);
};

export const resolveCounterpartyAddress = (
	record: HistoryRecordData,
	accountAddress: string,
	tokenAddress?: string | null
): string | null => {
	if (!accountAddress) {
		return (null);
	}

	const accountLower = accountAddress.toLowerCase();
	const tokenLower = tokenAddress ? tokenAddress.toLowerCase() : null;

	const shouldSkip = (value: string): boolean => {
		const lower = value.toLowerCase();
		if (lower === accountLower) {
			return (true);
		}
		if (tokenLower && lower === tokenLower) {
			return (true);
		}
		return (false);
	};

	const tokenBalanceEntries = (): { account: string; delta: bigint }[] => {
		const effectsValue = record.effects;
		if (!isObject(effectsValue)) {
			return ([]);
		}

		const accounts = effectsValue.accounts;
		if (!isObject(accounts)) {
			return ([]);
		}

		const result: { account: string; delta: bigint }[] = [];
		for (const [accountKey, accountEntry] of Object.entries(accounts)) {
			if (!accountKey || shouldSkip(accountKey)) {
				continue;
			}
			if (!isObject(accountEntry)) {
				continue;
			}
			const fieldsVal = accountEntry.fields;
			if (!isObject(fieldsVal)) {
				continue;
			}
			const balanceVal = fieldsVal.balance;
			if (!isObject(balanceVal)) {
				continue;
			}

			const deltas = tokenAddress
				? (balanceVal[tokenAddress] ?? [])
				: Object.values(balanceVal).flat();

			if (!Array.isArray(deltas)) {
				continue;
			}

			let aggregate = 0n;
			let hasDelta = false;
			for (const deltaEntry of deltas) {
				if (!isObject(deltaEntry)) {
					continue;
				}
				const parsed = toBigIntMaybe(deltaEntry.value);
				if (parsed === null) {
					continue;
				}
				aggregate += parsed;
				hasDelta = true;
			}

			if (!hasDelta || aggregate === 0n) {
				continue;
			}

			result.push({ account: accountKey, delta: aggregate });
		}

		return (result);
	};

	const balanceCandidates = tokenBalanceEntries();
	if (balanceCandidates.length === 1) {
		return (balanceCandidates[0].account);
	}

	if (balanceCandidates.length > 1) {
		const opposing = balanceCandidates.find((entry) => entry.delta < 0n) ?? balanceCandidates[0];
		return (opposing.account);
	}

	return (null);
};

export const resolvePermissionsTargetFromRecord = (record: HistoryRecordData): string | null => {
	const directCandidates: unknown[] = [
		record.target,
		record.account,
		record.identifier,
		record.token,
		record.tokenAddress
	];

	for (const candidate of directCandidates) {
		const resolved = resolveAddressLike(candidate);
		if (resolved) {
			return (resolved);
		}
	}

	const voteStaple = record.voteStaple;
	if (isObject(voteStaple)) {
		const blocks = voteStaple.blocks;
		if (Array.isArray(blocks)) {
			for (const block of blocks) {
				if (!isObject(block)) {
					continue;
				}
				const operations = block.operations;
				if (!Array.isArray(operations)) {
					continue;
				}
				for (const op of operations) {
					if (!isObject(op)) {
						continue;
					}

					const typeValue = op.type;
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

					if (opType === 'MODIFY_PERMISSIONS') {
						const candidate =
							op.target ??
							op.account ??
							op.identifier ??
							op.token ??
							op.tokenAddress;
						const resolved = resolveAddressLike(candidate);
						if (resolved) {
							return (resolved);
						}
					}
				}
			}
		}
	}

	return (null);
};

export const normaliseAnchorStatus = (
	status: string | undefined
): { label: string; tone: 'pending' | 'in_progress' | 'success' | 'error' | 'unknown' } => {
	if (!status) {
		return ({ label: 'Pending', tone: 'pending' });
	}

	const raw = status.trim();
	const lower = raw.toLowerCase();

	if (lower.includes('failed') || lower.includes('error') || lower.includes('cancelled') || lower.includes('canceled')) {
		return ({ label: 'Failed', tone: 'error' });
	}

	if (lower.includes('completed') || lower.includes('final') || lower.includes('success')) {
		return ({ label: 'Completed', tone: 'success' });
	}

	if (
		lower.includes('in_progress') ||
		lower.includes('in progress') ||
		lower.includes('processing') ||
		lower.includes('transferring')
	) {
		return ({ label: 'In Progress', tone: 'in_progress' });
	}

	if (lower.includes('pending') || lower.includes('created') || lower.includes('initiated')) {
		return ({ label: 'Pending', tone: 'pending' });
	}

	return ({ label: raw, tone: 'unknown' });
};

export const resolveOperationType = (record: HistoryRecordData, _ignoreAccountAddress?: string): string => {
	if (typeof record.operationType === 'string') {
		const trimmed = record.operationType.trim();
		if (!trimmed) {
			return ('UNKNOWN');
		}
		if (/^\d+$/.test(trimmed)) {
			return (numericToCanonicalOperationType(Number.parseInt(trimmed, 10)));
		}
		return (trimmed.toUpperCase());
	}

	if (typeof record.operationType === 'number') {
		return (numericToCanonicalOperationType(record.operationType));
	}

	if (typeof record.type === 'number') {
		return (numericToCanonicalOperationType(record.type));
	}

	if (typeof record.type === 'string' && /^\d+$/.test(record.type)) {
		return (numericToCanonicalOperationType(Number.parseInt(record.type, 10)));
	}

	return ('UNKNOWN');
};

export const resolveTokenAddressFromRecord = (
	record: HistoryRecordData,
	baseTokenAddress?: string,
	accountAddress?: string,
	baseTokenTicker?: string
): string | null => {
	const opType = resolveOperationType(record, accountAddress);
	const baseLower = baseTokenAddress?.toLowerCase() ?? null;
	const baseTickerLower = baseTokenTicker?.toLowerCase() ?? null;

	const normalizeTokenCandidate = (candidate: string | null): string | null => {
		if (!candidate) {
			return (null);
		}
		const lower = candidate.toLowerCase();
		if (baseLower && lower === baseLower) {
			return (baseTokenAddress ?? candidate);
		}
		if (baseTickerLower && lower === baseTickerLower) {
			return (baseTokenAddress ?? candidate);
		}
		return (candidate);
	};

	if (opType === 'CREATE_IDENTIFIER') {
		return (null);
	}

	const directCandidate = record.tokenAddress ?? record.token;

	let resolved = resolveAddressLike(directCandidate);
	if (resolved) {
		return (normalizeTokenCandidate(resolved));
	}

	const effects = record.effects;
	if (isObject(effects)) {
		const tokenLike =
			effects.token ??
			effects.account ??
			effects.target ??
			effects.identifier;

		resolved = resolveAddressLike(tokenLike);
		if (resolved) {
			return (normalizeTokenCandidate(resolved));
		}

		const accountsMap = effects.accounts;
		if (isObject(accountsMap)) {
			const tokenKeys = new Set<string>();

			for (const [, accountVal] of Object.entries(accountsMap)) {
				if (!isObject(accountVal)) {
					continue;
				}

				const fieldsVal = accountVal.fields;
				if (!isObject(fieldsVal)) {
					continue;
				}

				const balanceVal = fieldsVal.balance;
				if (!isObject(balanceVal)) {
					continue;
				}

				for (const tokenKey of Object.keys(balanceVal)) {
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
				if (baseTokenAddress && tokenKeys.has(baseTokenAddress) && tokenKeys.size > 1) {
					for (const candidateKey of tokenKeys) {
						if (candidateKey !== baseTokenAddress) {
							return (normalizeTokenCandidate(candidateKey));
						}
					}
				}

				const [firstTokenKey] = tokenKeys;
				if (firstTokenKey) {
					return (normalizeTokenCandidate(firstTokenKey));
				}
			}
		}
	}

	const voteStaple = record.voteStaple;
	if (isObject(voteStaple)) {
		const blocks = voteStaple.blocks;
		if (Array.isArray(blocks)) {
			for (const stapleBlock of blocks) {
				if (!isObject(stapleBlock)) {
					continue;
				}

				const blockTokenLike =
					stapleBlock.token ??
					stapleBlock.tokenAddress ??
					stapleBlock.identifier;

				const resolvedBlock = resolveAddressLike(blockTokenLike);
				if (resolvedBlock) {
					return (normalizeTokenCandidate(resolvedBlock));
				}

				const operations = stapleBlock.operations;
				if (!Array.isArray(operations)) {
					continue;
				}

				for (const op of operations) {
					if (!isObject(op)) {
						continue;
					}

					const tokenLike = op.token ?? op.tokenAddress ?? op.identifier;
					const resolvedOp = resolveAddressLike(tokenLike);
					if (resolvedOp) {
						return (normalizeTokenCandidate(resolvedOp));
					}
				}
			}
		}
	}

	if (!resolved && (opType === 'SEND' || opType === 'RECEIVE')) {
		let firstBlockToken: unknown;
		let firstOpToken: unknown;

		const voteStapleForDebug = record.voteStaple;
		if (isObject(voteStapleForDebug)) {
			const blocksForDebug = voteStapleForDebug.blocks;
			if (Array.isArray(blocksForDebug) && blocksForDebug.length > 0) {
				const primaryBlock: unknown = blocksForDebug[0];
				if (isObject(primaryBlock)) {
					firstBlockToken =
						primaryBlock.token ??
						primaryBlock.tokenAddress ??
						primaryBlock.identifier;

					const operationsForDebug = primaryBlock.operations;
					if (Array.isArray(operationsForDebug) && operationsForDebug.length > 0) {
						const primaryOp: unknown = operationsForDebug[0];
						if (isObject(primaryOp)) {
							firstOpToken =
								primaryOp.token ??
								primaryOp.tokenAddress ??
								primaryOp.identifier;
						}
					}
				}
			}
		}

		secureLogger.debug(
			'[HistoryTab.tokenDebug]',
			serializeForLog({
				id: record.id ?? '(unknown)',
				opType,
				directCandidate,
				effectsToken: isObject(effects) ? effects.token : undefined,
				effectsAccount: isObject(effects) ? effects.account : undefined,
				effectsTarget: isObject(effects) ? effects.target : undefined,
				effectsIdentifier: isObject(effects) ? effects.identifier : undefined,
				firstBlockToken,
				firstOpToken
			})
		);
	}

	if (
		baseTokenAddress &&
		(opType === 'SET_REP' ||
			opType === 'SET_INFO' ||
			opType === 'UPDATE_PERMISSIONS' ||
			opType === 'TOKEN_ADMIN_SUPPLY')
	) {
		return (baseTokenAddress);
	}

	return (null);
};

export const normaliseAmount = (
	candidate: unknown,
	decimalPlaces: number,
	_ignoreFieldType: 'decimalPlaces'
): { raw: string; value?: bigint } => {
	if (typeof candidate === 'bigint') {
		return ({ raw: candidate.toString(), value: candidate });
	}

	if (typeof candidate === 'number' && Number.isFinite(candidate)) {
		const intVal = BigInt(Math.trunc(candidate));
		return ({ raw: intVal.toString(), value: intVal });
	}

	if (typeof candidate === 'string') {
		const trimmed = candidate.trim();
		if (!trimmed) {
			return ({ raw: '0' });
		}

		if (/^[-+]?\d+$/.test(trimmed)) {
			try {
				const intVal = BigInt(trimmed);
				return ({ raw: trimmed, value: intVal });
			} catch {
				return ({ raw: trimmed });
			}
		}

		try {
			const parsed = parseDecimalStringToBigInt(trimmed, decimalPlaces);
			return ({ raw: trimmed, value: parsed });
		} catch {
			return ({ raw: trimmed });
		}
	}

	return ({ raw: '0' });
};

interface NormalizeHistoryRowsContext {
	entries: ValidatedHistoryEntry[];
	accountAddress: string;
	baseTokenAddress?: string | null;
	baseTokenInfo: { decimalPlaces: number; fieldType: TokenFieldType; ticker: string; currencyCode?: string } | null;
	tokenInfoMap: TokenInfoMap;
	formatBalance: (amount: bigint, decimalPlaces: number, fieldType: TokenFieldType, ticker?: string) => string;
	logRow?: (payload: { [key: string]: unknown }) => void;
}

export const normalizeHistoryRows = (context: NormalizeHistoryRowsContext): HistoryRow[] => {
	const {
		entries,
		accountAddress,
		baseTokenAddress,
		baseTokenInfo,
		tokenInfoMap,
		formatBalance,
		logRow
	} = context;

	if (!entries.length) {
		return ([]);
	}

	const accountLower = accountAddress.toLowerCase();
	const effectiveBaseTokenAddress = baseTokenAddress ?? undefined;
	const baseTokenTicker = baseTokenAddress ? tokenInfoMap[baseTokenAddress]?.ticker ?? 'KTA' : undefined;

	const resolveDirectionFromEffects = (
		record: HistoryRecordData,
		tokenAddress: string | null,
		canonicalType: string
	): { direction: Direction; canonicalType: string } | null => {
		const isTransferLike = canonicalType === 'SEND' || canonicalType === 'RECEIVE' || canonicalType === 'TRANSFER';
		if (!isTransferLike || !accountAddress) {
			return (null);
		}

		const effects = record.effects;
		if (!isObject(effects)) {
			return (null);
		}

		const accountsMap = effects.accounts;
		if (!isObject(accountsMap)) {
			return (null);
		}

		const accountEntryDirect = accountsMap[accountAddress];
		const accountEntry =
			accountEntryDirect ?? Object.entries(accountsMap).find(([key]) => key.trim().toLowerCase() === accountLower)?.[1];
		if (!isObject(accountEntry)) {
			return (null);
		}

		const fieldsVal = accountEntry.fields;
		if (!isObject(fieldsVal)) {
			return (null);
		}

		const balanceVal = fieldsVal.balance;
		if (!isObject(balanceVal)) {
			return (null);
		}

		const rawDeltas = tokenAddress
			? (balanceVal[tokenAddress] ?? [])
			: Object.values(balanceVal).flat();

		if (!Array.isArray(rawDeltas) || rawDeltas.length === 0) {
			return (null);
		}

		let totalDelta = 0n;
		let hasDelta = false;
		for (const deltaEntry of rawDeltas) {
			if (!isObject(deltaEntry)) {
				continue;
			}
			const parsed = toBigIntMaybe(deltaEntry.value);
			if (parsed === null) {
				continue;
			}
			totalDelta += parsed;
			hasDelta = true;
		}

		if (!hasDelta || totalDelta === 0n) {
			return (null);
		}

		const direction: Direction = totalDelta > 0n ? 'in' : 'out';
		return ({ direction, canonicalType });
	};

	const buildLabel = (type: string, direction: Direction): string => {
		if (type === 'ANCHOR_PAYOUT') {
			return ('Anchor payout');
		}
		if (type === 'SEND' || type === 'RECEIVE') {
			if (direction === 'in') {
				return ('Received');
			}
			if (direction === 'out') {
				return ('Sent');
			}
			return (type === 'SEND' ? 'Sent' : 'Received');
		}
		if (type === 'MODIFY_PERMISSIONS') {
			return ('Modified Permissions');
		}
		if (type === 'TOKEN_ADMIN_MODIFY_BALANCE') {
			return ('Distribute');
		}
		if (type === 'TOKEN_ADMIN_SUPPLY') {
			return ('Mint/Burn');
		}
		if (type === 'CREATE_IDENTIFIER') {
			return ('Created Identifier');
		}
		if (type === 'MANAGE_CERTIFICATE') {
			return ('Created Certificate');
		}
		if (type === 'SET_INFO') {
			return ('Set Info');
		}
		return (type || 'UNKNOWN');
	};

	const rowsAccum: HistoryRow[] = [];

	for (const entry of entries) {
		const record = entry.data;
		let canonicalType = resolveOperationType(record, accountAddress);

		if (canonicalType === 'ANCHOR_PAYOUT') {
			const ts = typeof record.timestamp === 'number' ? record.timestamp : entry.timestamp;
			const method = isObject(record.method) ? record.method : undefined;
			const status = typeof method?.status === 'string' ? method.status.trim() : '';
			const statusMeta = normaliseAnchorStatus(status);
			const label = `Anchor payout (${statusMeta.label})`;
			const fromAddress = resolveAddressLike(record.from) ?? '';
			const toAddress = resolveAddressLike(record.to) ?? '';
			const tokenAddress = resolveTokenAddressFromRecord(
				record,
				effectiveBaseTokenAddress,
				accountAddress,
				baseTokenTicker
			);
			const tokenInfo = tokenAddress ? tokenInfoMap[tokenAddress] ?? createDefaultTokenInfo(tokenAddress) : createDefaultTokenInfo();
			const { value: amountValue } = normaliseAmount(record.amount, tokenInfo.decimalPlaces, tokenInfo.fieldType);
			const formattedAmount = amountValue !== undefined && amountValue !== 0n
				? `-${formatBalance(amountValue < 0n ? -amountValue : amountValue, tokenInfo.decimalPlaces, tokenInfo.fieldType, tokenInfo.ticker)}`
				: '';

			rowsAccum.push({
				id: (typeof method?.transferId === 'string' ? method.transferId : '') || (entry.fingerprint ?? entry.id ?? ts),
				timestamp: ts,
				type: 'ANCHOR_PAYOUT',
				label,
				direction: 'in',
				from: fromAddress,
				to: toAddress,
				amountText: formattedAmount,
				tokenTicker: tokenInfo.ticker,
				tokenAddress,
				block: typeof record.block === 'string' ? record.block : undefined,
				age: timeAgo(ts),
				isSelfSend: false
			});
			continue;
		}

		if (canonicalType.includes('FEE')) {
			continue;
		}

		const ts = typeof record.timestamp === 'number' ? record.timestamp : entry.timestamp;
		const block = typeof record.block === 'string' ? record.block : undefined;

		let fromAddress = resolveAddressLike(record.from) ?? '';
		let toAddress = resolveAddressLike(record.to) ?? '';

		let tokenAddress = resolveTokenAddressFromRecord(
			record,
			effectiveBaseTokenAddress,
			accountAddress,
			baseTokenTicker
		);

		const isBaseTokenType =
			baseTokenAddress &&
			(canonicalType === 'Network Fees' || canonicalType === 'Token Creation Fee');

		if (!tokenAddress && isBaseTokenType && baseTokenAddress) {
			tokenAddress = baseTokenAddress;
		}

		const fromMatchesAccount = accountLower && fromAddress?.toLowerCase() === accountLower;
		const toMatchesAccount = accountLower && toAddress?.toLowerCase() === accountLower;

		let isSelfSend = false;

		let direction: Direction = 'neutral';

		if (toMatchesAccount && !fromMatchesAccount) {
			direction = 'in';
		} else if (fromMatchesAccount && !toMatchesAccount) {
			direction = 'out';
		}

		const deltaDirection = resolveDirectionFromEffects(record, tokenAddress, canonicalType);
		if (deltaDirection) {
			direction = deltaDirection.direction;
			canonicalType = deltaDirection.canonicalType;
		}

		if ((canonicalType === 'SEND' || canonicalType === 'RECEIVE') && accountAddress) {
			const counterparty = resolveCounterpartyAddress(record, accountAddress, tokenAddress ?? null);
			if (counterparty) {
				if (canonicalType === 'SEND') {
					if (!fromAddress || fromMatchesAccount) {
						fromAddress = accountAddress;
					}
					if (!toAddress) {
						toAddress = counterparty;
					}
					if (direction === 'neutral') {
						direction = 'out';
					}
				} else if (canonicalType === 'RECEIVE') {
					if (!fromAddress) {
						fromAddress = counterparty;
					}
					if (!toAddress || toMatchesAccount) {
						toAddress = accountAddress;
					}
					if (direction === 'neutral') {
						direction = 'in';
					}
				}
			}
		}

		if (direction === 'neutral') {
			const canonicalDirection: Direction =
				canonicalType === 'SEND' ? 'out' : canonicalType === 'RECEIVE' ? 'in' : 'neutral';
			direction = canonicalDirection;
		}

		if (canonicalType === 'SEND' || canonicalType === 'RECEIVE') {
			const finalFromMatches = Boolean(
				accountLower && fromAddress?.toLowerCase() === accountLower
			);
			const finalToMatches = Boolean(
				accountLower && toAddress?.toLowerCase() === accountLower
			);

			if (finalFromMatches && finalToMatches) {
				isSelfSend = true;
			}
		}

		let tokenInfo = tokenAddress ? tokenInfoMap[tokenAddress] ?? createDefaultTokenInfo(tokenAddress) : createDefaultTokenInfo();

		const isBaseTokenRow = Boolean(baseTokenAddress && tokenAddress && tokenAddress === baseTokenAddress);
		if (isBaseTokenRow && baseTokenInfo) {
			tokenInfo = {
				...tokenInfo,
				decimalPlaces: baseTokenInfo.decimalPlaces,
				fieldType: baseTokenInfo.fieldType,
				ticker: baseTokenInfo.ticker || tokenInfo.ticker || 'KTA'
			};
		}

		let adminDelta: bigint | null = null;
		if ((canonicalType === 'TOKEN_ADMIN_MODIFY_BALANCE' || canonicalType === 'TOKEN_ADMIN_SUPPLY') && tokenAddress && record.effects) {
			adminDelta = deriveTokenAdminDeltaFromEffects(record.effects, tokenAddress);
		}

		const { raw: rawAmount, value: baseAmountValue } = normaliseAmount(record.amount, tokenInfo.decimalPlaces, tokenInfo.fieldType);

		let amountValue = baseAmountValue;
		if (adminDelta !== null && (amountValue === undefined || amountValue === 0n)) {
			amountValue = adminDelta;
		}

		let formattedAmount = '';
		if (amountValue !== undefined && amountValue !== 0n) {
			const unsigned = amountValue < 0n ? -amountValue : amountValue;
			const unsignedFormatted = formatBalance(unsigned, tokenInfo.decimalPlaces, tokenInfo.fieldType, tokenInfo.ticker);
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

		const id = record.id ?? `${entry.fingerprint}:${ts}`;
		const age = timeAgo(ts);
		const label = isSelfSend ? 'Self Transfer' : buildLabel(canonicalType, direction);

		let identifierAddress: string | null = null;
		let identifierLabel: string | null = null;
		let permissionsTarget: string | null = null;
		if (canonicalType === 'MODIFY_PERMISSIONS') {
			permissionsTarget = resolvePermissionsTargetFromRecord(record);
		}

		if (canonicalType === 'CREATE_IDENTIFIER') {
			identifierAddress = resolveIdentifierAddressFromRecord(record, accountAddress, baseTokenAddress ?? null);

			if (identifierAddress) {
				const identifierInfo = tokenInfoMap[identifierAddress] ?? createDefaultTokenInfo(identifierAddress);
				if (identifierInfo.ticker && identifierInfo.ticker !== identifierAddress.slice(0, 10)) {
					identifierLabel = identifierInfo.ticker;
				} else if (identifierInfo.name && identifierInfo.name !== identifierAddress) {
					identifierLabel = identifierInfo.name;
				} else {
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
			amountValue: amountValue?.toString(),
			tokenTicker: tokenInfo.ticker,
			tokenAddress: tokenAddress ?? null,
			block,
			age,
			identifierAddress,
			identifierLabel,
			permissionsTarget,
			isSelfSend
		};

		if (logRow) {
			logRow({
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
				rawFrom: serializeForLog(record.from),
				rawTo: serializeForLog(record.to),
				effects: record.effects,
				voteStaple: record.voteStaple
			});
		}

		rowsAccum.push(rowPayload);
	}

	rowsAccum.sort((a, b) => b.timestamp - a.timestamp);
	return (rowsAccum);
};

/**
 * The messenger publishes each message as a one-atom base token transfer
 * carrying the payload in the memo, so a SEND/RECEIVE of exactly one atom
 * with a memo is messenger traffic rather than activity a user looks for
 * under Transactions.
 */
export const MESSAGE_TRANSFER_ATOMS = 1n;

export const isMessageHistoryRecord = (record: HistoryRecordData): boolean => {
	const external = typeof record.external === 'string' ? record.external.trim() : '';
	const memo = typeof record.memo === 'string' ? record.memo.trim() : '';
	if (!external && !memo) {
		return (false);
	}

	const opType = resolveOperationType(record);
	if (opType !== 'SEND' && opType !== 'RECEIVE') {
		return (false);
	}

	return (toBigIntMaybe(record.amount) === MESSAGE_TRANSFER_ATOMS);
};

/** A stable string for an unknown-typed record field (address-like or plain). */
const stableRecordRef = (value: unknown): string => {
	if (typeof value === 'string') {
		return (value.toLowerCase());
	}
	if (value && typeof value === 'object') {
		const pk: unknown = Reflect.get(value, 'publicKeyString');
		if (typeof pk === 'string') {
			return (pk.toLowerCase());
		}
		if (pk && typeof pk === 'object') {
			const get: unknown = Reflect.get(pk, 'get');
			if (typeof get === 'function') {
				try {
					const got: unknown = get.call(pk);
					return (typeof got === 'string' ? got.toLowerCase() : '');
				} catch {
					return ('');
				}
			}
		}
	}
	return ('');
};

/**
 * Deduplication fingerprint for a synced history record.
 *
 * The record id is authoritative when present. Without one, the fallback
 * used to be timestamp-type-amount alone — several sends in the same block
 * share all three (block timestamps are per block, not per operation), so
 * distinct transactions collided and the dedup pass silently dropped all
 * but one. The block hash plus counterparty and token now separate them;
 * records identical in every one of those fields are genuine duplicates.
 */
export const historyRecordFingerprint = (record: HistoryRecordData, timestamp: number): string => {
	const recordId = typeof record.id === 'string' ? record.id.trim() : '';
	if (recordId) {
		return (recordId.toLowerCase());
	}

	return ([
		String(timestamp),
		String(record.type ?? record.operationType ?? ''),
		String(record.amount ?? ''),
		stableRecordRef(record.block),
		stableRecordRef(record.to),
		stableRecordRef(record.token ?? record.tokenAddress)
	].join('-'));
};
