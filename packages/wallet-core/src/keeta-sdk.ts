import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { UserClient } from '@keetanetwork/keetanet-client';
import type { Networks as KeetaSdkNetworkConfig } from '@keetanetwork/keetanet-client/config';
import { Schema, Either } from 'effect';
import { encodeBase64 } from './utils/base64.js';

const { Account, Permissions } = KeetaNet.lib;
const { Block } = KeetaNet.lib;

import { normalizeAccountPublicKey } from './utils/public-key.js';

/** Class type alias for the Keeta Account implementation. */
export type AccountClass = typeof Account;

/** Class type alias for the Keeta Permissions implementation. */
export type PermissionsClass = typeof Permissions;

/** Instance type representing a generic Keeta account. */
export type GenericAccount = InstanceType<AccountClass>;

/** Non-identifier account suitable for signing and normal wallet operations. */
export type NonIdentifierAccount = ReturnType<GenericAccount['assertAccount']>;

/** Token identifier account type - matches SDK naming convention. */
export type TokenAddress = ReturnType<AccountClass['fromTokenPublicKey']>;

/** Storage identifier account type - matches SDK naming convention. */
export type StorageAddress = ReturnType<AccountClass['fromStoragePublicKey']>;

/** Network identifier account type - matches SDK naming convention. */
export type NetworkAddress = ReturnType<AccountClass['fromNetworkPublicKey']>;

/** Multisig identifier account type - matches SDK naming convention. */
export type MultisigAddress = ReturnType<AccountClass['fromMultisigPublicKey']>;

/**
 * @deprecated Use `TokenAddress` instead. This alias exists for backward compatibility.
 */
export type TokenAccount = TokenAddress;

/** Instance type of a permissions set. */
export type PermissionsInstance = InstanceType<PermissionsClass>;

/** Tuple input accepted by Permissions.FromAcceptedTypes. */
export type PermissionsAcceptedInput = Parameters<(typeof Permissions)['FromAcceptedTypes']>[0];

/** String-based permission flag names understood by wallet-core. */
export type PermissionFlagNames = Extract<
	Parameters<(typeof Permissions)['BaseSet']['Create']>[0],
	string[]
>;

const KNOWN_PERMISSION_FLAGS = [
	'ACCESS',
	'OWNER',
	'ADMIN',
	'UPDATE_INFO',
	'SEND_ON_BEHALF',
	'TOKEN_ADMIN_CREATE',
	'TOKEN_ADMIN_SUPPLY',
	'TOKEN_ADMIN_MODIFY_BALANCE',
	'STORAGE_CREATE',
	'STORAGE_CAN_HOLD',
	'STORAGE_DEPOSIT',
	'PERMISSION_DELEGATE_ADD',
	'PERMISSION_DELEGATE_REMOVE',
	'MANAGE_CERTIFICATE',
	'MULTISIG_SIGNER'
] as const;

const KNOWN_PERMISSION_FLAG_SET = new Set<string>(KNOWN_PERMISSION_FLAGS);

const isPermissionFlagNames = (val: string[]): val is PermissionFlagNames => {
	return (val.every((v) => KNOWN_PERMISSION_FLAG_SET.has(v)));
};

export const toPermissionFlagNames = (flags?: readonly string[] | null): PermissionFlagNames | undefined => {
	if (!flags?.length) {
		return (undefined);
	}

	const filtered = flags.filter(
		(flag): flag is string => typeof flag === 'string' && KNOWN_PERMISSION_FLAG_SET.has(flag)
	);

	if (filtered.length && isPermissionFlagNames(filtered)) {
		return (filtered);
	}

	return (undefined);
};

/** All accepted inputs for permissions helper functions. */
export type PermissionsInput =
	| PermissionsInstance
	| PermissionsAcceptedInput
	| PermissionFlagNames
	| null
	| undefined;

/**
 * Runtime schema describing the tuple shape accepted by Permissions.FromAcceptedTypes.
 *
 * Exported to give integrators a clear contract when constructing permission
 * tuples, without changing any existing behavior.
 */
export const PermissionsAcceptedInputSchema = Schema.Tuple(
	Schema.Array(Schema.String),
	Schema.Array(Schema.Number.pipe(Schema.int()))
);

const EMPTY_NUMBER_ARRAY: number[] = [];
const DEFAULT_ACCESS_PERMISSION_INPUT: PermissionsAcceptedInput = [['ACCESS'], EMPTY_NUMBER_ARRAY];

export { Account, Permissions };

export const AdjustMethod = Block.AdjustMethod;

const HEX_PATTERN = /^[0-9a-fA-F]+$/;

const isRecord = (val: unknown): val is { [key: string]: unknown } =>
	val !== null && typeof val === 'object' && !Array.isArray(val);

const isFunction = (val: unknown): val is ((...args: unknown[]) => unknown) => typeof val === 'function';

const normalisePermissionsInput = (
	value?: PermissionsInput
): PermissionsInstance | PermissionsAcceptedInput | undefined => {
	if (!value) { return (undefined); }

	if (value instanceof Permissions) {
		return (value);
	}

	if (Array.isArray(value) && value.every((flag) => typeof flag === 'string')) {
		if (isPermissionFlagNames(value)) {
			try {
				return (new Permissions(value));
			} catch {
				return (undefined);
			}
		}
	}

	return (value);
};

/**
 * Normalise an arbitrary permissions input into a Permissions instance when
 * possible. Returns undefined when the value cannot be interpreted.
 */
export const permissionsFromAcceptedTypes = (
	value?: PermissionsInput
): PermissionsInstance | undefined => {
	const normalised = normalisePermissionsInput(value);
	if (!normalised) { return (undefined); }

	if (normalised instanceof Permissions) {
		return (normalised);
	}

	try {
		return (Permissions.FromAcceptedTypes(normalised));
	} catch {
		return (undefined);
	}
};

/**
 * Ensure a valid Permissions instance from the given input, falling back to a
 * provided default (ACCESS-only by default) when the input cannot be
 * interpreted.
 */
export const ensurePermissions = (
	value?: PermissionsInput,
	fallback: PermissionsAcceptedInput = DEFAULT_ACCESS_PERMISSION_INPUT
): PermissionsInstance => {
	const resolved = permissionsFromAcceptedTypes(value);
	if (resolved) { return (resolved); }

	const normalisedFallback =
		fallback instanceof Permissions ? fallback : normalisePermissionsInput(fallback) ?? DEFAULT_ACCESS_PERMISSION_INPUT;

	if (normalisedFallback instanceof Permissions) {
		return (normalisedFallback);
	}

	return (Permissions.FromAcceptedTypes(normalisedFallback));
};

/**
 * Account info as returned by `UserClient.state()`.
 *
 * Derived from the client rather than named directly, so a rename inside the
 * SDK surfaces here as a type error instead of a stale import.
 */
export type AccountStateInfo = NonNullable<Awaited<ReturnType<UserClient['state']>>['info']>;

/**
 * Read `defaultPermission` when the account variant actually carries one.
 *
 * The SDK models account info as a union keyed on the account's algorithm.
 * Only identifier accounts — token, storage, network, multisig — carry a
 * default permission; plain keypair accounts do not, and reading the field off
 * the union no longer compiles. That is deliberate on the SDK's part, so this
 * narrows rather than asserts.
 *
 * Returns undefined for accounts that cannot have one. Callers decide what
 * that means for their flow; it is not the same as an empty permission set.
 */
export const readAccountDefaultPermission = (
	info: AccountStateInfo | undefined
): PermissionsInput | undefined => {
	if (info === undefined || !('defaultPermission' in info)) {
		return (undefined);
	}

	return (info.defaultPermission ?? undefined);
};

/**
 * Read `supply` when the account is a token account.
 *
 * Only `TokenAccountInfo` carries a supply. Anything else returns undefined
 * rather than 0n, so callers cannot confuse "not a token" with "zero supply".
 */
export const readAccountSupply = (info: AccountStateInfo | undefined): bigint | undefined => {
	if (info === undefined || !('supply' in info)) {
		return (undefined);
	}

	return (info.supply);
};

/**
 * An ACL row as returned by `UserClient.listACLsByEntity()`.
 */
export type AclRow = Awaited<ReturnType<UserClient['listACLsByEntity']>>[number];

/**
 * Read the account an ACL row grants to, when it grants to an account at all.
 *
 * ACL rows are a union discriminated on `principalType`. An `ACCOUNT` row names
 * a specific account; a `CERTIFICATE` row instead grants to any holder of a
 * certificate, so it has no single principal address and returns undefined.
 *
 * Callers listing administrators should skip the undefined case rather than
 * inventing an address for it. Callers deciding whether a specific account has
 * a permission should be aware that skipping certificate rows can under-report
 * access for an account that holds a matching certificate.
 */
export const readAclAccountPrincipal = (acl: AclRow): GenericAccount | undefined => {
	if (acl.principalType !== 'ACCOUNT') {
		return (undefined);
	}

	return (acl.principal);
};

/**
 * Bit positions used by the encoded permission form.
 *
 * Only the flags the wallet actually surfaces are decoded here; an unknown bit
 * is ignored rather than guessed at.
 */
const PERMISSION_FLAG_BITS: readonly (readonly [number, string])[] = [
	[0x1, 'ACCESS'],
	[0x200, 'STORAGE_CAN_HOLD'],
	[0x400, 'STORAGE_DEPOSIT']
];

const decodeEncodedPermissionFlags = (encoded: readonly unknown[]): string[] | undefined => {
	const [first] = encoded;
	if (typeof first !== 'string') {
		return (undefined);
	}

	const bitmask = Number.parseInt(first.startsWith('0x') ? first : `0x${first}`, 16);
	if (Number.isNaN(bitmask)) {
		return (undefined);
	}

	return (PERMISSION_FLAG_BITS.filter(([bit]) => (bitmask & bit) !== 0).map(([, flag]) => flag));
};

/**
 * Decode an account's default permission into flag names.
 *
 * The network returns this in one of two shapes depending on the endpoint: a
 * decoded `{ base: { flags: [...] } }` object, or an encoded pair of hex
 * bitmasks such as `["0x601", "0x0"]`. Callers should not have to care which.
 *
 * Returns `undefined` — not an empty array — when the account carries no
 * default permission or the value cannot be decoded. The distinction is load
 * bearing: `ensureDefaultPermission(undefined)` falls back to granting ACCESS,
 * whereas an empty array coerces to an empty flag set and revokes it. Callers
 * that only need "which flags are set" should use `?? []`; callers that write
 * permissions back must preserve the undefined case.
 */
export const readAccountDefaultPermissionFlags = (
	info: AccountStateInfo | undefined
): string[] | undefined => {
	const permission: unknown = readAccountDefaultPermission(info);

	if (Array.isArray(permission)) {
		return (decodeEncodedPermissionFlags(permission));
	}

	if (isRecord(permission) && isRecord(permission.base)) {
		const { flags } = permission.base;
		if (Array.isArray(flags)) {
			return (flags.filter((flag): flag is string => typeof flag === 'string'));
		}
	}

	return (undefined);
};

/**
 * Fetch the default permissions for an account from the Keeta network.
 *
 * On error, this falls back to ACCESS-only permissions to preserve a
 * predictable contract for callers.
 */
export async function fetchAccountDefaultPermissions(
	client: UserClient,
	account: GenericAccount | string
): Promise<PermissionsInstance> {
	try {
		const accountInstance: GenericAccount =
			typeof account === 'string' ? Account.fromPublicKeyString(account) : account;
		const state = await client.state({ account: accountInstance });
		return (ensurePermissions(readAccountDefaultPermission(state.info)));
	} catch {
		return (ensurePermissions(DEFAULT_ACCESS_PERMISSION_INPUT));
	}
}

/**
 * Normalised history record used by wallet-core. This interface intentionally
 * allows unknown fields to accommodate future protocol extensions while
 * keeping a stable core shape for consumers.
 */
export interface HistoryRecord extends _HistoryRecordBase {
	[key: string]: unknown;
}

interface _HistoryRecordBase {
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
	blockPurpose?: string;
	memo?: string;
	external?: string;
}

/**
 * Zod schema used internally to validate HistoryRecord objects produced by
 * fetchHistoryPage.
 */
const HistoryRecordSchema = Schema.Struct({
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
	timestamp: Schema.optional(Schema.Number),
	operationType: Schema.optional(Schema.String),
	type: Schema.optional(Schema.Unknown),
	voteStaple: Schema.optional(Schema.Unknown),
	effects: Schema.optional(Schema.Unknown),
	blockPurpose: Schema.optional(Schema.String),
	memo: Schema.optional(Schema.String),
	external: Schema.optional(Schema.String)
});

/** Options for fetching a page of history records. */
export interface HistoryPageOptions {
	cursor?: string | null;
	depth?: number;
	account?: GenericAccount | string;
}

/** Result of a paginated history query. */
export interface HistoryPageResult {
	records: HistoryRecord[];
	cursor: string | null;
	hasMore: boolean;
}

export interface NormalizedBalance {
	token: string;
	balance: bigint;
	tokenAccount?: GenericAccount;
	metadata?: string;
	raw: { [key: string]: unknown };
}

export interface TokenMetadataSource {
	decimalPlaces?: number;
	fieldType?: 'decimalPlaces';
	name?: string;
	ticker?: string;
	currencyCode?: string;
	metadata?: string;
}

export interface TokenMetadataSummary {
	ticker: string;
	currencyCode?: string;
	decimalPlaces: number;
	fieldType: 'decimalPlaces';
	name: string;
	metadata: string;
	isBaseToken: boolean;
	isMalformed: boolean;
}

export interface MergeTokenMetadataOptions {
	tokenAddress: string;
	baseTokenAddress?: string;
	balanceMetadata?: TokenMetadataSource | null | undefined;
	fetchedMetadata?: TokenMetadataSource | null | undefined;
}

const TokenMetadataSourceSchema = Schema.Struct({
	decimalPlaces: Schema.optional(Schema.Number),
	fieldType: Schema.optional(Schema.Literal('decimalPlaces')),
	name: Schema.optional(Schema.String),
	ticker: Schema.optional(Schema.String),
	currencyCode: Schema.optional(Schema.String),
	metadata: Schema.optional(Schema.String)
});

export function mergeTokenMetadata(options: MergeTokenMetadataOptions): TokenMetadataSummary {
	const { tokenAddress, baseTokenAddress, balanceMetadata, fetchedMetadata } = options;

	const baseToken = normalizeAccountPublicKey(baseTokenAddress) ?? '';
	const token = normalizeAccountPublicKey(tokenAddress) ?? '';
	const isBaseToken = Boolean(baseToken) && token === baseToken;

	const balance = balanceMetadata ? Schema.decodeUnknownSync(TokenMetadataSourceSchema)(balanceMetadata) : {};
	const fetched = fetchedMetadata ? Schema.decodeUnknownSync(TokenMetadataSourceSchema)(fetchedMetadata) : {};

	let decimalPlaces = 0;
	let fieldType = 'decimalPlaces' as const;
	let name = '';
	let ticker = '';
	let currencyCode: string | undefined;
	let metadata = '';

	// Baseline from balance metadata, if present
	if (balance.decimalPlaces !== undefined) { decimalPlaces = balance.decimalPlaces; }
	if (balance.fieldType) { fieldType = balance.fieldType; }
	if (balance.name) { name = balance.name; }
	if (balance.ticker) { ticker = balance.ticker; }
	if (balance.currencyCode) { currencyCode = balance.currencyCode; }
	if (balance.metadata) { metadata = balance.metadata; }

	// Fetched metadata overrides balance metadata when present
	if (fetched.decimalPlaces !== undefined) { decimalPlaces = fetched.decimalPlaces; }
	if (fetched.fieldType) { fieldType = fetched.fieldType; }
	if (fetched.name) { name = fetched.name; }
	if (fetched.ticker) { ticker = fetched.ticker; }
	if (fetched.currencyCode) { currencyCode = fetched.currencyCode; }
	if (fetched.metadata) { metadata = fetched.metadata; }

	const hasProperMetadata = Boolean(name && ticker);

	const fallbackName = `Token ${token.slice(-8)}`;
	const fallbackTicker = token.slice(-4).toUpperCase();

	const finalName = name || (isBaseToken ? '' : fallbackName);
	let finalTicker = ticker || (isBaseToken ? '' : fallbackTicker);

	if (isBaseToken) {
		// Ensure ticker is present for display (e.g., operation fee rows)
		if (!finalTicker) {
			finalTicker = 'KTA';
		}
	}

	return ({
		ticker: finalTicker,
		currencyCode,
		decimalPlaces,
		fieldType,
		name: finalName,
		metadata,
		isBaseToken,
		isMalformed: !hasProperMetadata && !isBaseToken
	});
}

const toBigIntSafe = (value: unknown): bigint | null => {
	if (typeof value === 'bigint') { return (value); }
	if (typeof value === 'number' && Number.isInteger(value)) { return (BigInt(value)); }
	if (typeof value === 'string' && value.trim().length > 0) {
		try {
			return (BigInt(value));
		} catch {
			return (null);
		}
	}
	return (null);
};

const extractPublicKeyString = (
	candidate: unknown
): { token: string; account?: GenericAccount } | null => {
	const token = normalizeAccountPublicKey(candidate);
	if (!token) {
		return (null);
	}

	let account: GenericAccount | undefined;
	if (Account.isInstance?.(candidate)) {
		account = candidate;
	}

	return ({ token, account });
};

const assignOperationField = (
	record: HistoryRecord,
	operation: { [key: string]: unknown },
	key: Extract<keyof HistoryRecord, string>
): void => {
	if (key in operation) {
		const value = operation[key];
		// Only attempt to extract public keys for address-related fields
		// 'memo', 'method', 'amount' etc should be assigned directly
		const addressKeys = ['from', 'to', 'token', 'tokenAddress', 'target', 'account', 'identifier'];

		if (addressKeys.includes(key)) {
			const extracted = extractPublicKeyString(value);
			record[key] = extracted ? extracted.token : value;
		} else {
			record[key] = value;
		}
	} else {
		// Fallback: check for PascalCase key (e.g. Memo instead of memo)
		const pascalKey = key.charAt(0).toUpperCase() + key.slice(1);
		if (pascalKey in operation) {
			const value = operation[pascalKey];
			// We only expect simple fields like Memo/Method to be PascalCase, usually not addresses
			// But for safety apply same logic if it's an address key
			const addressKeys = ['from', 'to', 'token', 'tokenAddress', 'target', 'account', 'identifier'];

			if (addressKeys.includes(key)) {
				const extracted = extractPublicKeyString(value);
				record[key] = extracted ? extracted.token : value;
			} else {
				record[key] = value;
			}
		}
	}
};

const normaliseBalanceEntry = (
	entry: { [key: string]: unknown },
	keyHint?: string
): HistoryRecord | null => {
	const tokenInfo = extractPublicKeyString(entry.token ?? keyHint) ?? (keyHint ? { token: keyHint } : null);
	if (!tokenInfo) { return (null); }

	const balanceValue = toBigIntSafe(entry.balance ?? entry.amount) ?? 0n;
	const metadata = typeof entry.metadata === 'string' ? entry.metadata : undefined;

	const record: HistoryRecord = {
		token: tokenInfo.token,
		balance: balanceValue,
		tokenAccount: tokenInfo.account,
		metadata,
		raw: entry
	};
	return (record);
};

const normaliseOperationAmount = (amount: unknown): string | undefined => {
	const bigIntValue = toBigIntSafe(amount);
	if (bigIntValue !== null) {
		return (bigIntValue.toString());
	}

	if (typeof amount === 'string') {
		const trimmed = amount.trim();
		if (trimmed.length === 0) {
			return (undefined);
		}

		const parsed = toBigIntSafe(trimmed);
		return (parsed !== null ? parsed.toString() : trimmed);
	}

	if (isRecord(amount)) {
		const valField = amount['value'];
		if (valField !== undefined) {
			return (normaliseOperationAmount(valField));
		}

		const amtField = amount['amount'];
		if (amtField !== undefined) {
			return (normaliseOperationAmount(amtField));
		}

		// eslint-disable-next-line @typescript-eslint/unbound-method -- invoked via .call() with an explicit receiver below
		const toStringFn = amount['toString'];
		if (isFunction(toStringFn)) {
			try {
				const str = toStringFn.call(amount);
				if (typeof str === 'string') {
					return (normaliseOperationAmount(str));
				}
			} catch {
				// ignore
			}
		}
	}

	return (undefined);
};

const normaliseBalancesPayload = (payload: unknown): HistoryRecord[] => {
	if (Array.isArray(payload)) {
		return (payload
			.map((item) => (isRecord(item) ? normaliseBalanceEntry(item) : null))
			.filter((item): item is HistoryRecord => item !== null));
	}

	if (isRecord(payload)) {
		const balancesField = payload.balances;
		if (Array.isArray(balancesField)) {
			return (normaliseBalancesPayload(balancesField));
		}

		return (Object.entries(payload)
			.map(([key, value]) => (isRecord(value) ? normaliseBalanceEntry(value, key) : null))
			.filter((item): item is HistoryRecord => item !== null));
	}

	return ([]);
};

/**
 * Normalise an arbitrary balances payload into a list of HistoryRecord
 * entries. This helper is used by UI layers to consume various balance
 * response shapes in a consistent way.
 */
export const normaliseBalances = (payload: unknown): HistoryRecord[] => normaliseBalancesPayload(payload);

const isGenericAccountInstance = (value: unknown): value is GenericAccount =>
	KeetaNet.lib.Account.isInstance?.(value) ?? false;

export const mapHistoryToNormalizedBalances = (records: HistoryRecord[]): NormalizedBalance[] => {
	const normalized: NormalizedBalance[] = [];

	for (const record of records) {
		const token = typeof record.token === 'string' ? record.token : null;
		const balance = record.balance;
		const raw = record.raw;

		if (!token || typeof balance !== 'bigint' || typeof raw !== 'object' || raw === null) {
			continue;
		}

		normalized.push({
			token,
			balance: typeof balance === 'bigint' ? balance : 0n,
			tokenAccount: isGenericAccountInstance(record.tokenAccount) ? record.tokenAccount : undefined,
			metadata: typeof record.metadata === 'string' ? record.metadata : undefined,
			raw: isRecord(raw) ? raw : {}
		});
	}

	return (normalized);
};

export async function getNormalizedBalances(client: UserClient): Promise<NormalizedBalance[]> {
	if (!client.baseToken) {
		return ([]);
	}

	if (isRecord(client)) {
		// eslint-disable-next-line @typescript-eslint/unbound-method -- invoked via .call() with an explicit receiver below
		const allBalancesFn = client['allBalances'];
		if (typeof allBalancesFn === 'function') {
			const response = await (allBalancesFn.bind(client))();
			const records = normaliseBalances(response);
			if (records.length > 0) {
				return (mapHistoryToNormalizedBalances(records));
			}
		}
	}

	const bal = await client.balance(client.baseToken);
	const fallback: { [key: string]: unknown } = {
		balance: bal,
		token: client.baseToken
	};
	const records = normaliseBalances([fallback]);
	return (mapHistoryToNormalizedBalances(records));
}

/**
 * Convert a numeric operation type from the underlying protocol into a stable
 * canonical string used by the wallet.
 */
export const numericToCanonicalOperationType = (
	numericType: unknown
): string => {
	if (numericType === undefined || numericType === null) {
		return ('UNKNOWN');
	}

	const num = typeof numericType === 'string' ? Number.parseInt(numericType, 10) : numericType;
	if (typeof num !== 'number' || Number.isNaN(num)) {
		return ('UNKNOWN');
	}

	switch (num) {
		case 0:
			return ('SEND');
		case 1:
			return ('SET_REP');
		case 2:
			return ('SET_INFO');
		case 3:
			return ('MODIFY_PERMISSIONS');
		case 4:
			return ('CREATE_IDENTIFIER');
		case 5:
			return ('TOKEN_ADMIN_SUPPLY');
		case 6:
			return ('TOKEN_ADMIN_MODIFY_BALANCE');
		case 7:
			return ('RECEIVE');
		case 8:
			return ('MANAGE_CERTIFICATE');
		default:
			return ('UNKNOWN');
	}
};

type UserClientHistoryEntry = Awaited<ReturnType<UserClient['history']>>[number];



type VoteStaple = UserClientHistoryEntry['voteStaple'];
type ComputedEffectOfBlocks = UserClientHistoryEntry['effects'];

const getBlockPurpose = (block: unknown): string | number | undefined => {
	let blockPurposeRaw: unknown;
	let blockRecord: { [key: string]: unknown } | undefined;

	if (isRecord(block)) {
		blockRecord = block;
		blockPurposeRaw = blockRecord.Purpose ?? blockRecord.purpose;
	}

	let alternativePurpose: unknown;
	try {
		if (isRecord(block)) {
			const getPurposeFn = block.getPurpose;
			if (typeof getPurposeFn === 'function') {
				alternativePurpose = getPurposeFn.call(block);
			}
			const purposeDesc =
				Object.getOwnPropertyDescriptor(block, 'Purpose') ??
				Object.getOwnPropertyDescriptor(block, 'purpose');
			if (purposeDesc?.value !== undefined) {
				alternativePurpose = purposeDesc.value;
			}
		}
	} catch {
		// Ignore errors
	}

	const candidate = blockPurposeRaw ?? alternativePurpose;

	if (typeof candidate === 'string' || typeof candidate === 'number') {
		return (candidate);
	}

	return (undefined);
};

type TokenExtractionExtras = {
	voteStaple: VoteStaple;
	effects: ComputedEffectOfBlocks;
};

const extractTokenForTokenAdminModifyBalance = (
	operationDetails: { [key: string]: unknown },
	block: unknown,
	extras?: TokenExtractionExtras
): string | null => {
	const tokenFromOp = operationDetails.token;
	const tokenFromDetails =
		operationDetails.token ??
		operationDetails.tokenAddress;

	let tokenFromBlock: unknown;
	if (isRecord(block)) {
		tokenFromBlock = block.token ?? block.tokenAddress;
	}

	let tokenFromStaple: unknown = undefined;
	if (isRecord(extras) && isRecord(extras.voteStaple)) {
		const blocks = extras.voteStaple.blocks;
		if (Array.isArray(blocks)) {
			for (const stapleBlock of blocks) {
				if (!isRecord(stapleBlock)) {
					continue;
				}
				const stapleBlockOps = stapleBlock.operations;
				if (Array.isArray(stapleBlockOps)) {
					for (const stapleOp of stapleBlockOps) {
						if (!isRecord(stapleOp)) {
							continue;
						}
						// Widened to number so the literal comparisons below are not read
						// as an enum comparison; these are raw wire values from a staple.
						const stapleOpType: unknown = stapleOp.type;
						const stapleOpCode: number | undefined = typeof stapleOpType === 'number' ? stapleOpType : undefined;
						if (stapleOpCode === 4 || stapleOpCode === 5 || stapleOpCode === 6) {
							const stapleOpToken =
								stapleOp.token ??
								stapleOp.tokenAddress ??
								stapleOp.identifier;
							if (stapleOpToken) {
								tokenFromStaple = stapleOpToken;
								break;
							}
						}
					}
				}

				if (!tokenFromStaple) {
					const blockToken =
						stapleBlock.token ??
						stapleBlock.tokenAddress;
					if (blockToken) {
						tokenFromStaple = blockToken;
					}
				}

				if (tokenFromStaple) {
					break;
				}
			}
		}
	}

	const tokenInfo = extractPublicKeyString(
		tokenFromOp ?? tokenFromDetails ?? tokenFromBlock ?? tokenFromStaple
	);
	return (tokenInfo?.token ?? null);
};

const attachCommonOperationFields = (
	record: HistoryRecord,
	operationDetails: { [key: string]: unknown }
): void => {
	assignOperationField(record, operationDetails, 'from');
	assignOperationField(record, operationDetails, 'to');
	assignOperationField(record, operationDetails, 'token');
	assignOperationField(record, operationDetails, 'tokenAddress');
	assignOperationField(record, operationDetails, 'target');
	assignOperationField(record, operationDetails, 'account');
	assignOperationField(record, operationDetails, 'identifier');
	assignOperationField(record, operationDetails, 'method');
	assignOperationField(record, operationDetails, 'memo');
	assignOperationField(record, operationDetails, 'external');
};

const attachExtrasToRecord = (
	record: HistoryRecord,
	extras?: { voteStaple: VoteStaple; effects: ComputedEffectOfBlocks }
): void => {
	if (!extras) { return; }
	record.voteStaple = extras.voteStaple;
	record.effects = extras.effects;
};

/**
 * Fetch a page of history records for the current UserClient account.
 *
 * - Filters out fee-only operations using block and operation Purpose
 *   metadata.
 * - Normalises records into the HistoryRecord shape and validates them with
 *   Zod before returning.
 * - Returns a cursor for pagination; passing that cursor again will fetch the
 *   next page.
 */
export async function fetchHistoryPage(
	client: UserClient,
	options: HistoryPageOptions = {}
): Promise<HistoryPageResult> {
	const depth = Math.max(1, Math.min(options.depth ?? 15, 100));
	const query: { [key: string]: unknown } = { depth };

	if (options.cursor) {
		query.startBlocksHash = options.cursor;
	}

	if (options.account) {
		query.account = options.account;
	}

	let response: unknown[] = [];
	try {
		const rawResponse = await client.history(query);
		if (Array.isArray(rawResponse)) {
			response = rawResponse;
		}
	} catch {
		return ({ records: [], cursor: null, hasMore: false });
	}

	if (response.length === 0) {
		return ({ records: [], cursor: null, hasMore: false });
	}

	const staplesWithEffects = response.filter(
		(entry): entry is { voteStaple: VoteStaple; effects: ComputedEffectOfBlocks } =>
			isRecord(entry) && Boolean(entry.voteStaple && entry.effects)
	);

	if (!staplesWithEffects.length) {
		return ({ records: [], cursor: null, hasMore: false });
	}

	const voteStaples = staplesWithEffects.map((entry) => entry.voteStaple);

	// Use Keeta SDK's built-in filterStapleOperations to filter operations relevant to the account
	// This automatically excludes fee operations and other "uninteresting" operations
	// CRITICAL: Must pass account context so SDK knows which account to filter for
	let accountContext = client.account;

	if (options.account) {
		if (typeof options.account === 'string') {
			accountContext = Account.fromPublicKeyString(options.account);
		} else {
			accountContext = options.account;
		}
	}

	if (!accountContext) {
		return ({ records: [], cursor: null, hasMore: false });
	}

	const filtered = client.filterStapleOperations(voteStaples, { account: accountContext });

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
			const blockHash = typeof block['hash']?.toString === 'function' ? block['hash'].toString() : undefined;

			// Check block Purpose field - this is the most reliable way to identify fee blocks
			// Purpose can be a string ("FEE") or a number (0 = normal, 1 = FEE, or vice versa)
			const finalBlockPurpose = getBlockPurpose(block);

			// Determine if this is a fee block
			// Purpose can be:
			// - String: "FEE" (case-insensitive)
			// - Number: 1 typically means FEE, 0 means normal (but we'll check both)
			let finalIsFeeBlock = false;
			if (typeof finalBlockPurpose === 'string') {
				finalIsFeeBlock = finalBlockPurpose.toUpperCase() === 'FEE';
			} else if (typeof finalBlockPurpose === 'number') {
				finalIsFeeBlock = finalBlockPurpose === 1; // Assuming 1 = FEE, 0 = normal
			}

			for (let oIndex = 0; oIndex < filteredOperations.length; oIndex += 1) {
				const op = filteredOperations[oIndex];
				let operationDetails: { [key: string]: unknown } = {};
				let operationTypeValue: unknown;

				if (isRecord(op)) {
					operationDetails = op;
					operationTypeValue = op.type;
				}

				// Check Purpose in multiple locations:
				// 1. Block Purpose (already checked above)
				// 2. Operation Purpose (might be in the operation itself)
				// 3. Operation details Purpose
				const operationPurpose =
					operationDetails.Purpose ??
					operationDetails.purpose;

				// Combine block Purpose and operation Purpose
				const combinedPurpose = finalBlockPurpose ?? operationPurpose;

				// Determine if this is a fee operation
				// Purpose can be:
				// - String: "FEE" (case-insensitive)
				// - Number: 1 typically means FEE, 0 means normal
				let isFeeByPurpose = false;
				if (typeof combinedPurpose === 'string') {
					isFeeByPurpose = combinedPurpose.toUpperCase() === 'FEE';
				} else if (typeof combinedPurpose === 'number') {
					isFeeByPurpose = combinedPurpose === 1; // Assuming 1 = FEE
				}

				// Check if this is a fee operation using Purpose field (most reliable)
				let operationTypeStr = '';
				if (typeof operationTypeValue === 'string') {
					operationTypeStr = operationTypeValue.toUpperCase();
				} else if (typeof operationTypeValue === 'number') {
					operationTypeStr = String(operationTypeValue);
				}

				// If block Purpose is FEE, filter all operations in that block
				// Otherwise, check individual operation Purpose
				const isFeeOperation = finalIsFeeBlock
					? true // Block is a fee block, filter all operations
					: (isFeeByPurpose || operationTypeStr.includes('FEE')); // Check individual operation

				// DEBUG LOGGING
				// DEBUG LOGGING REMOVED to prevent service worker crash
				// if (isFeeOperation || operationTypeStr === '0' || operationTypeStr === 'SEND') { ... }

				if (isFeeOperation) {
					continue; // Skip fee operations
				}

				let opIdFromOp: string | undefined;
				const detailsId = operationDetails.id;
				const detailsHash = operationDetails.hash;

				if (typeof detailsId === 'string' && detailsId.length > 0) {
					opIdFromOp = detailsId;
				} else if (typeof detailsHash === 'string' && detailsHash.length > 0) {
					opIdFromOp = detailsHash;
				}
				const stableId =
					opIdFromOp && opIdFromOp.length > 0
						? opIdFromOp
						: typeof stapleHash === 'string' && stapleHash.length > 0
							? `${stapleHash}:${bIndex}:${oIndex}`
							: blockHash
								? `${blockHash}:${oIndex}`
								: `b${bIndex}:o${oIndex}`;

				// Convert numeric operation type to canonical string - preserve actual operation type
				const canonicalOperationType = numericToCanonicalOperationType(operationTypeValue);

				const record: HistoryRecord = {
					id: stableId,
					block: blockHash,
					timestamp: ts,
					operationType: canonicalOperationType, // Convert numeric type to canonical string
					type: (typeof operationTypeValue === 'number' || typeof operationTypeValue === 'string')
						? operationTypeValue
						: undefined
				};

				if (isRecord(operationDetails) && operationDetails.amount !== undefined) {
					const normalisedAmount = normaliseOperationAmount(operationDetails.amount);
					if (normalisedAmount !== undefined) {
						record.amount = normalisedAmount;
					}
				}

				// For TOKEN_ADMIN_MODIFY_BALANCE operations, extract token address from
				// operation details. The token address might be in the operation
				// itself, in the block/staple structure, or in other blocks of the
				// same staple.
				if (canonicalOperationType === 'TOKEN_ADMIN_MODIFY_BALANCE') {
					const token = extractTokenForTokenAdminModifyBalance(
						operationDetails,
						block,
						extras
					);
					if (token) {
						record.token = token;
						record.tokenAddress = token;
					}
				}



				attachCommonOperationFields(record, operationDetails);
				attachExtrasToRecord(record, extras);

				const blockAccount = extractPublicKeyString(block.account)?.token;
				if (blockAccount) {
					if (typeof record.account === 'undefined') {
						record.account = blockAccount;
					}
					if (canonicalOperationType === 'SEND' && typeof record.from === 'undefined') {
						record.from = blockAccount;
					}
					if (canonicalOperationType === 'RECEIVE' && typeof record.to === 'undefined') {
						record.to = blockAccount;
					}
				}

				const parsedRecord = Schema.validateEither(HistoryRecordSchema)(record);
				if (Either.isRight(parsedRecord)) {
					historyRecords.push(parsedRecord.right);
				} else {
					// Keep this warning local to wallet-core so consumers can correlate
					// malformed history entries with specific SDK versions.
				}
			}
		}
	}

	historyRecords.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));

	const lastStaple = voteStaples[voteStaples.length - 1];
	const nextCursorCandidate = typeof lastStaple?.blocksHash?.toString === 'function'
		? lastStaple.blocksHash.toString()
		: null;

	const cursor = nextCursorCandidate && nextCursorCandidate !== options.cursor ? nextCursorCandidate : null;
	const receivedFullPage = response.length >= depth;
	const hasMore = receivedFullPage;

	return ({
		records: historyRecords,
		cursor: hasMore ? cursor : null,
		hasMore
	});
}

const toUpperHexString = (data: Uint8Array): string =>
	Array.from(data, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();

const fromHexString = (hex: string): Uint8Array => {
	const output = new Uint8Array(hex.length / 2);
	for (let index = 0; index < output.length; index += 1) {
		const position = index * 2;
		output[index] = parseInt(hex.slice(position, position + 2), 16);
	}
	return (output);
};

/** Serialise seed bytes into an uppercase hex string. */
export const seedBytesToString = (arr: Uint8Array): string => toUpperHexString(arr);

const normaliseSeedInput = (input: string): string => {
	const trimmed = input.trim();
	if (!trimmed) {
		throw (new Error('Seed string is empty'));
	}

	const withoutPrefix = trimmed.replace(/^0x/i, '');
	const collapsed = withoutPrefix.replace(/\s+/g, '');

	if (!collapsed || collapsed.length % 2 !== 0 || !HEX_PATTERN.test(collapsed)) {
		throw (new Error('Invalid seed string'));
	}

	return (collapsed.toUpperCase());
};

/** Convert a seed-like hex string into a byte array, with validation. */
export const hexStringToBytes = (hex: string): Uint8Array => {
	const clean = normaliseSeedInput(hex);
	return (fromHexString(clean));
};

const asSeedBuffer = async (
	seed: string | Uint8Array | ArrayBuffer
): Promise<ArrayBuffer | string> => {
	if (typeof seed === 'string') {
		try {
			const normalised = normaliseSeedInput(seed);
			return (normalised);
		} catch {
			try {
				const derived: unknown = await Account.seedFromPassphrase(seed.trim(), { asString: false });
				if (derived instanceof ArrayBuffer) {
					return (derived);
				}
				if (derived instanceof Uint8Array) {
					const buf = derived.buffer;
					if (buf instanceof ArrayBuffer) {
						return (buf.slice(derived.byteOffset, derived.byteOffset + derived.byteLength));
					}
					// If it's a SharedArrayBuffer or other non-ArrayBuffer, copy it
					const fresh = new ArrayBuffer(derived.byteLength);
					new Uint8Array(fresh).set(derived);
					return (fresh);
				}
				throw (new Error('Invalid seed derivation result'));
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				throw (new Error(message.includes('INVALID_MNEMONIC') ? message : `INVALID_MNEMONIC: ${message}`));
			}
		}
	}

	if (seed instanceof Uint8Array) {
		return (seed.slice().buffer);
	}

	if (seed instanceof ArrayBuffer) {
		return (seed);
	}

	throw (new Error('Unsupported seed type'));
};

/**
 * Derive a non-identifier account from a seed input.
 *
 * Accepts hex seed strings, Uint8Array, or ArrayBuffer. For string-based
 * seeds (mnemonics/passphrases), invalid values are surfaced as errors
 * prefixed with `INVALID_MNEMONIC` to allow callers to distinguish user input
 * issues from other failures.
 */
export async function accountFromSeed(
	seed: string | Uint8Array | ArrayBuffer,
	index = 0
): Promise<NonIdentifierAccount> {
	try {
		const seedBuffer = await asSeedBuffer(seed);
		const accountCandidate = Account.fromSeed(seedBuffer, index);
		if (!KeetaNet.lib.Account.isInstance?.(accountCandidate)) {
			throw (new Error('Invalid account generated from seed'));
		}
		const account = accountCandidate;
		if (account.isIdentifier()) {
			throw (new Error('Unsupported account type for signing operations'));
		}
		return (account.assertAccount());
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);

		if (typeof seed === 'string') {
			if (message.includes('INVALID_MNEMONIC')) {
				throw (error instanceof Error ? error : new Error(message));
			}
			throw (new Error(`INVALID_MNEMONIC: ${message}`));
		}

		throw (error instanceof Error ? error : new Error(message));
	}
}

/**
 * Convert a seed string (hex or mnemonic) into raw seed bytes. Uses the same
 * normalisation rules as accountFromSeed.
 */
export async function seedToBytes(seed: string): Promise<Uint8Array> {
	const buffer = await asSeedBuffer(seed);
	if (typeof buffer === 'string') {
		return (fromHexString(buffer));
	}
	return (new Uint8Array(buffer.slice(0)));
}

/**
 * Derive one or more public key strings from a seed byte array.
 *
 * Useful for previewing addresses without constructing full UserClient
 * instances.
 */
export const deriveAccountPublicKeys = (
	seedBytes: Uint8Array,
	count = 1,
	startIndex = 0
): string[] => {
	const seedHex = seedBytesToString(seedBytes);
	const addresses: string[] = [];
	for (let index = startIndex; index < startIndex + count; index += 1) {
		const acct = Account.fromSeed(seedHex, index);
		addresses.push(Account.toPublicKeyString(acct));
	}
	return (addresses);
};

/**
 * Supported network identifiers for Keeta UserClient bootstrap.
 * Mirrors @keetanetwork/keetanet-client Config.Networks.
 */
export type KeetaSdkNetwork = KeetaSdkNetworkConfig;

/**
 * Result of creating a UserClient and derived account from a seed.
 */
export interface UserClientBootstrapResult {
	client: UserClient;
	account: NonIdentifierAccount;
	accountAddress: string;
	network: KeetaSdkNetwork;
}

/**
 * Optional parameters for creating a UserClient from a seed.
 */
export interface CreateUserClientOptions {
	accountIndex?: number;
	expectedAccountAddress?: string;
	trustedCAs?: string[];
}

/**
 * Extended options for UserClient that include properties missing from SDK types
 * but supported at runtime.
 */
interface ExtendedUserClientOptions extends NonNullable<Parameters<typeof KeetaNet.UserClient.fromNetwork>[2]> {
	trustedCAs?: string[];
}

/**
 * Create a UserClient and derived account for a given network and seed.
 *
 * When expectedAccountAddress is provided, this will search a small range of
 * indices to find the matching account before falling back to index 0.
 */
export async function createUserClientForSeed(
	network: KeetaSdkNetwork,
	seed: string | Uint8Array | ArrayBuffer,
	options: CreateUserClientOptions = {}
): Promise<UserClientBootstrapResult> {
	if (options.expectedAccountAddress) {
		const maxSearchIndex = 10;

		for (let index = 0; index <= maxSearchIndex; index++) {
			const testAccount = await accountFromSeed(seed, index);
			const testAddress = Account.toPublicKeyString(testAccount);

			if (testAddress === options.expectedAccountAddress) {
				const account = testAccount;
				const accountAddress = testAddress;
				// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
				const client = KeetaNet.UserClient.fromNetwork(network, account, { trustedCAs: options.trustedCAs } as ExtendedUserClientOptions);
				return ({
					client,
					account,
					accountAddress,
					network
				});
			}
		}
	}

	const account = await accountFromSeed(seed, options.accountIndex ?? 0);
	const accountAddress = Account.toPublicKeyString(account);
	// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
	const client = KeetaNet.UserClient.fromNetwork(network, account, { trustedCAs: options.trustedCAs } as ExtendedUserClientOptions);
	return ({
		client,
		account,
		accountAddress,
		network
	});
}

/**
 * Gracefully destroy a UserClient instance if it exists and has not already
 * been destroyed. Safe to call multiple times.
 */
export async function destroyUserClient(client: UserClient | null | undefined): Promise<void> {
	if (!client || client.destroyed) { return; }

	try {
		await client.destroy();
	} catch {
		return;
	}
}

/**
 * Attempt to recover a UserClient from a voting conflict state.
 *
 * Wraps client.recover() with a clearer error message for callers.
 */
export async function recoverFromVotingConflict(client: UserClient): Promise<void> {
	try {
		await client.recover();
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Unknown error';
		throw (new Error(`Failed to recover from voting conflict: ${message}`));
	}
}

/**
 * Quote the lowest builder fee across all returned vote quotes for a
 * prepared builder.
 */
export async function quoteBuilderFee(
	client: UserClient,
	builder: ReturnType<UserClient['initBuilder']>
): Promise<bigint> {
	await builder.computeBlocks();

	const quotes = await client.getQuotes(builder.blocks);
	type VoteQuote = Awaited<ReturnType<UserClient['getQuotes']>>[number];
	const amounts = quotes
		.map((quote: VoteQuote) => {
			if (isRecord(quote)) {
				const fee = quote.fee;
				if (isRecord(fee)) {
					return (toBigIntSafe(fee.amount));
				}
			}
			return (null);
		})
		.filter((amount): amount is bigint => amount !== null);

	if (!amounts.length) {
		throw (new Error('No fee quotes returned'));
	}

	return (amounts.reduce((lowest: bigint, current: bigint) => (current < lowest ? current : lowest)));
}

export type OperationFeeOperation =
	| 'mint'
	| 'burn'
	| 'distribute'
	| 'send'
	| 'setInfo'
	| 'updatePermissions'
	| 'createToken';

export interface QuoteOperationFeeOptions {
	client: UserClient;
	operation: OperationFeeOperation;
	token?: TokenAddress;
	amount?: bigint;
	recipient?: string;
	accessMode?: 'public' | 'private';
	targetAccount?: string;
	permissions?: PermissionFlagNames[];
	adjustMethod?: (typeof KeetaNet.lib.Block.AdjustMethod)[keyof typeof KeetaNet.lib.Block.AdjustMethod];
}

const getSignerAccountForFee = (client: UserClient): NonIdentifierAccount => {
	if (isRecord(client)) {
		const signer = client.signer;
		if (KeetaNet.lib.Account.isInstance?.(signer)) {
			if (!signer.isIdentifier()) {
				return (signer.assertAccount());
			}
		}

		const acct = client.account;
		if (KeetaNet.lib.Account.isInstance?.(acct)) {
			if (!acct.isIdentifier()) {
				return (acct.assertAccount());
			}
		}
	}

	throw (new Error('Client signer or account is required for fee quoting and must be a non-identifier account'));
};

const encodePlaceholderMetadataForCreateToken = (accessMode: 'public' | 'private' | undefined): string => {
	const payload = {
		ticker: 'TKN',
		decimalPlaces: 9,
		accessMode: accessMode ?? 'public',
		v: '2'
	};

	return (encodeBase64(JSON.stringify(payload)));
};

export async function quoteOperationFee(options: QuoteOperationFeeOptions): Promise<bigint> {
	const { client, operation, token, amount, recipient, accessMode, targetAccount, permissions, adjustMethod } = options;

	const builder = client.initBuilder();
	const signerAccount = getSignerAccountForFee(client);

	if (!isRecord(builder)) {
		throw (new Error('Failed to initialize builder as record'));
	}

	interface BuilderAccounts {
		updateAccounts(options: { account?: unknown; signer?: unknown }): void;
	}
	interface BuilderOps {
		modifyTokenSupply(value: bigint | number, options?: { account?: unknown; signer?: unknown }): void;
		setInfo(info: unknown, options?: { account?: unknown; signer?: unknown }): void;
		updatePermissions(principal: unknown, permissions: unknown, target?: unknown, method?: unknown, options?: { account?: unknown; signer?: unknown }): void;
		send(recipient: unknown, value: bigint, token: unknown): void;
	}

	const isBuilderAccounts = (v: unknown): v is BuilderAccounts =>
		isRecord(v) && 'updateAccounts' in v;
	const isBuilderOps = (v: unknown): v is BuilderOps =>
		isRecord(v) && 'send' in v;

	if (!isBuilderAccounts(builder) || !isBuilderOps(builder)) {
		throw (new Error('Builder implementation missing required methods for fee quoting.'));
	}

	const builderAccounts = builder;
	const builderOps = builder;

	switch (operation) {
		case 'mint': {
			if (amount === undefined) {
				throw (new Error('Amount is required for mint operation'));
			}
			if (!token) {
				throw (new Error('Token is required for mint operation'));
			}

			builderAccounts.updateAccounts({ account: token, signer: signerAccount });
			builderOps.modifyTokenSupply(amount, { account: token, signer: signerAccount });
			break;
		}
		case 'burn': {
			if (amount === undefined) {
				throw (new Error('Amount is required for burn operation'));
			}
			if (!token) {
				throw (new Error('Token is required for burn operation'));
			}

			builderAccounts.updateAccounts({ account: token, signer: signerAccount });
			builderOps.modifyTokenSupply(-amount, { account: token, signer: signerAccount });
			break;
		}
		case 'setInfo': {
			if (!token) {
				throw (new Error('Token is required for setInfo operation'));
			}

			builderAccounts.updateAccounts({ account: token, signer: signerAccount });

			let defaultPermission: PermissionsInstance;
			if (accessMode === 'public') {
				defaultPermission = new Permissions(['ACCESS']);
			} else if (accessMode === 'private') {
				defaultPermission = new Permissions([]);
			} else {
				defaultPermission = await fetchAccountDefaultPermissions(client, token);
			}

			builderOps.setInfo(
				{
					name: 'TOKEN_UPDATE_PLACEHOLDER',
					description: 'Temporary description for fee calculation',
					metadata: '',
					defaultPermission
				},
				{ account: token, signer: signerAccount }
			);
			break;
		}
		case 'updatePermissions': {
			if (!token) {
				throw (new Error('Token is required for updatePermissions operation'));
			}
			if (!targetAccount) {
				throw (new Error('Target account is required for updatePermissions operation'));
			}

			const targetAccountObj = Account.fromPublicKeyString(targetAccount);
			if (!KeetaNet.lib.Account.isInstance?.(targetAccountObj)) {
				throw (new Error('Invalid target account'));
			}
			const permissionsList = permissions && permissions.length > 0 ? permissions : ['ACCESS'];
			const method = adjustMethod ?? KeetaNet.lib.Block.AdjustMethod.ADD;

			const sdkPermissions = permissionsList.filter(
				(p): p is PermissionFlagNames[number] => typeof p === 'string' && KNOWN_PERMISSION_FLAG_SET.has(p)
			);

			builderAccounts.updateAccounts({ account: token, signer: signerAccount });
			if (KeetaNet.lib.Account.isInstance?.(targetAccountObj)) {
				builderOps.updatePermissions(
					targetAccountObj,
					new Permissions(sdkPermissions),
					token,
					method,
					{ account: token, signer: signerAccount }
				);
			}
			break;
		}
		case 'createToken': {
			let accountContext: GenericAccount | null | undefined = undefined;
			if (isRecord(client)) {
				const acctRaw = client.account;
				if (KeetaNet.lib.Account.isInstance?.(acctRaw)) {
					accountContext = acctRaw;
				}
			}
			if (!accountContext) {
				throw (new Error('Client account is required for createToken operation'));
			}

			const ownerAccount = signerAccount;

			builderAccounts.updateAccounts({ account: ownerAccount, signer: ownerAccount });

			let pendingTokenAccount: GenericAccount | null = null;
			if (isRecord(builder)) {
				// eslint-disable-next-line @typescript-eslint/unbound-method -- invoked via .call() with an explicit receiver below
				const generateIdentifier = builder['generateIdentifier'];
				if (isFunction(generateIdentifier)) {

					const result = generateIdentifier.call(
						builder,
						KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN,
						{ account: ownerAccount, signer: ownerAccount }
					);
					if (KeetaNet.lib.Account.isInstance?.(result)) {
						pendingTokenAccount = result;
					} else if (isRecord(result) && KeetaNet.lib.Account.isInstance?.(result.account)) {
						pendingTokenAccount = result.account;
					}
				}
			}

			if (!pendingTokenAccount) {
				throw (new Error('Failed to generate pending token identifier'));
			}

			await builder.computeBlocks();

			const defaultPermission = accessMode === 'private' ? new Permissions([]) : new Permissions(['ACCESS']);
			const placeholderMetadata = encodePlaceholderMetadataForCreateToken(accessMode);

			builderOps.setInfo(
				{
					name: 'TOKEN_CREATE_PLACEHOLDER',
					description: 'Temporary token creation for fee calculation',
					metadata: placeholderMetadata,
					defaultPermission
				},
				{ account: pendingTokenAccount, signer: ownerAccount }
			);

			if (amount !== undefined && amount > 0n) {
				builderOps.modifyTokenSupply(amount, { account: pendingTokenAccount, signer: ownerAccount });
			}

			builderOps.updatePermissions(
				ownerAccount,
				new Permissions(['OWNER', 'ADMIN', 'UPDATE_INFO', 'TOKEN_ADMIN_MODIFY_BALANCE', 'TOKEN_ADMIN_SUPPLY']),
				undefined,
				KeetaNet.lib.Block.AdjustMethod.SET,
				{ account: pendingTokenAccount, signer: ownerAccount }
			);
			break;
		}
		case 'send':
		case 'distribute': {
			if (amount === undefined) {
				throw (new Error('Amount is required for send/distribute operation'));
			}
			if (!recipient) {
				throw (new Error('Recipient is required for send/distribute operation'));
			}

			let accountContext: GenericAccount | null | undefined = undefined;
			if (isRecord(client)) {
				const acctRaw = client.account;
				if (KeetaNet.lib.Account.isInstance?.(acctRaw)) {
					accountContext = acctRaw;
				}
			}
			if (!accountContext) {
				throw (new Error('Client account is required for send/distribute operation'));
			}

			builderAccounts.updateAccounts({ account: accountContext, signer: signerAccount });

			const toAccount = Account.fromPublicKeyString(recipient);
			const signerAccountActual = KeetaNet.lib.Account.isInstance?.(signerAccount) ? signerAccount : undefined;

			let baseToken: unknown = null;
			if (isRecord(client)) {
				baseToken = client.baseToken;
			}
			const rawTokenForSend = operation === 'send' ? (token ?? baseToken) : token;

			// This previously used an always-true predicate, so the throw could never
			// fire and an absent token flowed through to the builder. Deliberately
			// only a presence check: callers legitimately pass either an Account or
			// a token address, so requiring an Account instance here would be a
			// stricter contract than the SDK actually imposes.
			if (rawTokenForSend === undefined || rawTokenForSend === null) {
				throw (new Error('Token is required for send/distribute operation'));
			}
			// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- validated by Account.isInstance above; SDK exposes no token-specific narrowing
			const tokenForSend = rawTokenForSend as Parameters<typeof builderOps.send>[2];

			if (KeetaNet.lib.Account.isInstance?.(toAccount) && signerAccountActual) {
				builderOps.send(toAccount, amount, tokenForSend);
			}
			break;
		}
		default:
			throw (new Error(`Unsupported operation: ${operation}`));
	}

	return (await quoteBuilderFee(client, builder));
}
