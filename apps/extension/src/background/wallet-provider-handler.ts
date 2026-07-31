// / <reference types="chrome" />
import {
	CAPABILITY_TOKEN_REFRESH_WINDOW_MS,
	KEYTHINGS_CONTENT_BRIDGE_TARGET,
	KETA_ERROR_CODES,
	NETWORK_CHAIN_IDS,
	type CapabilityToken,
	type KeetaNetwork,
	type KeetaNetworkName,
	type KeetaCapability,
	type KeetaProviderState,
	type KeetaTransaction,
	type KeetaTransactionOperation,
	isSerializedError,
	makeSerializedError,
	type SerializedKeetaError,
	type TransactionRiskAssessment
} from '../lib/wallet-provider';
import { sendRuntimeMessage } from '../lib/runtime-messaging';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { Schema, Either, Effect } from 'effect';
import { fetchKtaPriceExtendedEffect, HttpClientServiceLive } from '../lib/http-client';
import { KeetaTransactionOperationSchema } from '../lib/dapp-request-schema';
import type {
	ApprovalDecision,
	PendingOriginApproval,
	PendingOriginApprovalReason
} from '../types/approvals';
import type {
	BuilderNetworkFeeSummary,
	BuilderSummaryWarning,
	BuilderTokenMetadata,
	BuilderTransferSummary,
	PendingBuilderPublishRequest,
	PendingCreateStorageAccountRequest,
	PendingCreateTokenRequest,
	PendingDappRequest,
	PendingModifyTokenBalanceRequest,
	PendingModifyTokenSupplyRequest,
	PendingReceiveTokensRequest,
	PendingSendTokensRequest,
	PendingSetInfoRequest,
	PendingSwitchNetworkRequest,
	PendingSignMessageRequest,
	PendingSignBlockRequest,
	PendingTransactionRequest,
	PendingUpdatePermissionsRequest
} from '../types/dapp-requests';
import {
	SESSION_STORAGE_KEY
} from '../lib/session-keys';
import { getWalletSettings } from '../lib/settings';
import { POPUP_PAGE_PATH } from '../shared/config';
import { userClientRegistry } from './user-client-registry';
import type { UserClientContext } from './user-client-registry';
import {
	MAX_DECIMAL_PRECISION,
	MAX_SAFE_AMOUNT,
	MAX_TX_DATA_LENGTH,
	MAX_MESSAGE_LENGTH,
	MIN_SAFE_AMOUNT,
	MIN_ADDRESS_LENGTH,
	MAX_ADDRESS_LENGTH,
	VALID_ADDRESS_PREFIXES,
	validateKeetaAddress,
	validateTransactionData,
	validateNonce,
	parseAndValidateAmount,
	validateSignMessage
} from '../lib/input-validation';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { makePendingRequestLimiterService, makeSlidingWindowLimiterService } from '../lib/rate-limiter-effect';
import { secureLogger } from '../lib/secure-logger';
import { safeSerialize, safeParseJsonSimple } from '../lib/safe-json';
import {
	extractDecimalsAndFieldTypeFromMetadata,
	getTokenDisplayName,
	getTokenTicker,
	getTokenIconFromMetadata,
	getTokenIconDataUrl,
	getBaseTokenIcon,
	formatTokenAmountWithCommas
} from '../lib/keeta-amount-utils';
import { processTokenMetadata } from '../lib/token-service';
import type { TokenMetadata } from '../lib/keeta-provider';
import {
	runSecureStoreEffect,
	secureStoreGetEffect,
	secureStoreRemoveEffect,
	secureStoreSetEffect,
	type NormalisedStoredSecret,
	type StoredSecret
} from '../lib/secure-store';
import { applyBuilderPlanAsync, buildTokenSupplyDeltaBundle, quoteBuilderFee, readAccountSupply, resolveSendPlanAccounts, type PermissionFlagNames } from '@keetanetwork/wallet-core';
import { runBackgroundEffect } from './effect-runtime';
import {
	previewSetInfoAsync,
	setInfoAsync,
	previewCreateStorageAsync,
	createStorageAsync,
	signBlockAsync,
	signMessageAsync,
	signAndSendTransactionAsync
} from './handlers/keeta-provider'
import {
	getPendingDappRequest as fetchPendingDappRequest,
	initializePendingDappRequestStore,
	listPendingDappRequests as fetchPendingDappRequests,
	persistPendingDappRequest,
	removePendingDappRequest as removePendingDappRequestFromStore
} from './pending-dapp-requests';
import {
	getCachedNetworkFeeEffect,
	invalidateCachedNetworkFeeEffect,
	provideNetworkFeeCache,
	setCachedNetworkFeeEffect
} from '../lib/network-fee-cache-effect';
import {
	DEV_ORIGINS,
	DEFAULT_ORIGIN_ALLOWLIST,
	parseOriginRules,
	isOriginAllowlisted as checkOriginAllowlisted,
	type OriginRule
} from '../lib/origin-policy';

declare const process: { env?: { [key: string]: string | undefined }};
declare const chrome: typeof globalThis extends { chrome: infer Chrome } ? Chrome : never;

const tokenDebug = (..._ignoreArgs: unknown[]): void => { };

type BlockInstance = InstanceType<typeof KeetaNet.lib.Block>;

// Helper functions - moved here to avoid use-before-define errors
function isObject(value: unknown): value is { [key: string]: unknown } {
	return (typeof value === 'object' && value !== null);
}

type GetContextsFn = (options: { contextTypes: string[] }) => Promise<{ documentUrl?: string }[]>;

function isGetContexts(value: unknown): value is GetContextsFn {
	return (typeof value === 'function');
}
const toTrimmedString = (value: unknown): string | null => {
	if (typeof value === 'string') {
		const trimmed = value.trim();
		return (trimmed.length > 0 ? trimmed : null);
	}

	if (isObject(value) && 'publicKeyString' in value && typeof value.publicKeyString === 'string') {
		return (toTrimmedString(value.publicKeyString));
	}

	return (null);
};

const toAccountString = (value: unknown): string | null => {
	// Handle AccountInstance objects - they have publicKeyString.get() method
	if (isObject(value) && KeetaNet.lib.Account.isInstance?.(value)) {
		try {
			const pk: unknown = Reflect.get(value, 'publicKeyString');
			if (pk) {
				if (isObject(pk)) {
					const getFn: unknown = Reflect.get(pk, 'get');
					if (typeof getFn === 'function') {
						const accountStr: unknown = getFn.call(pk);
						if (typeof accountStr === 'string' && accountStr.trim()) {
							return (accountStr.trim());
						}
					}
				} else if (typeof pk === 'string' && pk.trim()) {
					return (pk.trim());
				}
			}
		} catch {
			// Fall through to other methods
		}
	}

	const candidate = toTrimmedString(value);
	if (candidate) {
		try {
			return (normalizeAccountPublicKey({ publicKeyString: candidate }));
		} catch {
			return (candidate);
		}
	}

	if (isObject(value)) {
		const toStringFn = Reflect.get(value, 'toString');
		if (typeof toStringFn === 'function') {
			try {
				const fromToString: unknown = toStringFn.call(value);
				if (typeof fromToString === 'string' && fromToString.trim() && fromToString !== '[object Object]') {
					return (fromToString.trim());
				}
			} catch {
				// ignore conversion errors
			}
		}
	}

	return (null);
};

const parseTransactionOperation = (value: unknown): KeetaTransactionOperation | null => {
	if (!isObject(value)) {
		return (null);
	}
	const type = Reflect.get(value, 'type');
	if (typeof type !== 'string') {
		return (null);
	}

	const record = value;
	const operation: KeetaTransactionOperation = { type };

	const tokenAccount = Reflect.get(record, 'tokenAccount');
	if (typeof tokenAccount === 'string') {
		operation.tokenAddress = tokenAccount;
	}

	const amount = Reflect.get(record, 'amount');
	if (typeof amount === 'string') {
		operation.amount = amount;
	}

	const info = Reflect.get(record, 'info');
	if (isObject(info) && !Array.isArray(info)) {
		operation.info = info;
	}

	return (operation);
};

const toStringIfPossible = (value: unknown): string | null => {
	if (typeof value === 'string') {
		return (value);
	}

	if (isObject(value)) {
		const toStringFn = Reflect.get(value, 'toString');
		if (typeof toStringFn === 'function') {
			try {
				const result: unknown = toStringFn.call(value);
				if (typeof result === 'string' && result !== '[object Object]') {
					return (result);
				}
			} catch {
				// ignore conversion errors
			}
		}
	}

	return (null);
};

const ADDRESS_BODY_PATTERN = /^[a-z2-7]+$/;
const DECIMAL_AMOUNT_PATTERN = /^\d+(?:\.\d+)?$/;
const INTEGER_AMOUNT_PATTERN = /^\d+$/;
const HEX_AMOUNT_PATTERN = /^0x[0-9a-fA-F]+$/i;
const HEX_DATA_PATTERN = /^(?:0x)?[0-9a-fA-F]*$/;
const HEX_NONCE_PATTERN = /^0x[0-9a-fA-F]+$/i;
const DECIMAL_NONCE_PATTERN = /^\d+$/;
const TRANSACTION_AMOUNT_DECIMALS = 9;

// CoinGecko configuration for KTA pricing. When the official listing ID
// changes, update COINGECKO_KTA_ID and nothing else.
// const COINGECKO_KTA_ID = 'keeta';
const KTA_PRICE_CACHE_TTL_MS = 60 * 1000; // 60 seconds

type KtaPriceSnapshot = {
	usd: number;
	usd_24h_change: number;
	usd_24h_vol: number;
	usd_market_cap: number;
	lastUpdated: number;
};


let ktaPriceCache: KtaPriceSnapshot | null = null;
let ktaPriceCacheTimestamp = 0;
const BUILDER_MAX_OPERATION_COUNT = 500;
const DEFAULT_DECIMAL_PLACES = 9;

const BUILDER_OPERATION_TYPES = ['send', 'receive', 'setInfo', 'updatePermissions', 'generateIdentifier', 'modifyTokenSupply'] as const;
type SupportedBuilderOperationType = (typeof BUILDER_OPERATION_TYPES)[number];

const CAPABILITY_TOKEN_SECRET_VERSION = 1;
const CAPABILITY_TOKEN_SECRET_PREFIX = 'capabilityToken';
const ORIGIN_HASH_LENGTH = 40;

const capabilityTokenEncoder = new TextEncoder();
const capabilityTokenDecoder = new TextDecoder();
const capabilityKeyEncoder = new TextEncoder();

const toBase64 = (data: Uint8Array) => btoa(String.fromCharCode(...data));
const fromBase64 = (value: string) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
const bytesToHex = (view: Uint8Array): string =>
	Array.from(view, (byte) => byte.toString(16).padStart(2, '0')).join('');

type UserClientInstance = UserClientContext['client'];
type BuilderInstance = ReturnType<UserClientInstance['initBuilder']>;
type BuilderSetInfoParams = Parameters<BuilderInstance['setInfo']>;
type BuilderUpdatePermissionsParams = Parameters<BuilderInstance['updatePermissions']>;

type BuilderReceiveParams = Parameters<BuilderInstance['receive']>;
type BuilderPermissionsParam = BuilderUpdatePermissionsParams[1];
type BuilderOptionsParam = BuilderUpdatePermissionsParams[4];
type AccountInstance = ReturnType<typeof KeetaNet.lib.Account.fromPublicKeyString>;

type ExtendedBuilderOptions = NonNullable<BuilderOptionsParam> & {
	account?: AccountInstance;
	signer?: AccountInstance;
};

type ExtendedSetInfoParams = BuilderSetInfoParams[0] & {
	supply?: bigint;
	multisigQuorum?: bigint;
	defaultPermission?: InstanceType<typeof KeetaNet.lib.Permissions>;
	name?: string;
	description?: string;
	metadata?: string;
};

const DecimalPlacesSchema = Schema.transform(
	Schema.Union(Schema.Number, Schema.String),
	Schema.Number.pipe(Schema.int(), Schema.nonNegative()),
	{
		decode: (value: string | number) => {
			if (typeof value === 'number') {
				return (value);
			}

			const trimmed = value.trim();
			if (!trimmed) {
				return (Number.NaN);
			}

			return (Number(trimmed));
		},
		encode: (n: number) => n
	}
);

const AmountStringSchema = Schema.String.pipe(Schema.trimmed(), Schema.pattern(/^\d+$/));

const isPermissionFlagArray = (value: unknown): value is PermissionFlagNames =>
	Array.isArray(value) && value.every((flag) => typeof flag === 'string');

const normalizeBuilderTokenMetadata = (value: unknown): BuilderTokenMetadata | null => {
	if (!isObject(value)) {
		return (null);
	}

	const decimalPlaces = typeof value.decimalPlaces === 'number' ? value.decimalPlaces : 9;
	const fieldType = 'decimalPlaces';
	const name = typeof value.name === 'string' ? value.name : '';
	const ticker = typeof value.ticker === 'string' ? value.ticker : '';
	const fullMetadata = typeof value.fullMetadata === 'string' ? value.fullMetadata : undefined;
	const metadata = typeof value.metadata === 'string' ? value.metadata : undefined;

	if (
		!fullMetadata &&
		metadata === undefined &&
		typeof value.decimalPlaces !== 'number' &&
		typeof value.name !== 'string' &&
		typeof value.ticker !== 'string'
	) {
		return (null);
	}

	return ({
		decimalPlaces,
		fieldType,
		name,
		ticker,
		...(fullMetadata ? { fullMetadata } : {}),
		...(metadata !== undefined ? { metadata } : {})
	});
};

const BUILDER_WARNING_CODES = [
	'TOKEN_METADATA_MISSING',
	'TOKEN_METADATA_MALFORMED',
	'UNSUPPORTED_OPERATION',
	'FEE_ESTIMATION_FAILED'

] as const satisfies readonly BuilderSummaryWarning['code'][];

type BuilderWarningCode = (typeof BUILDER_WARNING_CODES)[number];

const isBuilderWarningCode = (value: unknown): value is BuilderWarningCode =>
	typeof value === 'string' && BUILDER_WARNING_CODES.some((code) => code === value);

const BuilderOperationSchema = Schema.Struct({
	type: Schema.String.pipe(Schema.minLength(1)),
	to: Schema.optional(Schema.Unknown),
	amount: Schema.optional(Schema.Unknown),
	token: Schema.optional(Schema.Unknown)
}).pipe(
	Schema.extend(Schema.Record({ key: Schema.String, value: Schema.Unknown }))
);

const BuilderOperationsSchema = Schema.Array(BuilderOperationSchema).pipe(Schema.filter((a: readonly unknown[]) => a.length <= BUILDER_MAX_OPERATION_COUNT));

const isSupportedBuilderOperationType = (value: unknown): value is SupportedBuilderOperationType =>
	typeof value === 'string' && BUILDER_OPERATION_TYPES.some((type) => type === value);

const addBuilderWarning = (
	warnings: BuilderSummaryWarning[],
	warning: BuilderSummaryWarning
): void => {
	const exists = warnings.some(
		(entry) =>
			entry.code === warning.code &&
			entry.message === warning.message &&
			(entry.token ?? null) === (warning.token ?? null)
	);

	if (!exists) {
		warnings.push(warning);
	}
};

type AccountReferenceData = {
	_serialized?: boolean;
	publicKeyString?: string;
};

const isAccountInstance = (v: unknown): v is AccountInstance => {
	return (isObject(v) && (KeetaNet.lib.Account.isInstance?.(v)));
};

const toAccountInstance = (value: unknown): AccountInstance | null => {
	if (!value) {
		tokenDebug('[TOKEN_DEBUG] toAccountInstance: value is null/undefined');
		return (null);
	}

	if (isAccountInstance(value)) {
		const accountStr = toAccountString(value);
		tokenDebug('[TOKEN_DEBUG] toAccountInstance: Already AccountInstance, account:', accountStr);
		return (value);
	}

	if (typeof value === 'string') {
		try {
			const account = KeetaNet.lib.Account.fromPublicKeyString(value);
			tokenDebug('[TOKEN_DEBUG] toAccountInstance: Converted string to Account:', value);
			return (account);
		} catch (error) {
			tokenDebug('[TOKEN_DEBUG] toAccountInstance: Failed to convert string to Account:', value, error);
			return (null);
		}
	}

	if (isObject(value)) {
		const pk: unknown = Reflect.get(value, 'publicKeyString');
		if (typeof pk === 'string') {
			try {
				const account = KeetaNet.lib.Account.fromPublicKeyString(pk);
				tokenDebug('[TOKEN_DEBUG] toAccountInstance: Converted account reference to Account:', {
					publicKeyString: pk,
					_serialized: Reflect.get(value, '_serialized'),
					accountResult: toAccountString(account)
				});
				return (account);
			} catch (error) {
				tokenDebug('[TOKEN_DEBUG] toAccountInstance: Failed to convert account reference to Account:', {
					value,
					error
				});
				return (null);
			}
		}
	}

	tokenDebug('[TOKEN_DEBUG] toAccountInstance: Unrecognized value type:', typeof value, value);
	return (null);
};

/**
 * Validates that an account is not a keyed account (user's wallet account).
 * Token accounts are generated identifiers and should not be keyed accounts.
 */
const isKeyedAccount = (account: AccountInstance | null, userAccount: AccountInstance | null): boolean => {
	if (!account || !userAccount) {
		tokenDebug('[TOKEN_DEBUG] isKeyedAccount: Missing account or userAccount', {
			hasAccount: !!account,
			hasUserAccount: !!userAccount
		});
		return (false);
	}

	try {
		const accountString = toAccountString(account);
		const userAccountString = toAccountString(userAccount);
		const isMatch = accountString === userAccountString;
		tokenDebug('[TOKEN_DEBUG] isKeyedAccount: Comparison result', {
			accountString,
			userAccountString,
			isMatch
		});
		return (isMatch);
	} catch (error) {
		tokenDebug('[TOKEN_DEBUG] isKeyedAccount: Error comparing accounts', error);
		return (false);
	}
};

const toBuilderBlockOptions = (
	options: { [key: string]: unknown } | undefined,
	generatedAccount: AccountReferenceData | null
): ExtendedBuilderOptions | undefined => {
	if (!options) {
		tokenDebug('[TOKEN_DEBUG] toBuilderBlockOptions: No options provided');
		return (undefined);
	}

	const result: ExtendedBuilderOptions = {};

	if ('account' in options) {
		const accountCandidate: unknown = Reflect.get(options, 'account');

		tokenDebug('[TOKEN_DEBUG] toBuilderBlockOptions: Account provided in options', {
			accountCandidateType: typeof accountCandidate,
			accountCandidate: typeof accountCandidate === 'string'
				? accountCandidate
				: isObject(accountCandidate) && 'publicKeyString' in accountCandidate
					? String(Reflect.get(accountCandidate, 'publicKeyString'))
					: 'object',
			hasGeneratedAccount: !!generatedAccount,
			generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null
		});

		// CRITICAL: If account is explicitly provided, it MUST resolve successfully
		// Do not fall back to generatedAccount or user's account - throw error if it fails
		const accountInstance = toAccountInstance(accountCandidate);
		if (!accountInstance) {
			const errorMsg = `Invalid account reference provided: ${typeof accountCandidate === 'string' ? accountCandidate : 'invalid account object'}`;
			tokenDebug('[TOKEN_DEBUG] toBuilderBlockOptions: Failed to resolve account from options', {
				accountCandidate,
				errorMsg
			});
			throw (makeSerializedError(
				KETA_ERROR_CODES.UNKNOWN_ERROR,
				errorMsg
			));
		}

		const resolvedAccountStr = toAccountString(accountInstance);
		tokenDebug('[TOKEN_DEBUG] toBuilderBlockOptions: Successfully resolved account from options', {
			resolvedAccount: resolvedAccountStr
		});

		result.account = accountInstance;
	} else if (generatedAccount) {
		// Only use generatedAccount if no account was explicitly provided in options
		tokenDebug('[TOKEN_DEBUG] toBuilderBlockOptions: Using generatedAccount fallback', {
			generatedAccount: generatedAccount.publicKeyString
		});
		const accountInstance = toAccountInstance(generatedAccount);
		if (accountInstance) {
			const resolvedAccountStr = toAccountString(accountInstance);
			tokenDebug('[TOKEN_DEBUG] toBuilderBlockOptions: Successfully resolved generatedAccount', {
				resolvedAccount: resolvedAccountStr
			});
			result.account = accountInstance;
		} else {
			tokenDebug('[TOKEN_DEBUG] toBuilderBlockOptions: Failed to resolve generatedAccount', {
				generatedAccount
			});
		}
	} else {
		tokenDebug('[TOKEN_DEBUG] toBuilderBlockOptions: No account in options and no generatedAccount');
	}

	if ('signer' in options) {
		const signerCandidate: unknown = Reflect.get(options, 'signer');
		const signerInstance = toAccountInstance(signerCandidate);
		if (signerInstance) {
			const keyType = Reflect.get(signerInstance, 'keyType');
			const allowed =
				keyType === KeetaNet.lib.Account.AccountKeyAlgorithm.ECDSA_SECP256K1 ||
				keyType === KeetaNet.lib.Account.AccountKeyAlgorithm.ED25519 ||
				keyType === KeetaNet.lib.Account.AccountKeyAlgorithm.ECDSA_SECP256R1;
			if (allowed) {
				Reflect.set(result, 'signer', signerInstance);
			}
		}
	}

	return (Object.keys(result).length > 0 ? result : undefined);
};

const toAcceptedPermissions = (value: unknown): BuilderPermissionsParam | undefined => {
	if (value instanceof KeetaNet.lib.Permissions) {
		return (value);
	}

	// Handle plain arrays of permission strings (e.g., ['OWNER'] or [])
	// This is the format commonly used by dapps and wizard.ts
	if (isPermissionFlagArray(value)) {
		return (new KeetaNet.lib.Permissions(value));
	}

	if (isObject(value)) {
		const base = Reflect.get(value, 'base');
		if (isObject(base)) {
			const flags = Reflect.get(base, 'flags');
			if (isPermissionFlagArray(flags)) {
				return (new KeetaNet.lib.Permissions(flags));
			}
		}
	}

	return (undefined);
};

const toAmountString = (value: unknown): string | null => {
	if (typeof value === 'string') {
		return (value);
	}
	if (typeof value === 'number' && Number.isFinite(value)) {
		return (String(value));
	}
	if (typeof value === 'bigint') {
		return (value.toString());
	}
	return (null);
};

const parseBuilderOperations = (
	operations: unknown
): PendingBuilderPublishRequest['operations'] => {
	if (!Array.isArray(operations)) {
		return ([]);
	}

	const parsed: PendingBuilderPublishRequest['operations'] = [];
	for (const entry of operations) {
		if (!isObject(entry) || typeof entry.type !== 'string') {
			continue;
		}

		const record: PendingBuilderPublishRequest['operations'][number] = { type: entry.type };
		const to = toAccountString(entry.to);
		if (to) {
			record.to = to;
		}
		const amount = toAmountString(entry.amount);
		if (amount) {
			record.amount = amount;
		}
		const token = toAccountString(entry.token);
		if (token) {
			record.token = token;
		}

		for (const [key, value] of Object.entries(entry)) {
			if (!(key in record)) {
				record[key] = value;
			}
		}

		parsed.push(record);
	}

	return (parsed);
};

const parseBuilderSendSummary = (
	operations: unknown
): PendingBuilderPublishRequest['summary']['sendOperations'] => {
	if (!Array.isArray(operations)) {
		return ([]);
	}

	const parsed: PendingBuilderPublishRequest['summary']['sendOperations'] = [];
	for (const entry of operations) {
		if (!isObject(entry)) {
			continue;
		}

		const to = toAccountString(entry.to);
		const amount = toAmountString(entry.amount);
		if (!to || !amount) {
			continue;
		}

		const record: PendingBuilderPublishRequest['summary']['sendOperations'][number] = {
			to,
			amount
		};
		const token = toAccountString(entry.token);
		if (token) {
			record.token = token;
		}
		const metadata = normalizeBuilderTokenMetadata((entry).tokenMetadata);
		if (metadata) {
			record.tokenMetadata = metadata;
		}

		parsed.push(record);
	}

	return (parsed);
};

const parseBuilderReceiveSummary = (
	operations: unknown
): PendingBuilderPublishRequest['summary']['receiveOperations'] => {
	if (!Array.isArray(operations)) {
		return ([]);
	}

	const parsed: PendingBuilderPublishRequest['summary']['receiveOperations'] = [];
	for (const entry of operations) {
		if (!isObject(entry)) {
			continue;
		}

		const from = toAccountString(entry.from);
		const amount = toAmountString(entry.amount);
		if (!from || !amount) {
			continue;
		}

		const record: PendingBuilderPublishRequest['summary']['receiveOperations'][number] = {
			from,
			amount
		};
		const token = toAccountString(entry.token);
		if (token) {
			record.token = token;
		}
		const toValue = toAccountString((entry).to);
		if (toValue) {
			record.to = toValue;
		}
		const metadata = normalizeBuilderTokenMetadata((entry).tokenMetadata);
		if (metadata) {
			record.tokenMetadata = metadata;
		}

		parsed.push(record);
	}

	return (parsed);
};

const parseBuilderOtherSummary = (
	operations: unknown
): PendingBuilderPublishRequest['summary']['otherOperations'] => {
	if (!Array.isArray(operations)) {
		return ([]);
	}

	const parsed: PendingBuilderPublishRequest['summary']['otherOperations'] = [];
	for (const entry of operations) {
		if (!isObject(entry)) {
			continue;
		}

		const type = typeof entry.type === 'string' ? entry.type : 'UNKNOWN';
		const description = typeof entry.description === 'string' ? entry.description : '';
		const record: PendingBuilderPublishRequest['summary']['otherOperations'][number] = {
			type,
			description
		};

		for (const [key, value] of Object.entries(entry)) {
			if (key !== 'type' && key !== 'description') {
				record[key] = value;
			}
		}

		parsed.push(record);
	}

	return (parsed);
};

const toAccountInfo = (value: unknown): ExtendedSetInfoParams | null => {
	if (!isObject(value)) {
		return (null);
	}

	const name = typeof value.name === 'string' ? value.name : '';
	const description = typeof value.description === 'string' ? value.description : '';
	const metadata = typeof value.metadata === 'string' ? value.metadata : '';

	const info: ExtendedSetInfoParams = { name, description, metadata };

	if ('supply' in value) {
		const supplyCandidate = Reflect.get(value, 'supply');
		if (typeof supplyCandidate === 'bigint') {
			info.supply = supplyCandidate;
		} else if (typeof supplyCandidate === 'number' && Number.isInteger(supplyCandidate)) {
			info.supply = BigInt(supplyCandidate);
		} else if (typeof supplyCandidate === 'string' && supplyCandidate.trim().length > 0) {
			try {
				info.supply = BigInt(supplyCandidate);
			} catch {
				// Ignore invalid supply representations.
			}
		}
	}

	if ('multisigQuorum' in value) {
		const quorumCandidate = Reflect.get(value, 'multisigQuorum');
		if (typeof quorumCandidate === 'bigint') {
			info.multisigQuorum = quorumCandidate;
		} else if (typeof quorumCandidate === 'number' && Number.isInteger(quorumCandidate)) {
			info.multisigQuorum = BigInt(quorumCandidate);
		} else if (typeof quorumCandidate === 'string' && quorumCandidate.trim().length > 0) {
			try {
				info.multisigQuorum = BigInt(quorumCandidate);
			} catch {
				// Ignore invalid quorum representations.
			}
		}
	}

	const defaultPermissionCandidate = Reflect.get(value, 'defaultPermission');
	if (defaultPermissionCandidate instanceof KeetaNet.lib.Permissions) {
		info.defaultPermission = defaultPermissionCandidate;
	} else if (isPermissionFlagArray(defaultPermissionCandidate)) {
		// Handle plain array of permission flags (e.g., ['ACCESS'])
		// This is required for identifier accounts (tokens) - they need default permissions
		info.defaultPermission = new KeetaNet.lib.Permissions(defaultPermissionCandidate);
		tokenDebug('[TOKEN_DEBUG] toAccountInfo: Converted defaultPermission array to Permissions object', {
			flags: defaultPermissionCandidate
		});
	} else if (isObject(defaultPermissionCandidate)) {
		const base = Reflect.get(defaultPermissionCandidate, 'base');
		if (isObject(base)) {
			const flags = Reflect.get(base, 'flags');
			if (isPermissionFlagArray(flags)) {
				info.defaultPermission = new KeetaNet.lib.Permissions(flags);
			}
		}
	}

	return (info);
};

const CapabilityTokenSecretSchema = Schema.Struct({
	token: Schema.String.pipe(Schema.minLength(1))
});

const KeetaAddressSchema = Schema.String.pipe(
	Schema.filter((value) => value.trim() !== '', { message: () => 'Address must be a non-empty string' }),
	Schema.filter(
		(value) => VALID_ADDRESS_PREFIXES.some((prefix) => value.startsWith(prefix)),
		{ message: () => `Invalid address format. Expected prefix: ${VALID_ADDRESS_PREFIXES.join(' or ')}` }
	),
	Schema.filter(
		(value: string) => {
			const prefixIndex = value.indexOf('_');
			return (prefixIndex !== -1 && prefixIndex !== value.length - 1);
		},
		{ message: () => 'Invalid address encoding. Must include prefix separator' }
	),
	Schema.filter(
		(value: string) => {
			const prefixIndex = value.indexOf('_');
			const addressBody = value.slice(prefixIndex + 1);
			return (ADDRESS_BODY_PATTERN.test(addressBody));
		},
		{ message: () => 'Invalid address encoding. Must be base32 (lowercase a-z, 2-7)' }
	),
	Schema.filter(
		(value: string) => {
			const prefixIndex = value.indexOf('_');
			const addressBody = value.slice(prefixIndex + 1);
			return (addressBody.length >= MIN_ADDRESS_LENGTH);
		},
		{ message: () => `Address too short. Minimum length: ${MIN_ADDRESS_LENGTH} characters` }
	),
	Schema.filter(
		(value: string) => {
			const prefixIndex = value.indexOf('_');
			const addressBody = value.slice(prefixIndex + 1);
			return (addressBody.length <= MAX_ADDRESS_LENGTH);
		},
		{ message: () => `Address too long. Maximum length: ${MAX_ADDRESS_LENGTH} characters` }
	)
);

const TransactionAmountSchema = Schema.String.pipe(
	Schema.filter((value: string) => value.trim() !== '', { message: () => 'Amount cannot be empty' }),
	Schema.filter(
		(value: string) => {
			const trimmed = value.trim();
			if (HEX_AMOUNT_PATTERN.test(trimmed)) { return (true); }
			if (DECIMAL_AMOUNT_PATTERN.test(trimmed)) {
				const fractional = trimmed.split('.')[1] ?? '';
				if (TRANSACTION_AMOUNT_DECIMALS > MAX_DECIMAL_PRECISION) { return (false); }
				if (fractional.length > TRANSACTION_AMOUNT_DECIMALS) { return (false); }
				return (true);
			}
			if (INTEGER_AMOUNT_PATTERN.test(trimmed)) { return (true); }
			return (false);
		},
		{ message: () => 'Invalid amount format' }
	),
	Schema.filter(
		(value) => {
			const trimmed = value.trim();
			let parsedAmount: bigint | null = null;
			if (HEX_AMOUNT_PATTERN.test(trimmed)) {
				parsedAmount = BigInt(trimmed);
			} else if (DECIMAL_AMOUNT_PATTERN.test(trimmed)) {
				const [whole, fractional = ''] = trimmed.split('.');
				const scale = 10n ** BigInt(TRANSACTION_AMOUNT_DECIMALS);
				const base = BigInt(whole) * scale;
				const normalizedFractional = fractional.padEnd(TRANSACTION_AMOUNT_DECIMALS, '0');
				parsedAmount = base + (normalizedFractional ? BigInt(normalizedFractional) : 0n);
			} else if (INTEGER_AMOUNT_PATTERN.test(trimmed)) {
				parsedAmount = BigInt(trimmed);
			}
			return (parsedAmount !== null && parsedAmount >= MIN_SAFE_AMOUNT);
		},
		{ message: () => 'Amount cannot be negative' }
	),
	Schema.filter(
		(value) => {
			const trimmed = value.trim();
			let parsedAmount: bigint | null = null;
			if (HEX_AMOUNT_PATTERN.test(trimmed)) {
				parsedAmount = BigInt(trimmed);
			} else if (DECIMAL_AMOUNT_PATTERN.test(trimmed)) {
				const [whole, fractional = ''] = trimmed.split('.');
				const scale = 10n ** BigInt(TRANSACTION_AMOUNT_DECIMALS);
				const base = BigInt(whole) * scale;
				const normalizedFractional = fractional.padEnd(TRANSACTION_AMOUNT_DECIMALS, '0');
				parsedAmount = base + (normalizedFractional ? BigInt(normalizedFractional) : 0n);
			} else if (INTEGER_AMOUNT_PATTERN.test(trimmed)) {
				parsedAmount = BigInt(trimmed);
			}
			return (parsedAmount !== null && parsedAmount <= MAX_SAFE_AMOUNT);
		},
		{ message: () => `Amount exceeds maximum safe value` }
	)
);

const TransactionDataSchema = Schema.String.pipe(
	Schema.filter((value) => value.length <= MAX_TX_DATA_LENGTH, { message: () => `Transaction data too large` }),
	Schema.filter((value) => value.length === 0 || HEX_DATA_PATTERN.test(value), { message: () => 'Transaction data must be hex-encoded' }),
	Schema.filter((value) => {
		if (value.length === 0) { return (true); }
		const payload = value.startsWith('0x') || value.startsWith('0X') ? value.slice(2) : value;
		return (payload.length % 2 === 0);
	}, { message: () => 'Transaction data hex payload must have an even length' }),
	Schema.filter((value) => {
		if (value.length === 0) { return (true); }
		const payload = value.startsWith('0x') || value.startsWith('0X') ? value.slice(2) : value;
		return (payload.length === 0 || !/^0+$/i.test(payload));
	}, { message: () => 'Transaction data cannot be entirely zeroed' })
);

const TransactionNonceSchema = Schema.String.pipe(
	Schema.filter((value) => value.trim() !== '', { message: () => 'Nonce must be a string' }),
	Schema.filter((value) => {
		const trimmed = value.trim();
		let nonceValue: number | null = null;
		if (HEX_NONCE_PATTERN.test(trimmed)) {
			nonceValue = Number.parseInt(trimmed, 16);
		} else if (DECIMAL_NONCE_PATTERN.test(trimmed)) {
			nonceValue = Number.parseInt(trimmed, 10);
		}
		return (nonceValue !== null && !Number.isNaN(nonceValue));
	}, { message: () => 'Invalid nonce format' }),
	Schema.filter((value) => {
		const trimmed = value.trim();
		let nonceValue: number | null = 0;
		if (HEX_NONCE_PATTERN.test(trimmed)) {
			nonceValue = Number.parseInt(trimmed, 16);
		} else if (DECIMAL_NONCE_PATTERN.test(trimmed)) {
			nonceValue = Number.parseInt(trimmed, 10);
		}
		return (Number.isFinite(nonceValue) && nonceValue >= 0);
	}, { message: () => 'Nonce must be a non-negative number' }),
	Schema.filter((value) => {
		const trimmed = value.trim();
		let nonceValue: number | null = 0;
		if (HEX_NONCE_PATTERN.test(trimmed)) {
			nonceValue = Number.parseInt(trimmed, 16);
		} else if (DECIMAL_NONCE_PATTERN.test(trimmed)) {
			nonceValue = Number.parseInt(trimmed, 10);
		}
		return (nonceValue <= Number.MAX_SAFE_INTEGER);
	}, { message: () => 'Nonce exceeds maximum safe value' })
);

const TransactionPayloadSchema = Schema.Struct({
	to: KeetaAddressSchema,
	amount: TransactionAmountSchema,
	from: Schema.optional(KeetaAddressSchema),
	token: Schema.optional(KeetaAddressSchema),
	data: Schema.optional(TransactionDataSchema),
	gasLimit: Schema.optional(Schema.String),
	nonce: Schema.optional(TransactionNonceSchema),
	operations: Schema.optional(Schema.Array(KeetaTransactionOperationSchema))
});

type RpcRequestMessage = {
	source: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
	type: 'keeta:rpc-request';
	id: number;
	method: string;
	params?: unknown[];
	origin?: string;
	pageUrl?: string;
};

type SiteStatusRequestMessage = {
	source: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
	type: 'keeta:get-site-status';
	origin?: string;
	pageUrl?: string;
};

type BackgroundResponse = {
	id: number;
	result?: unknown;
	error?: SerializedKeetaError;
};

const SerializedKeetaErrorSchema = Schema.Struct({
	name: Schema.String,
	message: Schema.String,
	stack: Schema.optional(Schema.String),
	code: Schema.Number,
	data: Schema.optional(Schema.Unknown)
});

const BackgroundResponseSchema = Schema.Struct({
	id: Schema.Number,
	result: Schema.optional(Schema.Unknown),
	error: Schema.optional(SerializedKeetaErrorSchema)
});

type BackgroundStateMessage = {
	target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
	type: 'state';
	state: KeetaProviderState;
};

type BackgroundEventMessage = {
	target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
	type: 'event';
	event: 'accountsChanged' | 'chainChanged' | 'disconnect' | 'lockChanged';
	payload?: unknown;
};

type ExtensionControlMessage =
	| { type: 'keeta:getPendingApprovals' }
	| { type: 'keeta:respondPendingApproval'; approvalId?: unknown; decision?: unknown }
	| { type: 'keeta:getPendingRequests' }
	| { type: 'keeta:respondPendingRequest'; requestId?: unknown; decision?: unknown; payload?: unknown }
	| { type: 'keeta:listConnectedOrigins' }
	| { type: 'keeta:disconnectOrigin'; origin?: unknown };

type ExtensionResponse =
	| { type: 'keeta:pending-approvals'; approvals: PendingOriginApproval[] }
	| { type: 'keeta:approval-processed'; approvalId: string }
	| { type: 'keeta:pending-requests'; requests: PendingDappRequest[] }
	| { type: 'keeta:request-processed'; requestId: string }
	| { type: 'keeta:connected-origins'; origins: ConnectedOriginInfo[] }
	| { type: 'keeta:origin-disconnected'; origin: string }
	| { type: 'keeta:error'; error: SerializedKeetaError };

type PendingApprovalMap = { [key: string]: PendingOriginApproval };
type ApprovalCompletion = {
	resolve: () => void;
	reject: (error: SerializedKeetaError) => void;
};

type RequestCompletion = {
	resolve: (result: unknown) => void;
	reject: (error: SerializedKeetaError) => void;
};

type RequestDecisionRecord = {
	decision: ApprovalDecision;
	result?: unknown;
	error?: SerializedKeetaError;
};


type ConnectedOriginInfo = {
	origin: string;
	approvedAt: number | null;
	lastUsed: number | null;
};

type PendingRequestInput =
	| Omit<PendingTransactionRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingSignMessageRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingSignBlockRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingSendTokensRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingReceiveTokensRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingCreateTokenRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingModifyTokenSupplyRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingModifyTokenBalanceRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingUpdatePermissionsRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingSetInfoRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingCreateStorageAccountRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingSwitchNetworkRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
	| Omit<PendingBuilderPublishRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>;

interface OriginCapabilityGrant {
	tokenHash?: string;
	token?: string;
	grantedAt: number;
	expiresAt: number | null;
}

type CapabilityGrantsMap = { [key in KeetaCapability]?: OriginCapabilityGrant };

interface OriginPermission {
	approved: boolean;
	approvedAt: number;
	lastUsed: number;
	capabilities?: CapabilityGrantsMap;
}

const ORIGIN_PERMISSIONS_KEY = 'keetaOriginPermissions';
const PENDING_APPROVALS_STORAGE_KEY = 'keetaPendingOriginApprovals';
const PENDING_APPROVALS_UPDATE_MESSAGE = 'keeta:pending-approvals-updated';
const PENDING_REQUESTS_UPDATE_MESSAGE = 'keeta:pending-requests-updated';
const APPROVAL_TIMEOUT_MS = 180_000; // 3 minutes
const UNLOCK_CHECK_INTERVAL_MS = 500;
const CAPABILITY_TOKEN_TTL_MS = 86_400_000; // 24 hours
const SUPPORTED_CAPABILITIES: readonly KeetaCapability[] = ['read', 'sign', 'transact', 'network'];


const RpcRequestMessageSchema = Schema.Struct({
	source: Schema.Literal(KEYTHINGS_CONTENT_BRIDGE_TARGET),
	type: Schema.Literal('keeta:rpc-request'),
	id: Schema.Number,
	method: Schema.String,
	params: Schema.optional(Schema.Array(Schema.Unknown)),
	origin: Schema.optional(Schema.String),
	pageUrl: Schema.optional(Schema.String)
});

const SiteStatusRequestMessageSchema = Schema.Struct({
	source: Schema.Literal(KEYTHINGS_CONTENT_BRIDGE_TARGET),
	type: Schema.Literal('keeta:get-site-status'),
	origin: Schema.optional(Schema.String),
	pageUrl: Schema.optional(Schema.String)
});

const ExtensionControlMessageSchema = Schema.Union(
	Schema.Struct({ type: Schema.Literal('keeta:getPendingApprovals') }),
	Schema.Struct({ type: Schema.Literal('keeta:respondPendingApproval'), approvalId: Schema.optional(Schema.Unknown), decision: Schema.optional(Schema.Unknown) }),
	Schema.Struct({ type: Schema.Literal('keeta:getPendingRequests') }),
	Schema.Struct({ type: Schema.Literal('keeta:respondPendingRequest'), requestId: Schema.optional(Schema.Unknown), decision: Schema.optional(Schema.Unknown), payload: Schema.optional(Schema.Unknown) }),
	Schema.Struct({ type: Schema.Literal('keeta:listConnectedOrigins') }),
	Schema.Struct({ type: Schema.Literal('keeta:disconnectOrigin'), origin: Schema.optional(Schema.Unknown) })
);

function isRpcRequestMessage(value: unknown): value is RpcRequestMessage {
	return (Either.isRight(Schema.decodeUnknownEither(RpcRequestMessageSchema)(value)));
}

function isSiteStatusRequestMessage(value: unknown): value is SiteStatusRequestMessage {
	return (Either.isRight(Schema.decodeUnknownEither(SiteStatusRequestMessageSchema)(value)));
}

function isExtensionControlMessage(value: unknown): value is ExtensionControlMessage {
	return (Either.isRight(Schema.decodeUnknownEither(ExtensionControlMessageSchema)(value)));
}

const isCapability = (value: unknown): value is KeetaCapability => {
	const supported: readonly string[] = SUPPORTED_CAPABILITIES;
	return (typeof value === 'string' && supported.includes(value));
};

const extractCapabilityKeys = (value: unknown): KeetaCapability[] => {
	if (!isObject(value)) {
		return ([]);
	}

	return (Object.keys(value).filter((key): key is KeetaCapability =>
		isCapability(key)
	));
};

function isApprovalDecisionValue(value: unknown): value is ApprovalDecision {
	return (value === 'approve' || value === 'reject');
}

function parsePendingApproval(value: unknown): PendingOriginApproval | null {
	if (!isObject(value)) {
		return (null);
	}

	const id = typeof value.id === 'string' ? value.id : null;
	const origin = typeof value.origin === 'string' ? value.origin : null;
	const createdAt = typeof value.createdAt === 'number' ? value.createdAt : null;

	if (!id || !origin || createdAt === null) {
		return (null);
	}

	const pageUrl = typeof value.pageUrl === 'string' ? value.pageUrl : null;

	const capabilities = Array.isArray(value.requestedCapabilities)
		? value.requestedCapabilities.filter((entry): entry is KeetaCapability => isCapability(entry))
		: [];

	const reason: PendingOriginApprovalReason = value.reason === 'capability' ? 'capability' : 'connect';

	return ({
		id,
		origin,
		pageUrl,
		createdAt,
		requestedCapabilities: capabilities.length > 0 ? capabilities : ['read', 'transact'],
		reason
	});
}

function parseNetworkName(value: unknown): KeetaNetworkName {
	if (value === 'main' || value === 'test') {
		return (value);
	}
	throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unsupported network'));
}

function ensureString(value: unknown, errorMessage: string): string {
	if (typeof value !== 'string' || value.trim() === '') {
		throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, errorMessage));
	}
	return (value);
}

const parseDecimalPlaces = (value: unknown): number | null => {
	const result = Schema.decodeUnknownEither(DecimalPlacesSchema)(value);
	return (Either.isRight(result) ? result.right : null);
};

const isAmountString = (value: unknown): value is string =>
	Either.isRight(Schema.decodeUnknownEither(AmountStringSchema)(value));

function ensureStringArray(value: unknown, errorMessage: string): string[] {
	if (!Array.isArray(value)) {
		throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, errorMessage));
	}

	const normalized = value.map((entry) => {
		if (typeof entry !== 'string' || entry.trim() === '') {
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, errorMessage));
		}
		return (entry);
	});

	return (normalized);
}

function ensureRecord(value: unknown, errorMessage: string): { [key: string]: unknown } {
	if (!isObject(value) || Array.isArray(value)) {
		throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, errorMessage));
	}

	return (value);
}

function ensureTransaction(value: unknown): KeetaTransaction {
	if (!isObject(value)) {
		throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid transaction payload'));
	}
	const tx = value;
	const to = ensureString(tx.to, 'Transaction "to" address is required');
	const amount = ensureString(tx.amount, 'Transaction "amount" is required');

	// Validate address format
	validateKeetaAddress(to);

	// Validate and parse amount to ensure it's within safe bounds
	parseAndValidateAmount(amount, 9);

	const result: KeetaTransaction = {
		to,
		amount
	};

	// Validate optional fields
	if (typeof tx.from === 'string') {
		validateKeetaAddress(tx.from);
		result.from = tx.from;
	}

	if (typeof tx.token === 'string') {
		validateKeetaAddress(tx.token);
		result.token = tx.token;
	}

	if (typeof tx.data === 'string') {
		validateTransactionData(tx.data);
		result.data = tx.data;
	}

	if (typeof tx.gasLimit === 'string') {
		result.gasLimit = tx.gasLimit;
	}

	if (typeof tx.nonce === 'string') {
		validateNonce(tx.nonce);
		result.nonce = tx.nonce;
	}

	if (Array.isArray(tx.operations)) {
		const operations = tx.operations
			.map(parseTransactionOperation)
			.filter((operation): operation is KeetaTransactionOperation => operation !== null);

		if (operations.length > 0) {
			result.operations = operations;
		}
	}

	return (result);
}

function parseTransactionPayload(value: unknown): KeetaTransaction | null {
	const result = Schema.decodeUnknownEither(TransactionPayloadSchema)(value);
	if (Either.isLeft(result)) {
		return (null);
	}
	const data = result.right;
	return ({
		to: data.to,
		amount: data.amount,
		from: data.from,
		token: data.token,
		data: data.data,
		gasLimit: data.gasLimit,
		nonce: data.nonce,
		operations: data.operations
	});
}

function parseTransactionRisk(value: unknown): TransactionRiskAssessment | null {
	if (!isObject(value)) {
		return (null);
	}

	const record = value;
	const level = record.level;
	const message = record.message;

	if (
		(level === 'low' || level === 'medium' || level === 'high') &&
		typeof message === 'string'
	) {
		return ({ level, message } satisfies TransactionRiskAssessment);
	}

	return (null);
}

function parsePermissionsArray(value: unknown): string[] | null {
	if (!Array.isArray(value)) {
		return (null);
	}

	const entries = value
		.map((entry) => toStringIfPossible(entry))
		.filter((entry): entry is string => entry !== null && entry.length > 0);

	return (entries.length > 0 ? entries : []);
}

function _parsePendingRequest(value: unknown): PendingDappRequest | null {
	if (!isObject(value)) {
		return (null);
	}

	const id = typeof value.id === 'string' ? value.id : null;
	const origin = typeof value.origin === 'string' ? value.origin : null;
	const createdAt = typeof value.createdAt === 'number' ? value.createdAt : null;
	const pageUrl = typeof value.pageUrl === 'string' ? value.pageUrl : null;
	const requestType = typeof value.requestType === 'string' ? value.requestType : null;

	if (!id || !origin || createdAt === null || !requestType) {
		return (null);
	}

	switch (requestType) {
		case 'transaction': {
			const transactionCandidate = Reflect.get(value, 'transaction');
			const transaction = parseTransactionPayload(transactionCandidate);
			if (!transaction) {
				return (null);
			}
			const riskCandidate = Reflect.get(value, 'risk');
			const risk = parseTransactionRisk(riskCandidate);
			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'transaction',
				transaction,
				risk
			} satisfies PendingTransactionRequest);
		}

		case 'signMessage': {
			const message = typeof value.message === 'string' ? value.message : null;
			if (!message) {
				return (null);
			}

			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'signMessage',
				message
			} satisfies PendingSignMessageRequest);
		}

		case 'signBlock': {
			const message = typeof value.message === 'string' ? value.message : null;
			if (!message) {
				return (null);
			}

			const blockData = Reflect.get(value, 'blockData');
			if (!blockData) {
				return (null);
			}

			// Default to treating an unmarked payload as truncated is wrong here —
			// most are complete — but the flag must survive the storage round-trip,
			// or a restored request would render without its warning.
			const truncated = Reflect.get(value, 'truncated');

			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'signBlock',
				message,
				blockData,
				...(typeof truncated === 'boolean' ? { truncated } : {})
			} satisfies PendingSignBlockRequest);
		}

		case 'sendTokens': {
			const recipient = typeof value.recipient === 'string' ? value.recipient : null;
			const amount = typeof value.amount === 'string' ? value.amount : null;
			const token = typeof value.token === 'string' ? value.token : null;

			if (!recipient || !amount || !token) {
				return (null);
			}

			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'sendTokens',
				recipient,
				amount,
				token
			} satisfies PendingSendTokensRequest);
		}

		case 'receiveTokens': {
			const sender = typeof value.sender === 'string' ? value.sender : null;
			const amount = typeof value.amount === 'string' ? value.amount : null;
			const token = typeof value.token === 'string' ? value.token : null;

			if (!sender || !amount || !token) {
				return (null);
			}

			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'receiveTokens',
				sender,
				amount,
				token
			} satisfies PendingReceiveTokensRequest);
		}

		case 'createToken': {
			const name = typeof value.name === 'string' && value.name.trim().length > 0 ? value.name : null;
			const ticker = typeof value.ticker === 'string' ? value.ticker : '';
			const decimalsRaw = Reflect.get(value, 'decimalPlaces');
			const decimalPlacesParsed = parseDecimalPlaces(decimalsRaw);
			const hasDecimalPlaces = Object.prototype.hasOwnProperty.call(value, 'decimalPlaces');
			const decimalPlaces = decimalPlacesParsed ?? DEFAULT_DECIMAL_PLACES;

			const initialSupplyValue = Reflect.get(value, 'initialSupply');
			const initialSupply = typeof initialSupplyValue === 'string'
				? initialSupplyValue
				: typeof initialSupplyValue === 'number' && Number.isFinite(initialSupplyValue)
					? Math.trunc(initialSupplyValue).toString()
					: null;

			const accessMode = typeof value.accessMode === 'string' ? value.accessMode : 'public';

			if (!name || !initialSupply || (decimalPlacesParsed === null && hasDecimalPlaces)) {
				return (null);
			}

			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'createToken',
				name,
				ticker,
				decimalPlaces,
				initialSupply,
				accessMode
			} satisfies PendingCreateTokenRequest);
		}

		case 'modifyTokenSupply': {
			const tokenAddress = typeof value.tokenAddress === 'string' ? value.tokenAddress : null;
			const amount = typeof value.amount === 'string' ? value.amount : null;
			const operation = typeof value.operation === 'string' ? value.operation : null;

			if (!tokenAddress || !amount || !operation) {
				return (null);
			}

			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'modifyTokenSupply',
				tokenAddress,
				amount,
				operation
			} satisfies PendingModifyTokenSupplyRequest);
		}

		case 'modifyTokenBalance': {
			const account = typeof value.account === 'string' ? value.account : null;
			const amount = typeof value.amount === 'string' ? value.amount : null;
			const tokenAddress = typeof value.tokenAddress === 'string' ? value.tokenAddress : null;

			if (!account || !amount || !tokenAddress) {
				return (null);
			}

			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'modifyTokenBalance',
				account,
				amount,
				tokenAddress
			} satisfies PendingModifyTokenBalanceRequest);
		}

		case 'updatePermissions': {
			const account = typeof value.account === 'string' ? value.account : null;
			const permissionsCandidate = Reflect.get(value, 'permissions');
			const permissions = parsePermissionsArray(permissionsCandidate);
			const target = typeof value.target === 'string' ? value.target : undefined;

			if (!account || permissions === null) {
				return (null);
			}

			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'updatePermissions',
				account,
				permissions,
				...(target ? { target } : {})
			} satisfies PendingUpdatePermissionsRequest);
		}

		case 'setInfo': {
			const account = typeof value.account === 'string' ? value.account : null;
			const infoCandidate = Reflect.get(value, 'info');
			const info = isObject(infoCandidate) ? infoCandidate : null;

			if (!account || !info) {
				return (null);
			}

			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'setInfo',
				info,
				account
			} satisfies PendingSetInfoRequest);
		}

		case 'createStorageAccount': {
			const name = typeof value.name === 'string' ? value.name : null;
			const description = typeof value.description === 'string' ? value.description : null;
			const metadata = typeof value.metadata === 'string' ? value.metadata : null;
			const permissionsCandidate = Reflect.get(value, 'permissions');
			const permissions = parsePermissionsArray(permissionsCandidate);

			if (!name || !description || !metadata || permissions === null) {
				return (null);
			}

			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'createStorageAccount',
				name,
				description,
				metadata,
				permissions
			} satisfies PendingCreateStorageAccountRequest);
		}

		case 'builderPublish': {
			const summary = isObject(value.summary) ? value.summary : null;

			if (!summary) {
				secureLogger.warn('[PARSE_PENDING] builderPublish missing summary');
				return (null);
			}

			const summaryTransfers = Reflect.get(summary, 'transfers');
			const transfers = Array.isArray(summaryTransfers)
				? summaryTransfers.filter((entry): entry is BuilderTransferSummary =>
					typeof entry === 'object' && entry !== null && typeof Reflect.get(entry, 'amount') === 'string'
				)
				: [];

			const summaryNetworkFee = Reflect.get(summary, 'networkFee');
			const networkFee: BuilderNetworkFeeSummary | null =
				isObject(summaryNetworkFee) && typeof Reflect.get(summaryNetworkFee, 'amount') === 'string'
					? (() => {
						const feeAmount = String(Reflect.get(summaryNetworkFee, 'amount'));
						const feeFieldType: BuilderNetworkFeeSummary['fieldType'] = 'decimalPlaces';

						const decimalPlacesRaw = Reflect.get(summaryNetworkFee, 'decimalPlaces');
						const decimalPlaces =
							typeof decimalPlacesRaw === 'number'
								? decimalPlacesRaw
								: 9;

						const formattedRaw = Reflect.get(summaryNetworkFee, 'formatted');
						const formatted =
							typeof formattedRaw === 'string'
								? formattedRaw
								: feeAmount;

						const tokenRaw = Reflect.get(summaryNetworkFee, 'token');
						const tickerRaw = Reflect.get(summaryNetworkFee, 'ticker');

						return ({
							amount: feeAmount,
							formatted,
							token: typeof tokenRaw === 'string' ? tokenRaw : null,
							decimalPlaces,
							fieldType: feeFieldType,
							ticker: typeof tickerRaw === 'string' ? tickerRaw : 'KTA'
						} satisfies BuilderNetworkFeeSummary);
					})()
					: null;

			const summaryWarnings = Reflect.get(summary, 'warnings');
			const warnings = Array.isArray(summaryWarnings)
				? summaryWarnings.filter((entry): entry is BuilderSummaryWarning =>
					typeof entry === 'object' &&
					entry !== null &&
					isBuilderWarningCode(Reflect.get(entry, 'code')) &&
					typeof Reflect.get(entry, 'message') === 'string'
				)
				: [];

			return ({
				id,
				origin,
				pageUrl,
				createdAt,
				requestType: 'builderPublish',
				operations: parseBuilderOperations(value.operations),
				summary: {
					hasSendOperations: Boolean(summary.hasSendOperations),
					hasReceiveOperations: Boolean(summary.hasReceiveOperations),
					totalOperations:
						typeof summary.totalOperations === 'number' ? summary.totalOperations : 0,
					sendOperations: parseBuilderSendSummary(summary.sendOperations),
					receiveOperations: parseBuilderReceiveSummary(summary.receiveOperations),
					otherOperations: parseBuilderOtherSummary(summary.otherOperations),
					transfers,
					networkFee,
					warnings
				}
			} satisfies PendingBuilderPublishRequest);
		}

		default:
			secureLogger.warn('[PARSE_PENDING] Unknown request type:', requestType);
			return (null);
	}
}

void _parsePendingRequest;

function toTokenAddressString(value: unknown): string | null {
	return (toStringIfPossible(value));
}

function toAdjustMethodName(value: unknown): 'ADD' | 'SUBTRACT' | 'SET' | undefined {
	if (typeof value === 'number' && Number.isFinite(value)) {
		switch (value) {
			case 0:
				return ('ADD');
			case 1:
				return ('SUBTRACT');
			case 2:
				return ('SET');
			default:
				return (undefined);
		}
	}

	if (typeof value === 'string') {
		const trimmed = value.trim();
		if (!trimmed) { return (undefined); }
		const upper = trimmed.toUpperCase();
		if (upper === 'ADD' || upper === '0') { return ('ADD'); }
		if (upper === 'SUBTRACT' || upper === '1') { return ('SUBTRACT'); }
		if (upper === 'SET' || upper === '2') { return ('SET'); }
		const numeric = Number.parseInt(trimmed, 10);
		if (!Number.isNaN(numeric)) { return (toAdjustMethodName(numeric)); }
	}

	return (undefined);
}

function normaliseBigIntString(value: unknown): string {
	if (typeof value === 'bigint') {
		return (value.toString());
	}
	if (typeof value === 'number' && Number.isFinite(value)) {
		return (BigInt(Math.trunc(value)).toString());
	}
	const candidate = toStringIfPossible(value);
	return (candidate ?? '0');
}

const toHexString = (value: bigint): string => `0x${value.toString(16)}`;

function normalisePermissionsFlags(value: unknown): string[] | undefined {
	if (!value) {
		return (undefined);
	}

	if (Array.isArray(value)) {
		return (value
			.map((entry) => toStringIfPossible(entry))
			.filter((entry): entry is string => entry !== null));
	}

	if (isObject(value)) {
		const base = Reflect.get(value, 'base');
		if (isObject(base)) {
			const flags = Reflect.get(base, 'flags');
			if (Array.isArray(flags)) {
				return (flags
					.map((entry) => toStringIfPossible(entry))
					.filter((entry): entry is string => entry !== null));
			}
		}
	}

	return (undefined);
}

const ORIGIN_APPROVAL_MAX_INACTIVITY_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const ORIGIN_PERMISSIONS_FLUSH_INTERVAL_MS = 60_000; // throttle origin permission writes to reduce storage thrash
const ORIGIN_PERMISSIONS_VALIDATION_INTERVAL_MS = 5 * 60_000; // periodically revalidate cached permissions

// Get origin allowlist from environment or use default
const getEnvCandidates = (keys: string[]): (string | undefined)[] => {
	const candidates: (string | undefined)[] = [];
	const metaEnv = Reflect.get(import.meta, 'env');

	if (isObject(metaEnv)) {
		for (const key of keys) {
			const value = Reflect.get(metaEnv, key);
			if (typeof value === 'string' || value === undefined) {
				candidates.push(value);
			}
		}
	}

	if (typeof process !== 'undefined') {
		const processEnv = Reflect.get(process, 'env');
		if (isObject(processEnv)) {
			for (const key of keys) {
				const value = Reflect.get(processEnv, key);
				if (typeof value === 'string' || value === undefined) {
					candidates.push(value);
				}
			}
		}
	}

	return (candidates);
};

const originAllowlistValue = getEnvCandidates(['VITE_APP_ORIGIN_ALLOWLIST', 'APP_ORIGIN_ALLOWLIST']).find(
	(value): value is string => typeof value === 'string' && value.trim().length > 0
);

// Parse origin rules from env or use defaults from origin-policy module
const ORIGIN_RULES: OriginRule[] = parseOriginRules(originAllowlistValue ?? DEFAULT_ORIGIN_ALLOWLIST);

const isStorageArea = (v: unknown): v is chrome.storage.StorageArea => {
	return (typeof v === 'object' && v !== null && 'get' in v && 'set' in v && 'remove' in v);
};

/**
 * Methods that open wallet UI. These are the ones worth limiting tightly: a
 * page cannot be stopped from asking, but it can be stopped from queueing an
 * unbounded pile of prompts for the user to dismiss.
 */
const APPROVAL_TRIGGERING_METHODS = new Set<string>([
	'keeta_requestAccounts',
	'keeta_signMessage',
	'keeta_signBlock',
	'keeta_switchNetwork',
	'keeta_builder_publish',
	'keeta_requestCapabilities',
	'keeta_refreshCapabilities'
]);

// Generous enough for a dApp polling balances and account state, far below
// what a spam loop produces.
const RPC_WINDOW_MS = 60_000;
const RPC_MAX_REQUESTS_PER_WINDOW = 240;
const APPROVAL_MAX_REQUESTS_PER_WINDOW = 12;
const MAX_PENDING_REQUESTS_PER_ORIGIN = 10;

class WalletProviderHandler {
	// These services are pure and dependency-free, so they can be built and run
	// synchronously on the RPC hot path without an Effect runtime around the
	// whole handler.
	private readonly rpcRateLimiter = Effect.runSync(makeSlidingWindowLimiterService({
		windowMs: RPC_WINDOW_MS,
		maxRequests: RPC_MAX_REQUESTS_PER_WINDOW
	}));

	private readonly approvalRateLimiter = Effect.runSync(makeSlidingWindowLimiterService({
		windowMs: RPC_WINDOW_MS,
		maxRequests: APPROVAL_MAX_REQUESTS_PER_WINDOW
	}));

	private readonly pendingRequestLimiter = Effect.runSync(
		makePendingRequestLimiterService(MAX_PENDING_REQUESTS_PER_ORIGIN)
	);

	private readonly approvalsInFlight = new Map<string, Promise<void>>();
	private readonly approvalResultResolvers = new Map<string, ApprovalCompletion>();
	private readonly pendingApprovalDecisions = new Map<string, ApprovalDecision>();
	private readonly requestResultResolvers = new Map<string, RequestCompletion>();
	private readonly pendingRequestDecisions = new Map<string, RequestDecisionRecord>();
	private walletPopupWindowId: number | null = null;
	private walletPopupTabId: number | null = null;

	private readonly balanceCache = new Map<string, Map<string, string>>();
	private readonly allBalancesCache = new Map<string, unknown[]>();
	private readonly capabilitySecretKeyCache = new Map<string, string>();
	private originPermissionsCache: { [key: string]: OriginPermission } | null = null;
	private originPermissionsLoadPromise: Promise<{ [key: string]: OriginPermission }> | null = null;
	private originPermissionsDirty = new Set<string>();
	private originPermissionsFlushTimer: ReturnType<typeof setTimeout> | null = null;
	private originPermissionsFlushPromise: Promise<void> | null = null;
	private lastOriginPermissionsValidation = 0;

	constructor() {
		// Initialize IndexedDB store for dapp requests
		initializePendingDappRequestStore();

		chrome.runtime.onMessage.addListener(
			(
				message: unknown,
				sender: chrome.runtime.MessageSender,
				sendResponse: (response?: BackgroundResponse | ExtensionResponse) => void
			) => {
				// Don't handle session messages - let the session controller handle them
				if (isObject(message) && 'type' in message) {
					const messageType = String(Reflect.get(message, 'type'));
					if (messageType.startsWith('keeta:session:')) {
						return (false); // Let other handlers process session messages
					}
					if (messageType === 'PACK_V4_MEMO' || messageType === 'UNPACK_V4_MEMO') {
						return (false); // Service worker handles V4 messaging helpers
					}
					if (messageType === 'GET_SEED') {
						return (false); // Session controller handles GET_SEED
					}
					if ([
						'CONVERSATION_LIST',
						'MESSAGE_LIST',
						'MESSAGE_MARK_READ',
						'MESSAGE_TOGGLE_HIDDEN',
						'MESSAGE_TOGGLE_PIN',
						'MESSAGE_DELETE',
						'MESSAGE_SYNC',
						'MESSAGE_STORE_OUTGOING'
					].includes(messageType)) {
						return (false); // Service worker handles inbox messaging
					}
				}

				this.handleRuntimeMessage(message, sender, sendResponse).catch((error: unknown) => {
					secureLogger.error('Error handling runtime message:', error);
					// Extract message id for error response
					const rpcMessageId: unknown = isObject(message) ? Reflect.get(message, 'id') : undefined;
					sendResponse({
						id: typeof rpcMessageId === 'number' ? rpcMessageId : 0,
						error: makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Internal error')
					});
				});
				return (true); // Always return true to indicate we will handle the response asynchronously
			}
		);

		chrome.windows?.onRemoved?.addListener((windowId: number) => {
			if (windowId === this.walletPopupWindowId) {
				this.walletPopupWindowId = null;
				this.walletPopupTabId = null;
			}
		});

		chrome.tabs?.onRemoved?.addListener((tabId: number) => {
			if (tabId === this.walletPopupTabId) {
				this.walletPopupTabId = null;
			}
		});
	}

	private async getUserClient(): Promise<UserClientContext> {
		try {
			return (await userClientRegistry.getActiveClient());
		} catch (error) {
			if (isSerializedError(error)) {
				throw (error);
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, error.message));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Wallet is locked'));
		}
	}

	/**
	 * Per-origin rate limiting for the dApp RPC surface.
	 *
	 * Two windows: a broad one so a single page cannot saturate the service
	 * worker, and a much tighter one for methods that open wallet UI. Without
	 * the second, a page could enqueue approval prompts faster than a user can
	 * dismiss them, which is a denial-of-service against the wallet's own UI and
	 * a nudge towards approving something to make it stop.
	 */
	private enforceRpcRateLimit(origin: string, method: string): void {
		if (!Effect.runSync(this.rpcRateLimiter.allowRequest(origin))) {
			secureLogger.warn('RPC rate limit exceeded', { origin, method });
			throw (makeSerializedError(
				KETA_ERROR_CODES.RATE_LIMITED,
				`Too many requests from ${origin}. Please slow down and try again shortly.`
			));
		}

		if (APPROVAL_TRIGGERING_METHODS.has(method) && !Effect.runSync(this.approvalRateLimiter.allowRequest(origin))) {
			secureLogger.warn('Approval-request rate limit exceeded', { origin, method });
			throw (makeSerializedError(
				KETA_ERROR_CODES.RATE_LIMITED,
				`Too many approval requests from ${origin}. Please complete or dismiss the existing prompts first.`
			));
		}
	}

	private async handleRuntimeMessage(
		message: unknown,
		sender: chrome.runtime.MessageSender,
		sendResponse: (response?: BackgroundResponse | ExtensionResponse) => void
	): Promise<void> {
		try {
			if (isRpcRequestMessage(message)) {
				await this.requireTrustedContentSender(sender, message);
				const origin = this.extractSenderOrigin(sender);
				const pageUrl = this.extractSenderPageUrl(sender, message.pageUrl);
				this.ensureOriginIsAllowlisted(origin);
				this.enforceRpcRateLimit(origin, message.method);
				const response = await this.handleRpcRequest(message, origin, pageUrl);

				// Force complete serialization before sending to prevent SDK object leakage
				const serialized = safeSerialize(response, 'RPC response serialization');
				if (!serialized) {
					secureLogger.error('Failed to serialize RPC response');
					sendResponse({
						id: message.id,
						error: makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Response serialization failed')
					});
					return;
				}

				const validation = Schema.decodeUnknownEither(BackgroundResponseSchema)(serialized);
				if (Either.isLeft(validation)) {
					secureLogger.error('Failed to validate serialized RPC response', {
						issues: validation.left
					});
					sendResponse({
						id: message.id,
						error: makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Response serialization validation failed')
					});
					return;
				}
				sendResponse(validation.right);
				return;
			}

			if (isSiteStatusRequestMessage(message)) {
				await this.requireTrustedContentSender(sender, message);
				const origin = this.extractSenderOrigin(sender);
				const response = await this.getSiteStatusResponse(origin);
				sendResponse(response);
				return;
			}

			if (isExtensionControlMessage(message)) {
				await this.requireTrustedExtensionSender(sender);
				const response = await this.handleExtensionRequest(message);
				sendResponse(response);
				return;
			}

			sendResponse();
		} catch (error) {
			const serialized = this.normalizeError(error);
			const messageId: unknown = isObject(message) ? Reflect.get(message, 'id') : undefined;
			if (typeof messageId === 'number') {
				sendResponse({ id: messageId, error: serialized });
				return;
			}

			if (isExtensionControlMessage(message)) {
				sendResponse({ type: 'keeta:error', error: serialized });
				return;
			}

			sendResponse();
		}
	}

	private async handleExtensionRequest(message: ExtensionControlMessage): Promise<ExtensionResponse> {
		if (message.type === 'keeta:getPendingApprovals') {
			const approvals = await this.listPendingOriginApprovals();
			return ({ type: 'keeta:pending-approvals', approvals });
		}

		if (message.type === 'keeta:respondPendingApproval') {
			const approvalId = typeof message.approvalId === 'string' ? message.approvalId.trim() : '';
			const decision = message.decision;

			if (!approvalId || !isApprovalDecisionValue(decision)) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid approval response payload'));
			}

			await this.handleApprovalDecision(approvalId, decision);
			return ({ type: 'keeta:approval-processed', approvalId });
		}

		if (message.type === 'keeta:getPendingRequests') {
			const requests = await this.listPendingDappRequests();
			return ({ type: 'keeta:pending-requests', requests });
		}

		if (message.type === 'keeta:respondPendingRequest') {
			const requestId = typeof message.requestId === 'string' ? message.requestId.trim() : '';
			const decision = message.decision;

			if (!requestId || !isApprovalDecisionValue(decision)) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid request response payload'));
			}

			await this.handleRequestDecision(requestId, decision, message.payload);
			return ({ type: 'keeta:request-processed', requestId });
		}

		if (message.type === 'keeta:listConnectedOrigins') {
			const origins = await this.listConnectedOrigins();
			return ({ type: 'keeta:connected-origins', origins });
		}

		if (message.type === 'keeta:disconnectOrigin') {
			const origin = typeof message.origin === 'string' ? message.origin.trim() : '';
			if (!origin) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid origin to disconnect'));
			}
			await this.disconnectOrigin(origin);
			return ({ type: 'keeta:origin-disconnected', origin });
		}

		return ({ type: 'keeta:pending-approvals', approvals: [] });
	}

	private getEphemeralStorageArea(): chrome.storage.StorageArea {
		const session: unknown = Reflect.get(chrome.storage, 'session');
		if (isStorageArea(session)) {
			return (session);
		}
		return (chrome.storage.local);
	}

	private generateEntropyHex(byteLength: number = 16): string {
		if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
			const buffer = new Uint8Array(byteLength);
			crypto.getRandomValues(buffer);
			return (Array.from(buffer, (value) => value.toString(16).padStart(2, '0')).join(''));
		}

		throw (new Error('Secure random number generation is unavailable'));
	}

	private async getPendingOriginApprovalsMap(): Promise<PendingApprovalMap> {
		try {
			const area = this.getEphemeralStorageArea();
			const result = await area.get([PENDING_APPROVALS_STORAGE_KEY]);
			const payload: unknown = Reflect.get(result, PENDING_APPROVALS_STORAGE_KEY);

			if (isObject(payload)) {
				const entries = Object.entries(payload)
					.map(([key, value]) => {
						const parsed = parsePendingApproval(value);
						if (!parsed) { return (null); }
						const entry: readonly [string, PendingOriginApproval] = [key, parsed];
						return (entry);
					})
					.filter((entry): entry is readonly [string, PendingOriginApproval] => entry !== null);

				return (Object.fromEntries(entries));
			}
		} catch (error) {
			secureLogger.warn('[KeetaWallet] Failed to read pending origin approvals:', error);
		}

		return ({});
	}

	private async savePendingOriginApprovals(map: PendingApprovalMap): Promise<void> {
		try {
			const area = this.getEphemeralStorageArea();
			if (Object.keys(map).length === 0) {
				await area.remove(PENDING_APPROVALS_STORAGE_KEY);
			} else {
				await area.set({ [PENDING_APPROVALS_STORAGE_KEY]: map });
			}
		} catch (error) {
			secureLogger.warn('[KeetaWallet] Failed to persist pending origin approvals:', error);
		}
	}

	private generateApprovalId(): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return (crypto.randomUUID());
		}
		return (`approval-${Date.now().toString(16)}-${this.generateEntropyHex(8)}`);
	}

	private generateRequestId(): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return (crypto.randomUUID());
		}
		return (`request-${Date.now().toString(16)}-${this.generateEntropyHex(8)}`);
	}

	private async addPendingOriginApproval(
		origin: string,
		pageUrl: string | null,
		requestedCapabilities: KeetaCapability[],
		reason: PendingOriginApprovalReason
	): Promise<PendingOriginApproval> {
		const approvals = await this.getPendingOriginApprovalsMap();
		const defaultCapabilities: KeetaCapability[] = ['read', 'transact'];
		const uniqueCapabilities: KeetaCapability[] = Array.from(new Set(requestedCapabilities.length > 0 ? requestedCapabilities : defaultCapabilities));
		const approval: PendingOriginApproval = {
			id: this.generateApprovalId(),
			origin,
			pageUrl,
			createdAt: Date.now(),
			requestedCapabilities: uniqueCapabilities,
			reason
		};
		approvals[approval.id] = approval;
		await this.savePendingOriginApprovals(approvals);
		await this.notifyPendingApprovalsUpdated();
		return (approval);
	}

	private async removePendingOriginApproval(approvalId: string): Promise<void> {
		const approvals = await this.getPendingOriginApprovalsMap();
		if (!approvals[approvalId]) {
			return;
		}

		Reflect.deleteProperty(approvals, approvalId);
		await this.savePendingOriginApprovals(approvals);
		await this.notifyPendingApprovalsUpdated();
	}

	private async listPendingOriginApprovals(): Promise<PendingOriginApproval[]> {
		const approvals = await this.getPendingOriginApprovalsMap();
		const sortedApprovals = Object.values(approvals).sort((a, b) => a.createdAt - b.createdAt);
		return (sortedApprovals);
	}

	private async getPendingOriginApproval(approvalId: string): Promise<PendingOriginApproval | null> {
		const approvals = await this.getPendingOriginApprovalsMap();
		return (approvals[approvalId] ?? null);
	}

	private async addPendingDappRequest(
		origin: string,
		pageUrl: string | null,
		request: PendingRequestInput
	): Promise<PendingDappRequest> {
		// Hard ceiling on how many prompts one origin can have outstanding. The
		// rate limiter bounds arrival rate; this bounds the standing queue, so a
		// slow drip cannot accumulate an unbounded backlog either.
		const outstanding = await this.listPendingDappRequests();
		const forOrigin = outstanding.filter((pending) => (pending.origin === origin)).length;
		// Unwrap via Either so the original SerializedKeetaError reaches the dApp,
		// rather than the FiberFailure that runSync would throw around it.
		const limitCheck = Effect.runSync(Effect.either(this.pendingRequestLimiter.checkLimit(origin, forOrigin)));
		if (Either.isLeft(limitCheck)) {
			secureLogger.warn('Pending request limit exceeded', { origin, outstanding: forOrigin });
			throw (limitCheck.left);
		}

		const baseRequest = {
			id: this.generateRequestId(),
			origin,
			pageUrl,
			createdAt: Date.now()
		};

		let created: PendingDappRequest;

		switch (request.requestType) {
			case 'transaction':
				created = {
					...baseRequest,
					requestType: 'transaction',
					transaction: request.transaction,
					...(request.risk ? { risk: request.risk } : {})
				} satisfies PendingTransactionRequest;
				break;
			case 'signMessage':
				created = {
					...baseRequest,
					requestType: 'signMessage',
					message: request.message
				} satisfies PendingSignMessageRequest;
				break;
			case 'signBlock':
				created = {
					...baseRequest,
					requestType: 'signBlock',
					message: request.message,
					blockData: request.blockData,
					...(request.truncated === undefined ? {} : { truncated: request.truncated })
				} satisfies PendingSignBlockRequest;
				break;
			case 'sendTokens':
				created = {
					...baseRequest,
					requestType: 'sendTokens',
					recipient: request.recipient,
					amount: request.amount,
					token: request.token
				} satisfies PendingSendTokensRequest;
				break;
			case 'receiveTokens':
				created = {
					...baseRequest,
					requestType: 'receiveTokens',
					sender: request.sender,
					amount: request.amount,
					token: request.token
				} satisfies PendingReceiveTokensRequest;
				break;
			case 'createToken':
				created = {
					...baseRequest,
					requestType: 'createToken',
					name: request.name,
					ticker: request.ticker,
					decimalPlaces: request.decimalPlaces,
					initialSupply: request.initialSupply,
					accessMode: request.accessMode
				} satisfies PendingCreateTokenRequest;
				break;
			case 'modifyTokenSupply':
				created = {
					...baseRequest,
					requestType: 'modifyTokenSupply',
					tokenAddress: request.tokenAddress,
					amount: request.amount,
					operation: request.operation
				} satisfies PendingModifyTokenSupplyRequest;
				break;
			case 'modifyTokenBalance':
				created = {
					...baseRequest,
					requestType: 'modifyTokenBalance',
					account: request.account,
					amount: request.amount,
					tokenAddress: request.tokenAddress
				} satisfies PendingModifyTokenBalanceRequest;
				break;
			case 'updatePermissions':
				created = {
					...baseRequest,
					requestType: 'updatePermissions',
					account: request.account,
					permissions: request.permissions,
					...(request.target ? { target: request.target } : {})
				} satisfies PendingUpdatePermissionsRequest;
				break;
			case 'setInfo':
				created = {
					...baseRequest,
					requestType: 'setInfo',
					info: request.info,
					account: request.account
				} satisfies PendingSetInfoRequest;
				break;
			case 'createStorageAccount':
				created = {
					...baseRequest,
					requestType: 'createStorageAccount',
					name: request.name,
					description: request.description,
					metadata: request.metadata,
					permissions: request.permissions
				} satisfies PendingCreateStorageAccountRequest;
				break;
			case 'switchNetwork':
				created = {
					...baseRequest,
					requestType: 'switchNetwork',
					network: request.network,
					chainId: request.chainId
				} satisfies PendingSwitchNetworkRequest;
				break;
			case 'builderPublish':
				created = {
					...baseRequest,
					requestType: 'builderPublish',
					operations: request.operations,
					summary: request.summary
				};
				break;
			default:
				throw (new Error(`Unsupported pending request type: ${String(Reflect.get(request, 'requestType'))}`));
		}

		await persistPendingDappRequest(created);
		await this.notifyPendingRequestsUpdated();
		return (created);
	}

	private async removePendingDappRequest(requestId: string): Promise<void> {
		await removePendingDappRequestFromStore(requestId);
		await this.notifyPendingRequestsUpdated();
	}

	private async listPendingDappRequests(): Promise<PendingDappRequest[]> {
		return (await fetchPendingDappRequests());
	}

	private async getPendingDappRequest(requestId: string): Promise<PendingDappRequest | null> {
		return (await fetchPendingDappRequest(requestId));
	}

	private async waitForApprovalDecision(approvalId: string): Promise<void> {
		const earlyDecision = this.pendingApprovalDecisions.get(approvalId);

		if (earlyDecision) {
			this.pendingApprovalDecisions.delete(approvalId);
			if (earlyDecision === 'approve') {
				return;
			}
			throw (makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'User rejected the request'));
		}

		await new Promise<void>((resolve, reject) => {
			const timeoutId = setTimeout(() => {
				this.approvalResultResolvers.delete(approvalId);
				this.pendingApprovalDecisions.delete(approvalId);
				const timeoutError = makeSerializedError(
					KETA_ERROR_CODES.USER_REJECTED_REQUEST,
					'Approval timed out'
				);
				reject(new Error(timeoutError.message));
				void this.removePendingOriginApproval(approvalId);
			}, APPROVAL_TIMEOUT_MS);

			const completion: ApprovalCompletion = {
				resolve: () => {
					clearTimeout(timeoutId);
					this.approvalResultResolvers.delete(approvalId);
					this.pendingApprovalDecisions.delete(approvalId);
					resolve();
				},
				reject: (error) => {
					clearTimeout(timeoutId);
					this.approvalResultResolvers.delete(approvalId);
					this.pendingApprovalDecisions.delete(approvalId);
					const errorMessage: unknown = isObject(error) ? Reflect.get(error, 'message') : undefined;
					reject(error instanceof Error ? error : new Error(typeof errorMessage === 'string' ? errorMessage : 'Unknown error'));
				}
			};

			this.approvalResultResolvers.set(approvalId, completion);
		});
	}

	private async waitForRequestCompletion(requestId: string): Promise<string> {
		const earlyDecision = this.pendingRequestDecisions.get(requestId);
		if (earlyDecision) {
			this.pendingRequestDecisions.delete(requestId);
			if (earlyDecision.decision === 'approve') {
				if (earlyDecision.error) {
					throw (earlyDecision.error);
				}
				const result = typeof earlyDecision.result === 'string' ? earlyDecision.result : null;
				if (result) {
					return (result);
				}
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid approval response payload'));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'User rejected the request'));
		}

		return (await new Promise<string>((resolve, reject) => {
			const timeoutId = setTimeout(() => {
				this.requestResultResolvers.delete(requestId);
				this.pendingRequestDecisions.delete(requestId);
				const timeoutError = makeSerializedError(
					KETA_ERROR_CODES.USER_REJECTED_REQUEST,
					'Approval timed out'
				);
				reject(new Error(timeoutError.message));
				void this.removePendingDappRequest(requestId);
			}, APPROVAL_TIMEOUT_MS);

			const completion: RequestCompletion = {
				resolve: (result) => {
					clearTimeout(timeoutId);
					this.requestResultResolvers.delete(requestId);
					this.pendingRequestDecisions.delete(requestId);
					let coerced: string;

					if (typeof result === 'string') {
						coerced = result;
					} else if (typeof result === 'number' || typeof result === 'boolean') {
						coerced = String(result);
					} else if (typeof result === 'bigint') {
						coerced = result.toString();
					} else if (result === null || result === undefined) {
						coerced = '';
					} else {
						// For non-primitive results, fall back to JSON serialization
						try {
							coerced = JSON.stringify(result);
						} catch {
							coerced = '';
						}
					}

					resolve(coerced);
				},
				reject: (error) => {
					clearTimeout(timeoutId);
					this.requestResultResolvers.delete(requestId);
					this.pendingRequestDecisions.delete(requestId);
					const errorMessage: unknown = isObject(error) ? Reflect.get(error, 'message') : undefined;
					reject(error instanceof Error ? error : new Error(typeof errorMessage === 'string' ? errorMessage : 'Unknown error'));
				}
			};

			this.requestResultResolvers.set(requestId, completion);
		}));
	}

	private async buildBuilderPendingRequestPayload(
		operations: { [key: string]: unknown }[]
	): Promise<{
		operations: PendingBuilderPublishRequest['operations'];
		summary: PendingBuilderPublishRequest['summary'];
	}> {
		const validatedResult = Schema.decodeUnknownEither(BuilderOperationsSchema)(operations);
		if (Either.isLeft(validatedResult)) {
			const error = new Error(`Invalid builder operations payload: ${JSON.stringify(validatedResult.left)}`);
			Object.defineProperty(error, 'code', {
				value: KETA_ERROR_CODES.UNKNOWN_ERROR,
				enumerable: true
			});
			throw (error);
		}

		const validated = validatedResult.right;
		const normalisedOperations = parseBuilderOperations(validated);
		const warnings: BuilderSummaryWarning[] = [];

		const sendSummary = parseBuilderSendSummary(validated);
		const receiveSummary = parseBuilderReceiveSummary(validated);
		const otherSummary = parseBuilderOtherSummary(validated);

		const metadataCache = new Map<string, BuilderTokenMetadata | null>();
		const ensureTokenMetadata = async (
			tokenAddress: string | undefined,
			existing: BuilderTokenMetadata | null | undefined
		): Promise<BuilderTokenMetadata | null> => {
			if (!tokenAddress) {
				return (existing ?? null);
			}

			if (metadataCache.has(tokenAddress)) {
				return (metadataCache.get(tokenAddress) ?? null);
			}

			const metadata = existing ?? (await this.getKeetaTokenMetadata(tokenAddress));
			if (!metadata) {
				addBuilderWarning(warnings, {
					code: 'TOKEN_METADATA_MISSING',
					message: 'Token metadata is missing. Amount formatting may be imprecise.',
					token: tokenAddress
				});
			}

			metadataCache.set(tokenAddress, metadata ?? null);
			return (metadata ?? null);
		};

		const sendOperations = await Promise.all(
			sendSummary.map(async (entry) => ({
				...entry,
				tokenMetadata: await ensureTokenMetadata(entry.token, entry.tokenMetadata)
			}))
		);

		const receiveOperations = await Promise.all(
			receiveSummary.map(async (entry) => ({
				...entry,
				tokenMetadata: await ensureTokenMetadata(entry.token, entry.tokenMetadata)
			}))
		);

		const transfers: BuilderTransferSummary[] = [];
		sendOperations.forEach((entry) => {
			transfers.push({
				id: transfers.length,
				type: 'send',
				amount: entry.amount,
				token: entry.token,
				from: null,
				to: entry.to,
				tokenMetadata: entry.tokenMetadata
			});
		});

		receiveOperations.forEach((entry) => {
			transfers.push({
				id: transfers.length,
				type: 'receive',
				amount: entry.amount,
				token: entry.token,
				from: entry.from,
				to: entry.to ?? null,
				tokenMetadata: entry.tokenMetadata
			});
		});

		for (const operation of validated) {
			if (!isSupportedBuilderOperationType(operation.type)) {
				addBuilderWarning(warnings, {
					code: 'UNSUPPORTED_OPERATION',
					message: `Operation "${operation.type}" may not be fully supported by the wallet UI.`
				});
			}
		}

		const networkFee = await this.estimateBuilderNetworkFee([...validated], warnings);

		return ({
			operations: normalisedOperations,
			summary: {
				hasSendOperations: sendOperations.length > 0,
				hasReceiveOperations: receiveOperations.length > 0,
				totalOperations: normalisedOperations.length,
				sendOperations,
				receiveOperations,
				otherOperations: otherSummary,
				transfers,
				networkFee,
				warnings
			}
		});
	}

	private async estimateBuilderNetworkFee(
		operations: { [key: string]: unknown }[],
		warnings: BuilderSummaryWarning[]
	): Promise<BuilderNetworkFeeSummary | null> {
		const { network } = await this.getUserClient();

		const computeAndCache = async (): Promise<BuilderNetworkFeeSummary | null> => {
			try {
				tokenDebug('[TOKEN_DEBUG] estimateBuilderNetworkFee: Called', {
					operationCount: operations.length,
					operations: operations.map((op) => {
						if (!op || typeof op !== 'object') {
							return ({ type: 'invalid', algorithm: 'invalid' });
						}
						const typedOp = op;
						return ({
							type: typedOp.type,
							algorithm: typedOp.algorithm,
							hasType: 'type' in typedOp,
							hasAlgorithm: 'algorithm' in typedOp,
							keys: Object.keys(typedOp)
						});
					})
				});

				tokenDebug('[TOKEN_DEBUG] estimateBuilderNetworkFee: Preparing builder for fee estimation (no block computation)', {
					operationCount: operations.length
				});

				const { client, builder } = await this.prepareBuilderExecution(operations, {
					computeBlocksAfterGenerateIdentifier: false // Don't compute blocks - quoteBuilderFee will handle it
				});
				const fee = await quoteBuilderFee(client, builder);

				const tokenAddress = toTokenAddressString(client.baseToken);
				let decimalPlaces = 9;
				const fieldType = 'decimalPlaces';
				let ticker = 'KTA';

				if (tokenAddress) {
					const metadata = await this.getKeetaTokenMetadata(tokenAddress);
					if (metadata) {
						decimalPlaces = typeof metadata.decimalPlaces === 'number' ? metadata.decimalPlaces : decimalPlaces;
						ticker = metadata.ticker || ticker;
					} else {
						addBuilderWarning(warnings, {
							code: 'TOKEN_METADATA_MISSING',
							message: 'Failed to load base token metadata for network fee display.',
							token: tokenAddress
						});
					}
				}

				const formatted = formatTokenAmountWithCommas(fee, decimalPlaces);

				const summary = {
					amount: fee.toString(),
					formatted,
					token: tokenAddress ?? null,
					decimalPlaces,
					fieldType,
					ticker
				} satisfies BuilderNetworkFeeSummary;

				await runBackgroundEffect(
					provideNetworkFeeCache(setCachedNetworkFeeEffect(network, summary))
				).catch((error: unknown) => {
					secureLogger.warn('networkFeeCache.writeFailed', error);
				});
				void sendRuntimeMessage({
					type: 'NETWORK_FEE_UPDATED',
					payload: { network }
				}).catch(() => { });
				return (summary);
			} catch (error) {
				addBuilderWarning(warnings, {
					code: 'FEE_ESTIMATION_FAILED',
					message:
						error instanceof Error ? error.message : 'Failed to estimate network fee for this builder request.'
				});
				await runBackgroundEffect(
					provideNetworkFeeCache(invalidateCachedNetworkFeeEffect(network))
				).catch((error: unknown) => {
					secureLogger.warn('networkFeeCache.invalidateFailed', error);
				});
				void sendRuntimeMessage({
					type: 'NETWORK_FEE_INVALIDATED',
					payload: { network }
				}).catch(() => { });
				return (null);
			}
		};

		let cached: BuilderNetworkFeeSummary | null = null;
		try {
			cached = await runBackgroundEffect(
				provideNetworkFeeCache(getCachedNetworkFeeEffect(network))
			);
		} catch (error) {
			secureLogger.warn('networkFeeCache.readFailed', error);
			cached = null;
		}
		if (cached) {
			void computeAndCache().catch(() => { });
			return (cached);
		}

		return (await computeAndCache());
	}

	private async queueBuilderApprovalRequest(
		operations: { [key: string]: unknown }[],
		origin: string,
		pageUrl: string | null,
		payload?: {
			operations: PendingBuilderPublishRequest['operations'];
			summary: PendingBuilderPublishRequest['summary'];
		}
	): Promise<string> {
		const requestPayload = payload ?? await this.buildBuilderPendingRequestPayload(operations);

		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'builderPublish',
			...requestPayload
		});

		const lockedState = await this.getWalletLockedState();
		await this.openWalletWindow(lockedState === true);
		await this.waitForRequestCompletion(request.id);
		return (request.id);
	}

	private async queueNetworkSwitchRequest(
		origin: string,
		pageUrl: string | null,
		network: KeetaNetworkName
	): Promise<void> {
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'switchNetwork',
			network,
			chainId: this.buildNetworkInfo(network).chainId
		});

		const lockedState = await this.getWalletLockedState();
		await this.openWalletWindow(lockedState === true);
		await this.waitForRequestCompletion(request.id);
	}

	private async prepareBuilderExecution(
		operations: { [key: string]: unknown }[],
		options?: { computeBlocksAfterGenerateIdentifier?: boolean }
	): Promise<{
		client: UserClientInstance;
		builder: BuilderInstance;
		generatedAccount: AccountReferenceData | null;
	}> {
		const shouldComputeAfterGenerate = options?.computeBlocksAfterGenerateIdentifier ?? false;
		const { client } = await this.getUserClient();
		const builder = client.initBuilder();
		const signerAccount = client.signer ?? undefined;
		const userAccountStr = toAccountString(client.account);

		// SAFEGUARD: If token generation is detected in operations, ALWAYS compute blocks
		// This is critical for operations like modifyTokenSupply that need the generated token account
		const hasTokenGenerationInOps = operations.some((op) => {
			if (!op || typeof op !== 'object') { return (false); }
			const typedOp = op;
			const opType = typedOp.type;
			const algorithm = typedOp.algorithm;
			const isGenerateIdentifier = opType === 'generateIdentifier';
			const isTokenAlgorithm = typeof algorithm === 'string' && algorithm.toUpperCase() === 'TOKEN';
			const result = isGenerateIdentifier && isTokenAlgorithm;

			if (isGenerateIdentifier) {
				tokenDebug('[TOKEN_DEBUG] prepareBuilderExecution: Checking for token generation', {
					opType,
					algorithm,
					algorithmType: typeof algorithm,
					isGenerateIdentifier,
					isTokenAlgorithm,
					result
				});
			}

			return (result);
		});

		// ADDITIONAL SAFEGUARD: If we see generateIdentifier followed by modifyTokenSupply or setInfo,
		// we MUST compute blocks after generation (even if algorithm isn't explicitly TOKEN)
		// This handles edge cases where the algorithm might not be set correctly
		let hasGenerateIdentifierWithSubsequentOps = false;
		for (let i = 0; i < operations.length; i++) {
			const op = operations[i];
			if (op && typeof op === 'object' && (op).type === 'generateIdentifier') {
				// Check if there are any operations after this that need the generated account
				const subsequentOps = operations.slice(i + 1);
				const hasModifyTokenSupply = subsequentOps.some((subOp) =>
					subOp && typeof subOp === 'object' && (subOp).type === 'modifyTokenSupply'
				);
				const hasSetInfo = subsequentOps.some((subOp) =>
					subOp && typeof subOp === 'object' && (subOp).type === 'setInfo'
				);

				if (hasModifyTokenSupply || hasSetInfo) {
					hasGenerateIdentifierWithSubsequentOps = true;
					tokenDebug('[TOKEN_DEBUG] prepareBuilderExecution: Found generateIdentifier followed by operations that need account', {
						hasModifyTokenSupply,
						hasSetInfo,
						operationIndex: i,
						totalOperations: operations.length
					});
					break;
				}
			}
		}

		// ULTRA-SAFE CHECK: If generateIdentifier exists at all and there are multiple operations,
		// assume we need to compute blocks (this catches edge cases where algorithm field is missing)
		const hasGenerateIdentifier = operations.some((op) =>
			op && typeof op === 'object' && (op).type === 'generateIdentifier'
		);
		const hasMultipleOperations = operations.length > 1;
		const shouldForceComputeForMultipleOps = hasGenerateIdentifier && hasMultipleOperations;

		if (shouldForceComputeForMultipleOps && !hasTokenGenerationInOps && !hasGenerateIdentifierWithSubsequentOps) {
			tokenDebug('[TOKEN_DEBUG] prepareBuilderExecution: generateIdentifier with multiple operations detected - forcing block computation', {
				hasGenerateIdentifier,
				hasMultipleOperations,
				operationCount: operations.length
			});
		}

		// Force compute blocks if token generation is detected OR if generateIdentifier is followed by operations that need it
		// OR if generateIdentifier exists with multiple operations (ultra-safe fallback)
		const finalShouldComputeAfterGenerate = shouldComputeAfterGenerate || hasTokenGenerationInOps || hasGenerateIdentifierWithSubsequentOps || shouldForceComputeForMultipleOps;

		if ((hasTokenGenerationInOps || hasGenerateIdentifierWithSubsequentOps || shouldForceComputeForMultipleOps) && !shouldComputeAfterGenerate) {
			tokenDebug('[TOKEN_DEBUG] prepareBuilderExecution: Token generation detected but computeBlocksAfterGenerateIdentifier was false. Forcing to true.', {
				hasTokenGenerationInOps,
				hasGenerateIdentifierWithSubsequentOps,
				shouldForceComputeForMultipleOps,
				shouldComputeAfterGenerate,
				finalShouldComputeAfterGenerate
			});
		}

		tokenDebug('[TOKEN_DEBUG] prepareBuilderExecution: Client account details', {
			hasClientAccount: !!client.account,
			clientAccountType: typeof client.account,
			isAccountInstance: KeetaNet.lib.Account.isInstance?.(client.account),
			userAccountStr,
			shouldComputeAfterGenerate,
			finalShouldComputeAfterGenerate,
			hasTokenGenerationInOps,
			hasGenerateIdentifierWithSubsequentOps,
			shouldForceComputeForMultipleOps,
			hasOptions: !!options,
			computeBlocksAfterGenerateIdentifier: options?.computeBlocksAfterGenerateIdentifier,
			optionsType: typeof options,
			optionsKeys: options ? Object.keys(options) : [],
			optionsValue: options
		});

		tokenDebug('[TOKEN_DEBUG] prepareBuilderExecution: Starting', {
			operationCount: operations.length,
			userAccount: userAccountStr,
			operations: operations.map((op) => {
				const type: unknown = isObject(op) ? Reflect.get(op, 'type') : undefined;
				const algorithm: unknown = isObject(op) ? Reflect.get(op, 'algorithm') : undefined;
				const options: unknown = isObject(op) ? Reflect.get(op, 'options') : undefined;
				const optionsAccount: unknown = isObject(options) ? Reflect.get(options, 'account') : undefined;
				return ({
					type,
					algorithm,
					hasOptions: !!options,
					optionsAccount
				});
			})
		});

		builder.updateAccounts({
			account: client.account,
			...(signerAccount ? { signer: signerAccount } : {})
		});

		let generatedAccount: AccountReferenceData | null = null;
		let tokenGenerationDetected = false;
		let currentAccountContext: AccountInstance | null = null;

		for (let i = 0; i < operations.length; i++) {
			const rawOperation = operations[i];
			if (!isObject(rawOperation) || typeof rawOperation.type !== 'string') {
				continue;
			}

			const operation = rawOperation;

			tokenDebug(`[TOKEN_DEBUG] prepareBuilderExecution: Processing operation ${i + 1}/${operations.length}`, {
				type: operation.type,
				hasGeneratedAccount: !!generatedAccount,
				generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null,
				tokenGenerationDetected
			});

			switch (operation.type) {
				case 'generateIdentifier': {
					const algorithm = typeof operation.algorithm === 'string' ? operation.algorithm.toUpperCase() : '';
					tokenDebug('[TOKEN_DEBUG] generateIdentifier: Processing', { algorithm });

					if (algorithm === 'STORAGE') {
						try {
							tokenDebug('[TOKEN_DEBUG] generateIdentifier: Generating STORAGE account');
							const pending = builder.generateIdentifier(KeetaNet.lib.Account.AccountKeyAlgorithm.STORAGE);

							// NOTE: We cannot access pending.account until blocks are computed
							// Store a placeholder - account will be extracted after computeBuilderBlocks
							// The pending object itself can be used as a reference in subsequent operations
							generatedAccount = {
								publicKeyString: '_PENDING_STORAGE_',
								_serialized: true
							};
							tokenDebug('[TOKEN_DEBUG] generateIdentifier: Storage account generation initiated (account will be available after blocks computed)', {
								hasPending: !!pending
							});
						} catch (error) {
							tokenDebug('[TOKEN_DEBUG] generateIdentifier: Storage generation failed', {
								error,
								errorMessage: error instanceof Error ? error.message : String(error),
								errorStack: error instanceof Error ? error.stack : undefined
							});
							throw (makeSerializedError(
								KETA_ERROR_CODES.UNKNOWN_ERROR,
								error instanceof Error ? error.message : 'Failed to generate storage account identifier'
							));
						}
					} else if (algorithm === 'TOKEN') {
						try {
							tokenDebug('[TOKEN_DEBUG] generateIdentifier: Generating TOKEN account');
							const pending = builder.generateIdentifier(KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN);

							// CRITICAL: If we're computing blocks (not publishing), compute blocks immediately after generating identifier
							// This is required to "seal" the token identifier and make pending.account available
							// According to Keeta docs: generateIdentifier → computeBuilderBlocks → modifyTokenSupply → setInfo
							if (finalShouldComputeAfterGenerate) {
								tokenDebug('[TOKEN_DEBUG] generateIdentifier: Computing blocks immediately after TOKEN generation');
								try {
									await builder.computeBlocks();
									tokenDebug('[TOKEN_DEBUG] generateIdentifier: ✅ Blocks computed for TOKEN');
								} catch (computeError) {
									tokenDebug('[TOKEN_DEBUG] generateIdentifier: ❌ Failed to compute blocks for TOKEN', {
										error: computeError,
										errorMessage: computeError instanceof Error ? computeError.message : String(computeError),
										errorStack: computeError instanceof Error ? computeError.stack : undefined
									});
									throw (makeSerializedError(
										KETA_ERROR_CODES.UNKNOWN_ERROR,
										`Failed to compute blocks for token account: ${computeError instanceof Error ? computeError.message : 'Unknown error'}`
									));
								}
							}

							// After computing blocks (if we did), pending.account should now be available
							// Extract the account string
							// According to Keeta docs: token.account.publicKeyString.get() after computeBuilderBlocks
							let accountCandidate: string | null = null;

							tokenDebug('[TOKEN_DEBUG] generateIdentifier: Attempting to extract account', {
								shouldComputeAfterGenerate: finalShouldComputeAfterGenerate,
								hasPending: !!pending,
								pendingType: typeof pending,
								pendingKeys: pending && typeof pending === 'object' ? Object.keys(pending) : [],
								hasAccountProperty: pending && typeof pending === 'object' && 'account' in pending,
								// Try to see if pending itself is an account-like object
								hasPublicKeyString: pending && typeof pending === 'object' && 'publicKeyString' in pending
							});

							// Try multiple approaches to extract the account
							try {
								// Approach 1: pending.account (standard way)
								if (finalShouldComputeAfterGenerate && isObject(pending) && 'account' in pending) {
									const pendingAccount = Reflect.get(pending, 'account');

									tokenDebug('[TOKEN_DEBUG] generateIdentifier: pendingAccount details', {
										hasPendingAccount: !!pendingAccount,
										pendingAccountType: typeof pendingAccount,
										isAccountInstance: isObject(pendingAccount) && KeetaNet.lib.Account.isInstance?.(pendingAccount),
										pendingAccountKeys: isObject(pendingAccount) ? Object.keys(pendingAccount) : []
									});

									if (pendingAccount) {
										// Try multiple methods to extract the account string
										// 1. If it's an AccountInstance, use publicKeyString.get()
										if (isObject(pendingAccount) && KeetaNet.lib.Account.isInstance?.(pendingAccount)) {
											try {
												const accountInstance = pendingAccount;
												const publicKeyString: unknown = Reflect.get(accountInstance, 'publicKeyString');

												tokenDebug('[TOKEN_DEBUG] generateIdentifier: AccountInstance details', {
													hasPublicKeyString: !!publicKeyString,
													publicKeyStringType: typeof publicKeyString,
													hasGetMethod: isObject(publicKeyString) && typeof Reflect.get(publicKeyString, 'get') === 'function'
												});

												if (isObject(publicKeyString)) {
													const getFn: unknown = Reflect.get(publicKeyString, 'get');
													if (typeof getFn === 'function') {
														const result: unknown = getFn.call(publicKeyString);
														if (typeof result === 'string') {
															accountCandidate = result;
															tokenDebug('[TOKEN_DEBUG] generateIdentifier: Extracted via publicKeyString.get()', {
																account: accountCandidate
															});
														}
													}
												} else if (typeof publicKeyString === 'string') {
													accountCandidate = publicKeyString;
													tokenDebug('[TOKEN_DEBUG] generateIdentifier: Extracted via publicKeyString (string)', {
														account: accountCandidate
													});
												}

												if (!accountCandidate) {
													accountCandidate = toAccountString(accountInstance);
													tokenDebug('[TOKEN_DEBUG] generateIdentifier: Extracted via toAccountString', {
														account: accountCandidate
													});
												}
											} catch (instanceError) {
												tokenDebug('[TOKEN_DEBUG] generateIdentifier: Failed to extract from AccountInstance', {
													error: instanceError,
													errorMessage: instanceError instanceof Error ? instanceError.message : String(instanceError)
												});
												// Fall back to toAccountString
												accountCandidate = toAccountString(pendingAccount);
											}
										} else {
											// Try toAccountString for other types
											accountCandidate = toAccountString(pendingAccount);
											tokenDebug('[TOKEN_DEBUG] generateIdentifier: Extracted via toAccountString (non-AccountInstance)', {
												account: accountCandidate
											});
										}
									}
								}

								// Approach 2: If pending itself has publicKeyString (maybe pending IS the account)
								if (!accountCandidate && isObject(pending) && 'publicKeyString' in pending) {
									tokenDebug('[TOKEN_DEBUG] generateIdentifier: Trying pending.publicKeyString directly');
									const pendingPublicKey: unknown = Reflect.get(pending, 'publicKeyString');
									if (isObject(pendingPublicKey)) {
										const getFn: unknown = Reflect.get(pendingPublicKey, 'get');
										if (typeof getFn === 'function') {
											const result: unknown = getFn.call(pendingPublicKey);
											if (typeof result === 'string') {
												accountCandidate = result;
												tokenDebug('[TOKEN_DEBUG] generateIdentifier: Extracted via pending.publicKeyString.get()', {
													account: accountCandidate
												});
											}
										}
									} else if (typeof pendingPublicKey === 'string') {
										accountCandidate = pendingPublicKey;
										tokenDebug('[TOKEN_DEBUG] generateIdentifier: Extracted via pending.publicKeyString (string)', {
											account: accountCandidate
										});
									}
								}

								// Approach 3: Try toAccountString on pending itself
								if (!accountCandidate && pending) {
									accountCandidate = toAccountString(pending);
									if (accountCandidate) {
										tokenDebug('[TOKEN_DEBUG] generateIdentifier: Extracted via toAccountString(pending)', {
											account: accountCandidate
										});
									}
								}

								if (accountCandidate) {
									tokenDebug('[TOKEN_DEBUG] generateIdentifier: ✅ Successfully extracted account after computing blocks', {
										account: accountCandidate
									});
								} else {
									tokenDebug('[TOKEN_DEBUG] generateIdentifier: All extraction methods failed - account not available');
								}
							} catch (extractError) {
								tokenDebug('[TOKEN_DEBUG] generateIdentifier: Error extracting account after computing blocks', {
									error: extractError,
									errorMessage: extractError instanceof Error ? extractError.message : String(extractError),
									errorStack: extractError instanceof Error ? extractError.stack : undefined
								});
							}

							// If we still don't have the account, try to get it from the builder's computed blocks
							if (!accountCandidate && finalShouldComputeAfterGenerate) {
								try {
									// After computeBuilderBlocks, the pending account should be available
									// Try accessing it again with different methods
									if (isObject(pending)) {
										// Try accessing account property directly
										const pendingAccount: unknown = Reflect.get(pending, 'account');
										if (pendingAccount) {
											// Try as AccountInstance first
											if (isAccountInstance(pendingAccount)) {
												const accountInstance = pendingAccount;
												const publicKeyString: unknown = Reflect.get(accountInstance, 'publicKeyString');
												if (isObject(publicKeyString)) {
													const getFn: unknown = Reflect.get(publicKeyString, 'get');
													if (typeof getFn === 'function') {
														accountCandidate = String(getFn.call(publicKeyString));
													}
												}
											}

											// If still no account, try toAccountString.
											// eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- an empty string must also fall through to toAccountString
											if (!accountCandidate) {
												accountCandidate = toAccountString(pendingAccount);
											}

											if (accountCandidate) {
												tokenDebug('[TOKEN_DEBUG] generateIdentifier: Extracted account from pending object (retry)', {
													account: accountCandidate
												});
											}
										}
									}
								} catch (retryError) {
									tokenDebug('[TOKEN_DEBUG] generateIdentifier: Retry extraction failed', {
										error: retryError
									});
								}
							}

							if (accountCandidate) {
								generatedAccount = { publicKeyString: accountCandidate, _serialized: true };
								tokenGenerationDetected = true;
								tokenDebug('[TOKEN_DEBUG] generateIdentifier: ✅ TOKEN account generated', {
									tokenAccount: accountCandidate,
									userAccount: userAccountStr,
									accountsMatch: accountCandidate === userAccountStr,
									blocksComputed: finalShouldComputeAfterGenerate
								});
							} else {
								// If we didn't compute blocks, we can't extract the account yet
								// Store a placeholder - account will be extracted after computeBuilderBlocks
								generatedAccount = {
									publicKeyString: '_PENDING_TOKEN_',
									_serialized: true
								};
								tokenGenerationDetected = true;
								tokenDebug('[TOKEN_DEBUG] generateIdentifier: ✅ TOKEN account generation initiated (account will be available after blocks computed)', {
									hasPending: !!pending,
									userAccount: userAccountStr,
									blocksComputed: finalShouldComputeAfterGenerate
								});
							}
						} catch (error) {
							tokenDebug('[TOKEN_DEBUG] generateIdentifier: TOKEN generation failed', {
								error,
								errorMessage: error instanceof Error ? error.message : String(error),
								errorStack: error instanceof Error ? error.stack : undefined
							});
							throw (makeSerializedError(
								KETA_ERROR_CODES.UNKNOWN_ERROR,
								error instanceof Error ? error.message : 'Failed to generate token account identifier'
							));
						}
					}
					break;
				}

				// CRITICAL: Allow dapps to override execution context for subsequent operations
				// This is required for sending FROM a token account (not user account)
				case 'updateAccounts': {
					const overrideAccount: unknown = Reflect.get(operation, 'account');
					const overrideSigner: unknown = Reflect.get(operation, 'signer');

					tokenDebug('[TOKEN_DEBUG] updateAccounts: Processing context override', {
						overrideAccount: typeof overrideAccount === 'string' ? overrideAccount : null,
						overrideSigner: typeof overrideSigner === 'string' ? overrideSigner : null
					});

					const accountInstance = typeof overrideAccount === 'string'
						? (() => {
							try {
								return (KeetaNet.lib.Account.fromPublicKeyString(overrideAccount));
							} catch {
								return (null);
							}
						})()
						: null;

					// Note: We use the user's signerAccount (from client.signer) as the signer
					// since the dapp is authorizing the transaction on behalf of the token account

					if (accountInstance) {
						// The signer is the user's keyed account (client.signer) which has the correct type
						// We use it directly to avoid type assertion issues
						builder.updateAccounts({
							account: accountInstance,
							...(signerAccount ? { signer: signerAccount } : {})
						});
						currentAccountContext = accountInstance;
						tokenDebug('[TOKEN_DEBUG] updateAccounts: ✅ Context updated', {
							account: overrideAccount,
							signer: overrideSigner
						});
					} else {
						tokenDebug('[TOKEN_DEBUG] updateAccounts: ⚠️ Invalid account, skipping');
					}
					break;
				}

				case 'setInfo': {
					const operationOptions: unknown = Reflect.get(operation, 'options');
					const operationInfo: unknown = Reflect.get(operation, 'info');
					tokenDebug('[TOKEN_DEBUG] setInfo: Processing setInfo operation', {
						hasOptions: !!operationOptions,
						optionsType: typeof operationOptions,
						optionsAccount: isObject(operationOptions) ? Reflect.get(operationOptions, 'account') : undefined,
						tokenGenerationDetected,
						hasGeneratedAccount: !!generatedAccount,
						generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null
					});

					const info = toAccountInfo(operationInfo);
					const options = isObject(operationOptions)
						? toBuilderBlockOptions(operationOptions, generatedAccount)
						: undefined;

					tokenDebug('[TOKEN_DEBUG] setInfo: After toBuilderBlockOptions', {
						hasOptions: !!options,
						optionsAccount: options?.account ? toAccountString(options.account) : null,
						hasGeneratedAccount: !!generatedAccount,
						generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null
					});

					// CRITICAL: For token creation flows, ensure setInfo targets the generated token account
					// and NOT the user's keyed account
					if (info) {
						let targetAccount: AccountInstance | null = null;

						// If we detected token generation, prioritize generatedAccount
						if (tokenGenerationDetected && generatedAccount) {
							const generatedAccountInstance = toAccountInstance(generatedAccount);
							if (generatedAccountInstance) {
								targetAccount = generatedAccountInstance;
								const targetAccountStr = toAccountString(targetAccount);
								tokenDebug('[TOKEN_DEBUG] setInfo: ✅ Using generated token account (priority)', {
									targetAccount: targetAccountStr
								});
							} else {
								tokenDebug('[TOKEN_DEBUG] setInfo: Failed to convert generatedAccount to AccountInstance', {
									generatedAccount
								});
							}
						}

						// Fall back to options.account if no generated account available
						if (!targetAccount) {
							tokenDebug('[TOKEN_DEBUG] setInfo: Falling back to options.account or generatedAccount');
							targetAccount = options?.account ?? toAccountInstance(generatedAccount);
							if (targetAccount) {
								const targetAccountStr = toAccountString(targetAccount);
								tokenDebug('[TOKEN_DEBUG] setInfo: Using fallback account', {
									targetAccount: targetAccountStr,
									source: options?.account ? 'options.account' : 'generatedAccount'
								});
							}
						}

						if (!targetAccount) {
							tokenDebug('[TOKEN_DEBUG] setInfo: ❌ No target account resolved', {
								tokenGenerationDetected,
								hasGeneratedAccount: !!generatedAccount,
								hasOptionsAccount: !!options?.account
							});
							throw (makeSerializedError(
								KETA_ERROR_CODES.UNKNOWN_ERROR,
								'setInfo operation requires an account. Token account may not have been generated yet.'
							));
						}

						const targetAccountStr = toAccountString(targetAccount);
						tokenDebug('[TOKEN_DEBUG] setInfo: Target account resolved', {
							targetAccount: targetAccountStr,
							userAccount: userAccountStr
						});

						// CRITICAL VALIDATION: If this is a token creation flow, prevent setInfo on user's keyed account
						if (tokenGenerationDetected) {
							const userAccountInstance = client.account;
							const isUserAccount = isKeyedAccount(targetAccount, userAccountInstance);

							tokenDebug('[TOKEN_DEBUG] setInfo: Validation check', {
								tokenGenerationDetected,
								targetAccount: targetAccountStr,
								userAccount: userAccountStr,
								isUserAccount
							});

							if (isUserAccount) {
								// If the provided account is the user's account but we have a generated token account, use that instead
								const generatedAccountInstance = toAccountInstance(generatedAccount);
								if (generatedAccountInstance) {
									const generatedAccountStr = toAccountString(generatedAccountInstance);
									tokenDebug('[TOKEN_DEBUG] setInfo: ⚠️ REDIRECTING - setInfo was called on user account during token creation', {
										originalTarget: targetAccountStr,
										redirectingTo: generatedAccountStr
									});
									secureLogger.warn(
										'[BUILDER_PUBLISH] setInfo was called on user account during token creation. Redirecting to generated token account.'
									);
									targetAccount = generatedAccountInstance;
								} else {
									tokenDebug('[TOKEN_DEBUG] setInfo: ❌ Cannot redirect - generatedAccount conversion failed', {
										generatedAccount
									});
									throw (makeSerializedError(
										KETA_ERROR_CODES.UNKNOWN_ERROR,
										'setInfo cannot be called on user account during token creation. Token account must be used.'
									));
								}
							} else {
								tokenDebug('[TOKEN_DEBUG] setInfo: ✅ Validation passed - target account is not user account');
							}
						}

						const finalTargetAccountStr = toAccountString(targetAccount);
						tokenDebug('[TOKEN_DEBUG] setInfo: ✅ Final target account for setInfo', {
							finalTargetAccount: finalTargetAccountStr,
							userAccount: userAccountStr,
							accountsMatch: finalTargetAccountStr === userAccountStr
						});

						builder.setInfo(info, { ...options, account: targetAccount });
					}
					break;
				}

				case 'updatePermissions': {
					const operationAccount: unknown = Reflect.get(operation, 'account');
					const operationPermissions: unknown = Reflect.get(operation, 'permissions');
					const operationToken: unknown = Reflect.get(operation, 'token');
					const operationMethod: unknown = Reflect.get(operation, 'method');
					const operationOptions: unknown = Reflect.get(operation, 'options');

					const accountCandidate =
						toAccountInstance(operationAccount) ??
						toAccountInstance(generatedAccount);
					const permissions = toAcceptedPermissions(operationPermissions);
					if (!accountCandidate || !permissions) {
						break;
					}

					const tokenCandidate = toAccountInstance(operationToken);
					const methodCandidate = typeof operationMethod === 'string' ? toAdjustMethodName(operationMethod) : undefined;
					const method: BuilderUpdatePermissionsParams[3] =
						methodCandidate === 'ADD' ? KeetaNet.lib.Block.AdjustMethod.ADD :
							methodCandidate === 'SUBTRACT' ? KeetaNet.lib.Block.AdjustMethod.SUBTRACT :
								methodCandidate === 'SET' ? KeetaNet.lib.Block.AdjustMethod.SET :
									undefined;
					const options = isObject(operationOptions)
						? toBuilderBlockOptions(operationOptions, generatedAccount)
						: undefined;

					builder.updatePermissions(accountCandidate, permissions, tokenCandidate ?? currentAccountContext ?? undefined, method, options);
					break;
				}

				case 'send': {
					// Support both key name formats: 'to'/'token' (internal) and 'toAddress'/'tokenAddress' (dapp)
					const operationTo: unknown = Reflect.get(operation, 'to') ?? Reflect.get(operation, 'toAddress');
					const operationToken: unknown = Reflect.get(operation, 'token') ?? Reflect.get(operation, 'tokenAddress');
					const operationAmount: unknown = Reflect.get(operation, 'amount');
					const operationExternal: unknown = Reflect.get(operation, 'external');
					// Internal fields usually used by builder but might be present
					const operationData: unknown = Reflect.get(operation, 'data');
					const operationExternalData: unknown = Reflect.get(operation, 'externalData');

					try {
						// Support both key name formats: 'to'/'token' (internal) and 'toAddress'/'tokenAddress' (dapp)
						const toAddressStr = typeof operationTo === 'string' ? operationTo.trim() : '';
						const tokenAddressStr = typeof operationToken === 'string'
							? operationToken.trim()
							: (client.baseToken ? toAccountString(client.baseToken) : '') ?? '';

						const amountStr = typeof operationAmount === 'string' || typeof operationAmount === 'number' || typeof operationAmount === 'bigint'
							? String(operationAmount).trim()
							: '';

						if (!toAddressStr) {
							throw (new Error('Recipient address (to) is missing or empty'));
						}

						if (!tokenAddressStr) {
							// If we couldn't resolve base token, we can't proceed
							throw (new Error('Token address is missing and base token could not be resolved'));
						}

						tokenDebug('[TOKEN_DEBUG] send: Resolving accounts', {
							to: toAddressStr,
							token: tokenAddressStr,
							amount: amountStr,
							baseTokenAvailable: !!client.baseToken
						});

						// Use wallet-core's resolver which handles string inputs, overrides, and defaults consistently
						const { recipient, token, amount } = resolveSendPlanAccounts({
							toAddress: toAddressStr,
							tokenAddress: tokenAddressStr,
							amount: amountStr
						});

						const externalCandidate = typeof operationExternal === 'string' ? operationExternal :
							(typeof operationData === 'string' ? operationData :
								(typeof operationExternalData === 'string' ? operationExternalData : undefined));

						builder.send(recipient, amount, token, externalCandidate);

						tokenDebug('[TOKEN_DEBUG] send: ✅ Added send operation', {
							to: typeof recipient === 'string' ? recipient : 'AccountInstance',
							token: typeof token === 'string' ? token : 'AccountInstance',
							amount: amount.toString()
						});
					} catch (e) {
						const errorMsg = `Failed to process send operation: ${e instanceof Error ? e.message : String(e)}`;
						tokenDebug('[TOKEN_DEBUG] send: ❌ ' + errorMsg);
						throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, errorMsg));
					}
					break;
				}

				case 'receive': {
					const operationFrom: unknown = Reflect.get(operation, 'from');
					const operationToken: unknown = Reflect.get(operation, 'token');
					const operationAmount: unknown = Reflect.get(operation, 'amount');
					const operationConditional: unknown = Reflect.get(operation, 'conditional');

					const fromAccountCandidate = toAccountInstance(operationFrom);
					const fromAccount: BuilderReceiveParams[0] | null = fromAccountCandidate;

					const tokenAccountCandidate = toAccountInstance(operationToken);
					// eslint-disable-next-line @typescript-eslint/consistent-type-assertions
					const tokenAccount = (tokenAccountCandidate ?? client.baseToken) as BuilderReceiveParams[2];

					const amountValue = toAmountString(operationAmount);
					const conditional: boolean | undefined =
						typeof operationConditional === 'boolean'
							? operationConditional
							: undefined;

					if (!fromAccount || !amountValue) {
						break;
					}

					builder.receive(
						fromAccount,
						BigInt(amountValue),
						tokenAccount,
						conditional
					);
					break;
				}

				case 'modifyTokenSupply': {
					const operationAmount: unknown = Reflect.get(operation, 'amount');
					const operationOptions: unknown = Reflect.get(operation, 'options');
					tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: Processing modifyTokenSupply operation', {
						amount: operationAmount,
						hasOptions: !!operationOptions,
						optionsAccount: isObject(operationOptions) ? Reflect.get(operationOptions, 'account') : undefined,
						tokenGenerationDetected,
						hasGeneratedAccount: !!generatedAccount,
						generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null
					});

					const amountValue = toAmountString(operationAmount);
					const options = isObject(operationOptions)
						? toBuilderBlockOptions(operationOptions, generatedAccount)
						: undefined;

					tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: After toBuilderBlockOptions', {
						amountValue,
						hasOptions: !!options,
						optionsAccount: options?.account ? toAccountString(options.account) : null,
						hasGeneratedAccount: !!generatedAccount,
						generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null
					});

					if (!amountValue) {
						tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: No amount value, skipping');
						break;
					}

					// CRITICAL: modifyTokenSupply MUST have an account - use generatedAccount if not provided
					// Do not default to user's account
					let tokenAccount = options?.account ?? toAccountInstance(generatedAccount);

					tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: Initial tokenAccount resolution', {
						tokenAccount: tokenAccount ? toAccountString(tokenAccount) : null,
						source: options?.account ? 'options.account' : 'generatedAccount',
						generatedAccountValue: generatedAccount ? generatedAccount.publicKeyString : null,
						isPlaceholder: generatedAccount?.publicKeyString === '_PENDING_TOKEN_'
					});

					// If generatedAccount is a placeholder, we need to extract it from the builder's pending accounts
					// This happens when generateIdentifier was processed but blocks weren't computed yet
					if (!tokenAccount && generatedAccount?.publicKeyString === '_PENDING_TOKEN_') {
						tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: Generated account is placeholder, checking if generateIdentifier is in operations');
						// Check if generateIdentifier operation is in the current operations array
						// If so, it should have been processed already and account extracted
						// If not, we need to look for it in a previous call (not possible) or require explicit account
						const hasGenerateIdentifier = operations.some((op) =>
							op && typeof op === 'object' && 'type' in op && op.type === 'generateIdentifier'
						);
						if (hasGenerateIdentifier) {
							tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: generateIdentifier found in operations, account should be extracted');
							// The account should have been extracted when generateIdentifier was processed
							// But if it's still a placeholder, blocks might not have been computed yet
							// In this case, we need to wait for blocks to be computed first
						} else {
							tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: generateIdentifier not in operations, cannot resolve account');
						}
					}

					// If we detected token generation, prioritize generatedAccount
					if (tokenGenerationDetected && generatedAccount && !tokenAccount) {
						// Check if generatedAccount is a valid account string (not placeholder)
						if (generatedAccount.publicKeyString && generatedAccount.publicKeyString !== '_PENDING_TOKEN_') {
							tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: Retrying with generatedAccount (priority)');
							tokenAccount = toAccountInstance(generatedAccount);
							if (tokenAccount) {
								tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: ✅ Resolved tokenAccount from generatedAccount', {
									tokenAccount: toAccountString(tokenAccount)
								});
							}
						} else {
							tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: Generated account is placeholder, cannot use it');
						}
					}

					if (!tokenAccount) {
						// For fee estimation (when computeBlocksAfterGenerateIdentifier is false),
						// we can use the user's account as a temporary fallback since the network handles fees automatically
						// and quoteBuilderFee will compute blocks which will resolve the actual token account
						if (!finalShouldComputeAfterGenerate && generatedAccount?.publicKeyString === '_PENDING_TOKEN_') {
							tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: Using user account as temporary fallback for fee estimation', {
								userAccount: userAccountStr,
								reason: 'Token account not available yet, but fee estimation doesn\'t require actual account'
							});
							tokenAccount = client.account;
						} else {
							tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: ❌ No tokenAccount resolved', {
								tokenGenerationDetected,
								hasGeneratedAccount: !!generatedAccount,
								hasOptionsAccount: !!options?.account,
								finalShouldComputeAfterGenerate
							});
							throw (makeSerializedError(
								KETA_ERROR_CODES.UNKNOWN_ERROR,
								'modifyTokenSupply operation requires an account. Token account may not have been generated yet.'
							));
						}
					}

					const tokenAccountStr = toAccountString(tokenAccount);
					tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: Token account resolved', {
						tokenAccount: tokenAccountStr,
						userAccount: userAccountStr
					});

					// CRITICAL VALIDATION: Prevent modifyTokenSupply on user's keyed account
					// EXCEPTION: Skip validation for fee estimation (when computeBlocksAfterGenerateIdentifier is false)
					// since we use user account as temporary fallback and network handles fees automatically
					if (tokenGenerationDetected && finalShouldComputeAfterGenerate) {
						const userAccountInstance = client.account;
						const isUserAccount = isKeyedAccount(tokenAccount, userAccountInstance);

						tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: Validation check', {
							tokenGenerationDetected,
							tokenAccount: tokenAccountStr,
							userAccount: userAccountStr,
							isUserAccount
						});

						if (isUserAccount) {
							// If the provided account is the user's account but we have a generated token account, use that instead
							const generatedAccountInstance = toAccountInstance(generatedAccount);
							if (generatedAccountInstance) {
								const generatedAccountStr = toAccountString(generatedAccountInstance);
								tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: ⚠️ REDIRECTING - modifyTokenSupply was called on user account', {
									originalTokenAccount: tokenAccountStr,
									redirectingTo: generatedAccountStr
								});
								secureLogger.warn(
									'[BUILDER_PUBLISH] modifyTokenSupply was called on user account during token creation. Redirecting to generated token account.'
								);
								tokenAccount = generatedAccountInstance;
							} else {
								tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: ❌ Cannot redirect - generatedAccount conversion failed', {
									generatedAccount
								});
								throw (makeSerializedError(
									KETA_ERROR_CODES.UNKNOWN_ERROR,
									'modifyTokenSupply cannot be called on user account during token creation. Token account must be used.'
								));
							}
						} else {
							tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: ✅ Validation passed - token account is not user account');
						}
					}

					const finalTokenAccountStr = toAccountString(tokenAccount);
					tokenDebug('[TOKEN_DEBUG] modifyTokenSupply: ✅ Final token account for modifyTokenSupply', {
						finalTokenAccount: finalTokenAccountStr,
						userAccount: userAccountStr,
						accountsMatch: finalTokenAccountStr === userAccountStr,
						amount: amountValue
					});

					if (finalTokenAccountStr && finalTokenAccountStr !== userAccountStr) {
						try {
							const supplyBundle = buildTokenSupplyDeltaBundle({
								tokenAddress: finalTokenAccountStr,
								delta: BigInt(amountValue)
							});
							await applyBuilderPlanAsync(builder, supplyBundle.plan, {
								account: tokenAccount,
								signer: options?.signer
							});
						} catch {
							builder.modifyTokenSupply(BigInt(amountValue), { account: tokenAccount });
						}
					} else {
						builder.modifyTokenSupply(BigInt(amountValue), { account: tokenAccount });
					}
					break;
				}

				default:
					break;
			}
		}

		tokenDebug('[TOKEN_DEBUG] prepareBuilderExecution: Completed', {
			hasGeneratedAccount: !!generatedAccount,
			generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null,
			tokenGenerationDetected
		});

		return ({ client, builder, generatedAccount });
	}

	private extractRequestResultValue(request: PendingDappRequest, payload: unknown): string {
		if (typeof payload === 'string' && payload.trim().length > 0) {
			return (payload);
		}

		if (isObject(payload)) {
			const record = payload;
			const candidates = [record.result, record.txHash, record.signature];
			for (const candidate of candidates) {
				if (typeof candidate === 'string' && candidate.trim().length > 0) {
					return (candidate);
				}
			}
		}

		throw (makeSerializedError(
			KETA_ERROR_CODES.UNKNOWN_ERROR,
			request.requestType === 'transaction'
				? 'Invalid transaction approval payload'
				: 'Invalid signature approval payload'
		));
	}

	private extractPublishIdentifierFromResult(result: unknown): string {
		if (isObject(result)) {
			const voteStaple: unknown = Reflect.get(result, 'voteStaple');
			if (isObject(voteStaple)) {
				const hash: unknown = Reflect.get(voteStaple, 'blocksHash');
				if (isObject(hash)) {
					const toStringFn: unknown = Reflect.get(hash, 'toString');
					if (typeof toStringFn === 'function') {
						try {
							const hashStr: unknown = toStringFn.call(hash);
							if (typeof hashStr === 'string') {
								return (hashStr);
							}
						} catch {
							// ignore
						}
					}
				}
			}
		}

		if (isObject(result)) {
			const blocks: unknown = Reflect.get(result, 'blocks');
			if (Array.isArray(blocks)) {
				const first: unknown = blocks[0];
				if (isObject(first)) {
					const hash: unknown = Reflect.get(first, 'hash');
					if (isObject(hash)) {
						const toStringFn: unknown = Reflect.get(hash, 'toString');
						if (typeof toStringFn === 'function') {
							try {
								const hashStr: unknown = toStringFn.call(hash);
								if (typeof hashStr === 'string') {
									return (hashStr);
								}
							} catch {
								// ignore
							}
						}
					}
				}
			}
		}

		return ('pending');
	}

	private async executeApprovedSignMessage(origin: string, message: string): Promise<string> {
		const signature = await signMessageAsync({ message, origin })
		if (typeof signature !== 'string' || signature.trim().length === 0) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to generate signature'))
		}
		return (signature)
	}

	private async executeApprovedSignBlock(request: PendingSignBlockRequest): Promise<string> {
		const signature = await signBlockAsync(request.blockData)
		if (typeof signature !== 'string' || signature.trim().length === 0) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to generate block signature'))
		}
		return (signature)
	}

	private buildBlockSigningSummary(payload: unknown): { message: string; blockData: unknown; truncated: boolean } {
		let message = 'Block signing request'
		let sanitized: unknown = null
		try {
			const serialized = JSON.stringify(payload, (_key, value): unknown => {
				if (typeof value === 'bigint') {
					return (value.toString())
				}
				if (value instanceof Uint8Array) {
					return (Array.from(value))
				}
				if (value instanceof ArrayBuffer) {
					return (Array.from(new Uint8Array(value)))
				}
				return (value)
			}, 2)
			if (!serialized) {
				throw (new Error('Empty payload'))
			}
			const parsed = safeParseJsonSimple(serialized)
			if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
				throw (new Error('Unable to parse payload'))
			}
			message = serialized
			sanitized = parsed
		} catch {
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to serialize block payload'))
		}

		// Oversized payloads are still shown, but the caller is told they are
		// partial so the UI can label them. Silently appending an ellipsis made a
		// truncated payload indistinguishable from a complete one, which is the
		// difference between reviewing a block and guessing at it.
		let truncated = false
		if (message.length > MAX_MESSAGE_LENGTH) {
			message = message.slice(0, Math.max(MAX_MESSAGE_LENGTH, 0))
			truncated = true
		}

		return ({
			message,
			blockData: sanitized,
			truncated
		})
	}

	private async executeApprovedTransfer(params: {
		to: string;
		amount: string;
		token?: string;
		external?: string;
		from?: string;
	}): Promise<string> {
		const result = await signAndSendTransactionAsync({
			to: params.to,
			amount: params.amount,
			token: params.token,
			data: params.external,
			from: params.from,
			userConfirmed: true
		})

		if (typeof result !== 'string' || result.trim().length === 0) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to submit transaction'))
		}

		return (result)
	}

	private async executeApprovedSetInfo(request: PendingSetInfoRequest): Promise<string> {
		const params = {
			account: request.account,
			info: request.info
		}

		const preview = await previewSetInfoAsync(params)
		if (!preview.success) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to preview metadata update'))
		}

		const result = await setInfoAsync(params, preview, true)
		if (!result.success) {
			const message = typeof result.error === 'string' && result.error.trim().length > 0
				? result.error
				: 'Unable to update metadata'
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, message))
		}

		return (result.transactionHash ?? 'pending')
	}

	private async executeApprovedCreateStorage(request: PendingCreateStorageAccountRequest): Promise<string> {
		const params = {
			name: request.name,
			description: request.description,
			metadata: request.metadata,
			permissions: request.permissions
		}

		const preview = await previewCreateStorageAsync(params)
		if (!preview.success) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to preview storage creation'))
		}

		const result = await createStorageAsync(params, preview, true)
		if (!result.success) {
			const message = typeof result.error === 'string' && result.error.trim().length > 0
				? result.error
				: 'Unable to create storage account'
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, message))
		}

		return (result.targetAddress ?? result.transactionHash ?? 'pending')
	}

	private async handleRequestDecision(
		requestId: string,
		decision: ApprovalDecision,
		payload: unknown
	): Promise<void> {
		if (!requestId) {
			return;
		}

		this.pendingRequestDecisions.delete(requestId);
		const resolver = this.requestResultResolvers.get(requestId);
		const rejectionError = makeSerializedError(
			KETA_ERROR_CODES.USER_REJECTED_REQUEST,
			'User rejected the request'
		);

		const request = await this.getPendingDappRequest(requestId);

		if (!request) {
			if (decision === 'approve') {
				const error = makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Request not found');
				if (resolver) {
					resolver.reject(error);
				} else {
					this.pendingRequestDecisions.set(requestId, { decision: 'reject' });
				}
				return;
			}

			if (resolver) {
				resolver.reject(rejectionError);
			} else {
				this.pendingRequestDecisions.set(requestId, { decision });
			}
			return;
		}

		if (request.requestType === 'switchNetwork') {
			try {
				if (decision === 'approve') {
					await this.switchNetwork(request.network);
					await this.broadcastChainChange();
					if (resolver) {
						resolver.resolve(request.network);
					} else {
						this.pendingRequestDecisions.set(requestId, { decision, result: request.network });
					}
				} else if (resolver) {
					resolver.reject(rejectionError);
				} else {
					this.pendingRequestDecisions.set(requestId, { decision });
				}
			} finally {
				await this.removePendingDappRequest(requestId);
			}
			return;
		}

		let approvedSuccessfully = false;
		if (decision === 'approve') {
			try {
				let result: string;
				if (request.requestType === 'signMessage') {
					result = await this.executeApprovedSignMessage(request.origin, request.message);
				} else if (request.requestType === 'signBlock') {
					result = await this.executeApprovedSignBlock(request);
				} else if (request.requestType === 'transaction') {
					result = await this.executeApprovedTransfer({
						to: request.transaction.to,
						amount: request.transaction.amount,
						token: request.transaction.token,
						external: request.transaction.data,
						from: request.transaction.from
					});
				} else if (request.requestType === 'sendTokens') {
					result = await this.executeApprovedTransfer({
						to: request.recipient,
						amount: request.amount,
						token: request.token
					});
				} else if (request.requestType === 'setInfo') {
					result = await this.executeApprovedSetInfo(request);
				} else if (request.requestType === 'createStorageAccount') {
					result = await this.executeApprovedCreateStorage(request);
				} else {
					result = this.extractRequestResultValue(request, payload);
				}

				approvedSuccessfully = true;
				if (resolver) {
					resolver.resolve(result);
				} else {
					this.pendingRequestDecisions.set(requestId, { decision, result });
				}
			} catch (error) {
				const serialized = this.normalizeError(error);
				if (resolver) {
					resolver.reject(serialized);
				} else {
					this.pendingRequestDecisions.set(requestId, { decision, error: serialized });
				}
			}
		} else {
			if (resolver) {
				resolver.reject(rejectionError);
			} else {
				this.pendingRequestDecisions.set(requestId, { decision });
			}
		}

		await this.removePendingDappRequest(requestId);
		if (approvedSuccessfully) {
			await this.broadcastStateToOrigin(request.origin);
		}
	}

	private async listConnectedOrigins(): Promise<ConnectedOriginInfo[]> {
		const permissions = await this.getOriginPermissions();
		return (Object.entries(permissions)
			.filter(([, info]) => (info?.approved))
			.map(([origin, info]) => {
				const approvedAt = typeof info?.approvedAt === 'number' ? info.approvedAt : null;
				const lastUsed = typeof info?.lastUsed === 'number' ? info.lastUsed : approvedAt;
				const record: ConnectedOriginInfo = { origin, approvedAt, lastUsed };
				return (record);
			})
			.sort((a, b) => {
				const aValue = a.lastUsed ?? 0;
				const bValue = b.lastUsed ?? 0;
				return (bValue - aValue);
			}));
	}

	private async disconnectOrigin(origin: string): Promise<void> {
		if (!origin) {
			return;
		}

		const permissions = await this.getOriginPermissions();
		const existing = permissions[origin];
		if (existing) {
			const capabilitiesToRemove = extractCapabilityKeys(existing.capabilities);
			Reflect.deleteProperty(permissions, origin);
			this.markOriginPermissionsDirty(origin);
			await this.flushOriginPermissions(true);
			if (capabilitiesToRemove.length > 0) {
				await this.removeCapabilitySecrets(origin, capabilitiesToRemove);
			}
		}

		await this.broadcastStateToOrigin(origin);
	}

	private async handleApprovalDecision(approvalId: string, decision: ApprovalDecision): Promise<void> {
		if (!approvalId) {
			return;
		}

		const resolver = this.approvalResultResolvers.get(approvalId);
		if (resolver) {
			if (decision === 'approve') {
				// Get the origin from the pending approval and mark it as approved
				const pendingApproval = await this.getPendingOriginApproval(approvalId);
				if (pendingApproval) {
					if (pendingApproval.reason === 'connect') {
						await this.setOriginApproved(pendingApproval.origin, true);
					}
					if (pendingApproval.requestedCapabilities?.length) {
						await this.grantCapabilities(pendingApproval.origin, pendingApproval.requestedCapabilities);
					}
					await this.broadcastStateToOrigin(pendingApproval.origin);
				}
				resolver.resolve();
			} else {
				resolver.reject(
					makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'User rejected the request')
				);
			}
		} else {
			if (decision === 'approve') {
				const pendingApproval = await this.getPendingOriginApproval(approvalId);
				if (pendingApproval) {
					if (pendingApproval.reason === 'connect') {
						await this.setOriginApproved(pendingApproval.origin, true);
					}
					if (pendingApproval.requestedCapabilities?.length) {
						await this.grantCapabilities(pendingApproval.origin, pendingApproval.requestedCapabilities);
					}
					await this.broadcastStateToOrigin(pendingApproval.origin);
				}
			}
			this.pendingApprovalDecisions.set(approvalId, decision);
		}

		await this.removePendingOriginApproval(approvalId);
	}

	private async notifyPendingApprovalsUpdated(): Promise<void> {
		const runtimeId = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined;
		if (!runtimeId) {
			return;
		}

		try {
			await sendRuntimeMessage({ type: PENDING_APPROVALS_UPDATE_MESSAGE });
		} catch {
			// Ignore cases where no listeners are registered.
		}
	}

	private async notifyPendingRequestsUpdated(): Promise<void> {
		const runtimeId = typeof chrome !== 'undefined' ? chrome.runtime?.id : undefined;
		if (!runtimeId) {
			return;
		}

		try {
			await sendRuntimeMessage({ type: PENDING_REQUESTS_UPDATE_MESSAGE });
		} catch {
			// Ignore cases where no listeners are registered.
		}
	}

	private async handleRpcRequest(message: RpcRequestMessage, origin: string, pageUrl: string | null): Promise<BackgroundResponse> {
		const method = message.method;
		const params = Array.isArray(message.params) ? message.params : [];

		try {
			switch (method) {
				case 'keeta_requestAccounts': {
					const firstParam: unknown = params[0];
					const capabilityParam: unknown = isObject(firstParam) ? Reflect.get(firstParam, 'capabilities') : undefined;
					const requestedCapabilities = this.parseRequestedCapabilities(capabilityParam);
					await this.ensureOriginApproval(origin, pageUrl, requestedCapabilities);
					return ({ id: message.id, result: await this.getAccounts() });
				}

				case 'keeta_getAccounts': {
					const approved = await this.isOriginApproved(origin);
					if (!approved) {
						return ({ id: message.id, result: [] });
					}
					await this.touchOrigin(origin);
					return ({ id: message.id, result: await this.getAccounts() });
				}

				case 'keeta_isLocked': {
					const lockedState = await this.getWalletLockedState();
					return ({ id: message.id, result: lockedState ?? true });
				}


				case 'keeta_sendTransaction': {
					await this.assertOriginApproved(origin);
					const transaction = ensureTransaction(params[0]);
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					const capabilityToken = this.extractCapabilityToken(params[1]);
					await this.requireCapabilityToken(origin, 'transact', capabilityToken);
					return ({ id: message.id, result: await this.sendTransaction(transaction, origin, pageUrl) });
				}

				case 'keeta_signMessage': {
					await this.assertOriginApproved(origin);
					const messageToSign = ensureString(params[0], 'Message parameter is required');

					// Validate message and check for phishing
					const phishingWarning = validateSignMessage(messageToSign, true);
					if (phishingWarning) {
						secureLogger.warn(`[Security] Phishing warning for ${origin}: ${phishingWarning}`);
						// The warning will be visible in console; could also be stored for UI display
					}

					await this.ensureCapabilities(origin, pageUrl, ['sign']);
					const capabilityToken = this.extractCapabilityToken(params[1]);
					await this.requireCapabilityToken(origin, 'sign', capabilityToken);
					return ({ id: message.id, result: await this.signMessage(messageToSign, origin, pageUrl) });
				}

				case 'keeta_signBlock': {
					await this.assertOriginApproved(origin);
					const blockData: unknown = params[0];
					if (!isObject(blockData)) {
						throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Block data parameter is required and must be an object'));
					}

					await this.ensureCapabilities(origin, pageUrl, ['sign']);
					const capabilityToken = this.extractCapabilityToken(params[1]);
					await this.requireCapabilityToken(origin, 'sign', capabilityToken);

					return ({ id: message.id, result: await this.signBlock(blockData, origin, pageUrl) });
				}

				case 'keeta_requestCapabilities': {
					await this.assertOriginApproved(origin);
					const requested = this.parseRequestedCapabilities(params[0]);
					await this.ensureCapabilities(origin, pageUrl, requested);
					const tokens = await this.getCapabilityTokensForOrigin(origin, requested);
					return ({ id: message.id, result: tokens });
				}

				case 'keeta_refreshCapabilities': {
					await this.assertOriginApproved(origin);
					await this.touchOrigin(origin);
					const requested = this.parseRequestedCapabilities(params[0]);
					const tokens = await this.refreshCapabilitiesForOrigin(origin, pageUrl, requested);
					return ({ id: message.id, result: tokens });
				}


				case 'keeta_getNetwork': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['read']);
					const capabilityToken = this.extractCapabilityToken(params[0]);
					await this.requireCapabilityToken(origin, 'read', capabilityToken);
					await this.touchOrigin(origin);
					const network = await this.getNetwork();

					return ({ id: message.id, result: network });
				}

				case 'keeta_switchNetwork': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['network']);
					const capabilityToken = this.extractCapabilityToken(params[1]);
					await this.requireCapabilityToken(origin, 'network', capabilityToken);
					const networkName = parseNetworkName(params[0]);
					await this.queueNetworkSwitchRequest(origin, pageUrl, networkName);
					await this.broadcastChainChange();
					return ({ id: message.id, result: null });
				}

				// Native Keeta SDK APIs
				case 'keeta_getAccount': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['read']);
					const capabilityToken = this.extractCapabilityToken(params[0]);
					await this.requireCapabilityToken(origin, 'read', capabilityToken);
					await this.touchOrigin(origin);
					return ({ id: message.id, result: await this.getKeetaAccount() });
				}

				case 'keeta_getBalance': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['read']);
					const capabilityToken = this.extractCapabilityToken(params[1]);
					await this.requireCapabilityToken(origin, 'read', capabilityToken);
					await this.touchOrigin(origin);

					const address = ensureString(params[0], 'Address parameter is required');

					await this.ensureWalletUnlockedForBalances();
					const balance = await this.getKeetaBalance(address);
					this.setCachedBalance(origin, address, balance);
					return ({ id: message.id, result: balance });
				}

				case 'keeta_getNormalizedBalances': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['read']);
					const capabilityToken = this.extractCapabilityToken(params[0]);
					await this.requireCapabilityToken(origin, 'read', capabilityToken);
					await this.touchOrigin(origin);

					try {
						const normalized = await this.getNormalizedTokenBalances();
						return ({ id: message.id, result: normalized });
					} catch (error) {
						secureLogger.error('Failed to get normalized balances:', error);
						throw (makeSerializedError(KETA_ERROR_CODES.BALANCE_UNAVAILABLE, 'Unable to fetch normalized balances'));
					}
				}

				case 'keeta_getAllBalances': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['read']);
					const capabilityToken = this.extractCapabilityToken(params[0]);
					await this.requireCapabilityToken(origin, 'read', capabilityToken);
					await this.touchOrigin(origin);

					await this.ensureWalletUnlockedForBalances();
					const balances = await this.getAllKeetaBalances();
					this.setCachedAllBalances(origin, balances);
					return ({ id: message.id, result: balances });
				}

				case 'keeta_getUserClient': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					await this.touchOrigin(origin);

					// Check if wallet is locked and prompt for unlock if needed
					const lockedState = await this.getWalletLockedState();
					if (lockedState === true) {
						throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Wallet is locked. Please unlock to access user client.'));
					}

					// Just verify the client exists and return success
					await this.getUserClient();

					// Return only plain JSON
					const safeResponse = { success: true };
					const serializedResponse = safeSerialize(safeResponse, 'getUserClient response');
					return ({ id: message.id, result: serializedResponse ?? { success: true }});
				}

				case 'keeta_builder_generateIdentifier': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					await this.touchOrigin(origin);

					const algorithm = ensureString(params[0], 'Algorithm parameter is required');
					const { client } = await this.getUserClient();

					const builder = client.initBuilder();
					// Map string algorithm to AccountKeyAlgorithm enum
					let algorithmValue: typeof KeetaNet.lib.Account.AccountKeyAlgorithm.NETWORK | typeof KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN | typeof KeetaNet.lib.Account.AccountKeyAlgorithm.STORAGE | typeof KeetaNet.lib.Account.AccountKeyAlgorithm.MULTISIG;

					if (algorithm === 'STORAGE' || algorithm.toUpperCase() === 'STORAGE') {
						algorithmValue = KeetaNet.lib.Account.AccountKeyAlgorithm.STORAGE;
					} else if (algorithm === 'TOKEN' || algorithm.toUpperCase() === 'TOKEN') {
						algorithmValue = KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN;
					} else {
						// Default to NETWORK for unknown algorithms
						algorithmValue = KeetaNet.lib.Account.AccountKeyAlgorithm.NETWORK;
					}

					const generated = builder.generateIdentifier(algorithmValue);

					const generatedRecord: unknown = (isObject(generated) && 'account' in generated)
						? Reflect.get(generated, 'account')
						: generated;

					const publicKeyCandidate: unknown = isObject(generatedRecord)
						? Reflect.get(generatedRecord, 'publicKeyString')
						: undefined;

					const publicKeyString =
						typeof publicKeyCandidate === 'string'
							? publicKeyCandidate
							: isObject(generatedRecord)
								? (() => {
									const toStringFn = Reflect.get(generatedRecord, 'toString');
									return (typeof toStringFn === 'function' ? String(toStringFn.call(generatedRecord)) : undefined);
								})()
								: undefined;

					// Create a serializable account reference that matches the expected structure
					const serialized = {
						account: {
							publicKeyString: publicKeyString,
							_serialized: true
						},
						publicKeyString: publicKeyString
					};

					return ({ id: message.id, result: serialized });
				}

				case 'keeta_builder_computeBlocks': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					await this.touchOrigin(origin);

					const operationsRaw = Array.isArray(params[0]) ? params[0] : null;
					const operations = operationsRaw ? operationsRaw.filter(isObject) : null;
					if (!operations) {
						throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Operations must be an array'));
					}

					tokenDebug('[TOKEN_DEBUG] keeta_builder_computeBlocks: Starting', {
						operationCount: operations.length,
						operations: operations.map((op) => {
							const opType: unknown = isObject(op) ? Reflect.get(op, 'type') : undefined;
							const opAlgorithm: unknown = isObject(op) ? Reflect.get(op, 'algorithm') : undefined;
							return ({
								type: opType,
								algorithm: opAlgorithm
							});
						})
					});

					try {
						tokenDebug('[TOKEN_DEBUG] keeta_builder_computeBlocks: Preparing builder execution');
						const { client, builder } = await this.prepareBuilderExecution(operations, { computeBlocksAfterGenerateIdentifier: true });

						tokenDebug('[TOKEN_DEBUG] keeta_builder_computeBlocks: Builder prepared, checking builder state', {
							hasBuilder: !!builder,
							builderType: typeof builder,
							hasClient: !!client,
							operationCount: operations.length
						});

						// Validate that we have operations to compute blocks for
						if (operations.length === 0) {
							tokenDebug('[TOKEN_DEBUG] keeta_builder_computeBlocks: No operations to compute blocks for');
							throw (makeSerializedError(
								KETA_ERROR_CODES.UNKNOWN_ERROR,
								'Cannot compute blocks: no operations provided'
							));
						}

						// Check if builder has required methods
						if (!builder || typeof Reflect.get(builder, 'generateIdentifier') !== 'function') {
							tokenDebug('[TOKEN_DEBUG] keeta_builder_computeBlocks: Builder is invalid or missing methods');
							throw (makeSerializedError(
								KETA_ERROR_CODES.UNKNOWN_ERROR,
								'Builder is invalid or not properly initialized'
							));
						}

						tokenDebug('[TOKEN_DEBUG] keeta_builder_computeBlocks: Calling client.computeBuilderBlocks');
						try {
							const result = await builder.computeBlocks();
							// Note: Blocks were already computed in prepareBuilderExecution if generateIdentifier was present
							// The account should have been extracted there

							const blocks = result?.blocks;
							if (!Array.isArray(blocks)) {
								tokenDebug('[TOKEN_DEBUG] keeta_builder_computeBlocks: Invalid result from computeBuilderBlocks', {
									result,
									hasBlocks: !!blocks,
									blocksIsArray: Array.isArray(blocks)
								});
								throw (makeSerializedError(
									KETA_ERROR_CODES.UNKNOWN_ERROR,
									'computeBuilderBlocks returned invalid result: missing blocks array'
								));
							}

							tokenDebug('[TOKEN_DEBUG] keeta_builder_computeBlocks: ✅ Success', {
								blockCount: blocks.length,
								hasBlocks: true
							});

							const serializedBlocks = blocks.map((block, index) => {
								try {
									const bytes = block.toBytes();
									const byteArray = Array.from(new Uint8Array(bytes));
									const hashValue =
										typeof block.hash?.toString === 'function'
											? block.hash.toString()
											: typeof block.hash === 'string'
												? block.hash
												: null;

									tokenDebug(`[TOKEN_DEBUG] keeta_builder_computeBlocks: Serializing block ${index + 1}/${result.blocks.length}`, {
										hash: hashValue,
										bytesLength: byteArray.length
									});

									return ({
										bytes: byteArray,
										bytesHex: byteArray.map((byte) => byte.toString(16).padStart(2, '0')).join(''),
										hash: hashValue
									});
								} catch (blockError) {
									tokenDebug(`[TOKEN_DEBUG] keeta_builder_computeBlocks: Error serializing block ${index}`, {
										error: blockError,
										block
									});
									return ({
										bytes: [],
										bytesHex: '',
										hash: null
									});
								}
							});

							return ({
								id: message.id,
								result: {
									blocks: serializedBlocks,
									success: true
								}
							});
						} catch (computeError) {
							tokenDebug('[TOKEN_DEBUG] keeta_builder_computeBlocks: ❌ Error in client.computeBuilderBlocks', {
								error: computeError,
								errorMessage: computeError instanceof Error ? computeError.message : String(computeError),
								errorStack: computeError instanceof Error ? computeError.stack : undefined,
								errorName: computeError instanceof Error ? computeError.name : undefined,
								// Log the full error object for debugging
								errorString: String(computeError),
								errorJSON: JSON.stringify(computeError, Object.getOwnPropertyNames(computeError))
							});

							// Check for common validation errors and provide clearer messages
							const errorMessage = computeError instanceof Error ? computeError.message : String(computeError);
							if (errorMessage.includes('name does not fit proper format')) {
								throw (makeSerializedError(
									KETA_ERROR_CODES.UNKNOWN_ERROR,
									'Token name must contain only uppercase letters (A-Z) and underscores (_). Example: MY_TOKEN_NAME'
								));
							}

							throw (computeError);
						}
					} catch (error) {
						tokenDebug('[TOKEN_DEBUG] keeta_builder_computeBlocks: ❌ Error computing blocks', {
							error,
							errorMessage: error instanceof Error ? error.message : String(error),
							errorStack: error instanceof Error ? error.stack : undefined,
							errorName: error instanceof Error ? error.name : undefined,
							operations
						});

						secureLogger.error('[BUILDER_COMPUTE_BLOCKS] Error computing blocks:', error);

						// Check if it's already a serialized error
						if (isSerializedError(error)) {
							throw (error);
						}

						throw (makeSerializedError(
							KETA_ERROR_CODES.UNKNOWN_ERROR,
							error instanceof Error ? `Failed to compute blocks: ${error.message}` : 'Failed to compute blocks'
						));
					}
				}

				case 'keeta_builder_publish': {
					secureLogger.info('[BUILDER_PUBLISH] Received request', { origin, pageUrl });
					try {
						await this.assertOriginApproved(origin);
						await this.ensureCapabilities(origin, pageUrl, ['transact']);
						await this.touchOrigin(origin);

						const firstParam: unknown = params[0];
						const operationsRaw = Array.isArray(firstParam) ? firstParam : null;
						const operations = operationsRaw ? operationsRaw.filter(isObject) : null;

						if (!operations) {
							throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Operations must be an array'));
						}

						secureLogger.info(`[BUILDER_PUBLISH] Request contains ${operations.length} operations`, {
							types: operations.map(op => op.type)
						});

						const storageRequest = this.extractStorageCreationRequestFromBuilder(operations);
						if (storageRequest) {
							if (storageRequest.hasUnsupportedOperations) {
								throw (makeSerializedError(
									KETA_ERROR_CODES.UNKNOWN_ERROR,
									'Storage account creation via builder must be requested separately.'
								));
							}

							secureLogger.info('[BUILDER_PUBLISH] Intercepted storage creation via builder for approval flow');
							return ({
								id: message.id,
								result: await this.createKeetaStorageAccount(
									storageRequest.name,
									storageRequest.description,
									storageRequest.metadata,
									storageRequest.permissions,
									origin,
									pageUrl
								)
							});
						}

						const approvalPayload = await this.buildBuilderPendingRequestPayload(operations);
						// Queue approval request for any operations that require user approval:
						// - Send operations (transferring tokens)
						// - Receive operations (receiving tokens)
						// - Other operations that modify state (token creation, supply changes, permissions, etc.)
						const requiresApproval =
							approvalPayload.summary.hasSendOperations ||
							approvalPayload.summary.hasReceiveOperations ||
							approvalPayload.summary.otherOperations.length > 0;

						if (requiresApproval) {
							await this.queueBuilderApprovalRequest(operations, origin, pageUrl, approvalPayload);
						}

						// For token creation flows, we need to compute blocks first to extract the account
						// Check if this is a token creation flow (has generateIdentifier with TOKEN algorithm)
						const hasTokenGeneration = operations.some(
							(op) =>
								isObject(op) &&
								typeof op.type === 'string' &&
								op.type === 'generateIdentifier' &&
								typeof op.algorithm === 'string' &&
								op.algorithm.toUpperCase() === 'TOKEN'
						);

						// If this is a token creation flow, compute blocks first to make the account available
						// This is safe because publishBuilder will call computeBuilderBlocks internally anyway
						const { client, builder: initialBuilder, generatedAccount: initialGeneratedAccount } = await this.prepareBuilderExecution(
							operations,
							hasTokenGeneration ? { computeBlocksAfterGenerateIdentifier: true } : undefined
						);

						// If we computed blocks, extract the account from the builder's pending accounts
						// This matches the pattern in token-creation.ts where pendingToken.account is used after computeBlocks()
						let finalGeneratedAccount = initialGeneratedAccount;
						if (hasTokenGeneration && initialGeneratedAccount?.publicKeyString === '_PENDING_TOKEN_') {
							tokenDebug('[TOKEN_DEBUG] keeta_builder_publish: Account still pending, extracting from builder after computeBlocks');
							try {
								// After computeBlocks(), the pending account should be available
								// We need to extract it from the builder's internal state
								// The builder should have the pending account stored internally
								await initialBuilder.computeBlocks();

								// Try to extract account from builder's pending accounts
								// The builder might store pending accounts in an internal structure
								// We'll need to look for the token account in the builder's state
								const builderState = initialBuilder;
								const pendingAccounts: unknown = Reflect.get(builderState, 'pendingAccounts');
								if (Array.isArray(pendingAccounts) && pendingAccounts.length > 0) {
									const pendingAccount: unknown = pendingAccounts[0];
									const extractedAccount = toAccountString(pendingAccount);
									if (extractedAccount) {
										finalGeneratedAccount = { publicKeyString: extractedAccount, _serialized: true };
										tokenDebug('[TOKEN_DEBUG] keeta_builder_publish: ✅ Extracted account from builder pendingAccounts', {
											account: extractedAccount
										});
									}
								}

								// If that didn't work, try to re-process operations to extract the account
								if (!finalGeneratedAccount || finalGeneratedAccount.publicKeyString === '_PENDING_TOKEN_') {
									tokenDebug('[TOKEN_DEBUG] keeta_builder_publish: Re-processing operations to extract account');
									const { generatedAccount: reprocessedAccount } = await this.prepareBuilderExecution(
										operations,
										{ computeBlocksAfterGenerateIdentifier: true }
									);
									if (reprocessedAccount && reprocessedAccount.publicKeyString !== '_PENDING_TOKEN_') {
										finalGeneratedAccount = reprocessedAccount;
										tokenDebug('[TOKEN_DEBUG] keeta_builder_publish: ✅ Extracted account from re-processing', {
											account: reprocessedAccount.publicKeyString
										});
									}
								}
							} catch (extractError) {
								tokenDebug('[TOKEN_DEBUG] keeta_builder_publish: Failed to extract account from builder', {
									error: extractError
								});
							}
						}

						// Use the builder with extracted account
						const builder = initialBuilder;
						const generatedAccount = finalGeneratedAccount;

						// If we computed blocks, we need to call computeBuilderBlocks again before publishing
						// because publishBuilder expects blocks to already be computed
						if (hasTokenGeneration) {
							tokenDebug('[TOKEN_DEBUG] keeta_builder_publish: Computing blocks before publishing (token creation flow)', {
								hasGeneratedAccount: !!generatedAccount,
								generatedAccountValue: generatedAccount?.publicKeyString
							});
							await builder.computeBlocks();
							tokenDebug('[TOKEN_DEBUG] keeta_builder_publish: ✅ Blocks computed, ready to publish');
						}

						const publishResult = await client.publishBuilder(builder);

						const generatedAddress = generatedAccount ? toAccountString(generatedAccount) : null;
						const accountsField: unknown = isObject(publishResult) ? Reflect.get(publishResult, 'accounts') : undefined;
						const firstAccount: unknown = Array.isArray(accountsField) ? accountsField[0] : null;
						const accountCandidate =
							generatedAddress ??
							toAccountString(isObject(publishResult) ? Reflect.get(publishResult, 'account') : undefined) ??
							toAccountString(firstAccount);

						let serializedBlocks: { hash: string | null }[] | null = null;
						if (isObject(publishResult) && 'blocks' in publishResult) {
							const blocksCandidate: unknown = Reflect.get(publishResult, 'blocks');
							if (Array.isArray(blocksCandidate)) {
								serializedBlocks = blocksCandidate.map((block) => {
									if (!isObject(block)) {
										return ({ hash: null });
									}
									const hashCandidate: unknown = Reflect.get(block, 'hash');
									if (typeof hashCandidate === 'string') {
										return ({ hash: hashCandidate });
									}
									if (isObject(hashCandidate)) {
										const toStringFn: unknown = Reflect.get(hashCandidate, 'toString');
										if (typeof toStringFn === 'function') {
											try {
												const value: unknown = toStringFn.call(hashCandidate);
												return ({ hash: typeof value === 'string' ? value : null });
											} catch {
												return ({ hash: null });
											}
										}
									}
									return ({ hash: null });
								});
							}
						}

						try {
							const txHash = serializedBlocks && serializedBlocks.length > 0 ? serializedBlocks[0]?.hash ?? null : null;
							const timestamp = Date.now();

							await chrome.storage.local.set({
								lastTransaction: { kind: 'transaction-submitted', transactionHash: txHash, timestamp },
								lastActivityEvent: { kind: 'builder-published', transactionHash: txHash, timestamp }
							});
						} catch {
							void 0;
						}

						return ({
							id: message.id,
							result: {
								account: accountCandidate ? { publicKeyString: accountCandidate } : null,
								accounts: null,
								blocks: serializedBlocks,
								success: true
							}
						});
					} catch (error) {
						secureLogger.error('[BUILDER_PUBLISH] ❌ Request failed:', error);
						if (isSerializedError(error)) {
							throw (error);
						}
						throw (makeSerializedError(
							KETA_ERROR_CODES.UNKNOWN_ERROR,
							error instanceof Error ? error.message : 'Unexpected error during builder publish'
						));
					}
				}
				case 'keeta_send': {
					await this.assertOriginApproved(origin);
					const recipient = ensureString(params[0], 'Recipient parameter is required');
					const amount = ensureString(params[1], 'Amount parameter is required');
					const token = ensureString(params[2], 'Token parameter is required');
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					const capabilityToken = this.extractCapabilityToken(params[3]);
					await this.requireCapabilityToken(origin, 'transact', capabilityToken);
					return ({ id: message.id, result: await this.sendKeetaTokens(recipient, amount, token, origin, pageUrl) });
				}

				case 'keeta_receive': {
					await this.assertOriginApproved(origin);
					const sender = ensureString(params[0], 'Sender parameter is required');
					const amount = ensureString(params[1], 'Amount parameter is required');
					const token = ensureString(params[2], 'Token parameter is required');
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					const capabilityToken = this.extractCapabilityToken(params[3]);
					await this.requireCapabilityToken(origin, 'transact', capabilityToken);
					return ({ id: message.id, result: await this.receiveKeetaTokens(sender, amount, token, origin, pageUrl) });
				}

				case 'keeta_createToken': {
					await this.assertOriginApproved(origin);
					const name = ensureString(params[0], 'Token name is required');
					const ticker = ensureString(params[1], 'Token ticker is required');
					const decimalPlacesCandidate = parseDecimalPlaces(params[2]);
					const hasInitialSupplyAtIndex3 = isAmountString(params[3]);
					let decimalPlaces = DEFAULT_DECIMAL_PLACES;
					let initialSupplyIndex = 2;
					let accessModeIndex = 3;
					let capabilityIndex = 4;

					if (decimalPlacesCandidate !== null && hasInitialSupplyAtIndex3) {
						decimalPlaces = decimalPlacesCandidate;
						initialSupplyIndex = 3;
						accessModeIndex = 4;
						capabilityIndex = 5;
					} else if (!isAmountString(params[2])) {
						throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Token decimals must be an integer'));
					}

					const initialSupply = ensureString(params[initialSupplyIndex], 'Initial supply parameter is required');
					const accessMode = ensureString(params[accessModeIndex], 'Access mode parameter is required');
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					const capabilityToken = this.extractCapabilityToken(params[capabilityIndex]);
					await this.requireCapabilityToken(origin, 'transact', capabilityToken);
					return ({ id: message.id, result: await this.createKeetaToken(name, ticker, decimalPlaces, initialSupply, accessMode, origin, pageUrl) });
				}

				case 'keeta_modifyTokenSupply': {
					await this.assertOriginApproved(origin);
					const tokenAddress = ensureString(params[0], 'Token address parameter is required');
					const amount = ensureString(params[1], 'Amount parameter is required');
					const operation = ensureString(params[2], 'Operation parameter is required');
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					const capabilityToken = this.extractCapabilityToken(params[3]);
					await this.requireCapabilityToken(origin, 'transact', capabilityToken);
					return ({ id: message.id, result: await this.modifyKeetaTokenSupply(tokenAddress, amount, operation, origin, pageUrl) });
				}

				case 'keeta_modifyTokenBalance': {
					await this.assertOriginApproved(origin);
					const account = ensureString(params[0], 'Account parameter is required');
					const amount = ensureString(params[1], 'Amount parameter is required');
					const tokenAddress = ensureString(params[2], 'Token address parameter is required');
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					const capabilityToken = this.extractCapabilityToken(params[3]);
					await this.requireCapabilityToken(origin, 'transact', capabilityToken);
					return ({ id: message.id, result: await this.modifyKeetaTokenBalance(account, amount, tokenAddress, origin, pageUrl) });
				}

				case 'keeta_updatePermissions': {
					await this.assertOriginApproved(origin);
					const account = ensureString(params[0], 'Account parameter is required');
					const permissions = ensureStringArray(params[1], 'Permissions parameter must be an array of strings');
					const target = params[2] === undefined || params[2] === null
						? undefined
						: ensureString(params[2], 'Target parameter must be a string');
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					const capabilityToken = this.extractCapabilityToken(params[3]);
					await this.requireCapabilityToken(origin, 'transact', capabilityToken);
					return ({ id: message.id, result: await this.updateKeetaPermissions(account, permissions, target, origin, pageUrl) });
				}

				case 'keeta_setInfo': {
					await this.assertOriginApproved(origin);
					const info = ensureRecord(params[0], 'Info parameter must be an object');
					const account = ensureString(params[1], 'Account parameter is required');
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					const capabilityToken = this.extractCapabilityToken(params[2]);
					await this.requireCapabilityToken(origin, 'transact', capabilityToken);
					return ({ id: message.id, result: await this.setKeetaInfo(info, account, origin, pageUrl) });
				}

				case 'keeta_getAccountInfo': {
					await this.assertOriginApproved(origin);
					const accountAddress = ensureString(params[0], 'Account address parameter is required');
					return ({ id: message.id, result: await this.getKeetaAccountInfo(accountAddress) });
				}

				case 'keeta_listStorageAccountsByOwner': {
					await this.assertOriginApproved(origin);
					const owner = ensureString(params[0], 'Owner address parameter is required');
					return ({ id: message.id, result: await this.listKeetaStorageAccountsByOwner(owner) });
				}

				case 'keeta_createStorageAccount': {
					await this.assertOriginApproved(origin);
					const name = ensureString(params[0], 'Storage account name is required');
					const description = ensureString(params[1], 'Description parameter is required');
					const metadata = ensureString(params[2], 'Metadata parameter is required');
					const permissions = ensureStringArray(params[3], 'Permissions parameter must be an array of strings');
					await this.ensureCapabilities(origin, pageUrl, ['transact']);
					const capabilityToken = this.extractCapabilityToken(params[4]);
					await this.requireCapabilityToken(origin, 'transact', capabilityToken);
					return ({ id: message.id, result: await this.createKeetaStorageAccount(name, description, metadata, permissions, origin, pageUrl) });
				}

				case 'keeta_getNetworkInfo': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['read']);
					await this.touchOrigin(origin);
					return ({ id: message.id, result: await this.getKeetaNetworkInfo() });
				}

				case 'keeta_getBaseToken': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['read']);
					await this.touchOrigin(origin);
					return ({ id: message.id, result: await this.getKeetaBaseToken() });
				}

				case 'keeta_getAccountState': {
					await this.assertOriginApproved(origin);
					await this.ensureCapabilities(origin, pageUrl, ['read']);
					const accountParam = ensureString(params[0], 'Account address parameter is required');
					const accountAddress = normalizeAccountPublicKey(accountParam);
					if (!accountAddress) {
						throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid account address provided'));
					}

					try {
						const { client } = await this.getUserClient();
						const accountRef = KeetaNet.lib.Account.fromPublicKeyString(accountAddress);
						const state = await client.state({ account: accountRef });

						await this.touchOrigin(origin);

						const balances = Array.isArray(state?.balances)
							? state.balances.map((entry: unknown) => {
								const record: unknown = entry;
								const tokenRef = isObject(record) ? (record['token'] ?? record['account'] ?? record['address'] ?? null) : null;
								const decimalPlacesRaw = isObject(record) ? record['decimalPlaces'] : undefined;
								const decimalPlaces = typeof decimalPlacesRaw === 'number' ? Math.trunc(decimalPlacesRaw) : null;
								const balanceRaw = isObject(record) ? (record['balance'] ?? record['amount'] ?? 0n) : 0n;
								const metadataRaw = isObject(record) ? record['metadata'] : undefined;
								return ({
									token: toTokenAddressString(tokenRef),
									balance: normaliseBigIntString(balanceRaw),
									decimalPlaces,
									metadata: typeof metadataRaw === 'string' ? metadataRaw : null
								});
							})
							: [];

						return ({
							id: message.id,
							result: {
								account: accountAddress,
								info: state?.info ?? null,
								metadata: state?.info?.metadata ?? null,
								balances,
								raw: state
							}
						});
					} catch (error) {
						secureLogger.error('Failed to get account state:', error);
						throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to fetch account state'));
					}
				}

				case 'keeta_getHistory':
				case 'keeta_getActivity': {
					throw (makeSerializedError(
						KETA_ERROR_CODES.UNSUPPORTED_METHOD,
						'History API has been removed. Use Keeta SDK ledger history instead.'
					));
				}

				default:
					throw (makeSerializedError(KETA_ERROR_CODES.UNSUPPORTED_METHOD, `Unsupported method: ${method}`));
			}
		} catch (error) {
			secureLogger.error('RPC request failed for method:', method, error);
			throw (error);
		}
	}

	private normalizeError(error: unknown): SerializedKeetaError {
		if (isSerializedError(error)) {
			return (error);
		}

		if (error instanceof Error) {
			return (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
		}

		return (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unknown error'));
	}

	private async ensureOriginApproval(
		origin: string,
		pageUrl: string | null,
		requestedCapabilities: KeetaCapability[] = ['read', 'transact']
	): Promise<void> {
		this.ensureOriginIsAllowlisted(origin);
		const readCap: KeetaCapability = 'read';
		const normalizedCapabilities: KeetaCapability[] = Array.from(new Set([readCap, ...requestedCapabilities]));

		// Check if origin is already approved with a small retry mechanism to handle race conditions
		let isApproved = await this.isOriginApproved(origin);

		if (!isApproved) {
			// Small delay to allow for any pending approval operations to complete
			await new Promise(resolve => setTimeout(resolve, 100));
			isApproved = await this.isOriginApproved(origin);
		}

		if (isApproved) {
			// If wallet is locked, open unlock screen first before proceeding
			const lockedState = await this.getWalletLockedState();
			if (lockedState === true) {
				await this.openWalletWindow(true);
				await this.waitForWalletUnlock();
			}

			await this.touchOrigin(origin);
			await this.ensureCapabilities(origin, pageUrl, normalizedCapabilities);
			return;
		}

		// Wait for the approval flow to complete before proceeding
		await this.promptForApproval(origin, pageUrl, {
			requestedCapabilities: normalizedCapabilities,
			reason: 'connect'
		});

		// Only proceed if the origin is actually approved after the flow
		if (await this.isOriginApproved(origin)) {
			await this.touchOrigin(origin);
			await this.broadcastStateToOrigin(origin);
		} else {
			throw (makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'User rejected the request'));
		}
	}

	private async assertOriginApproved(origin: string): Promise<void> {
		this.ensureOriginIsAllowlisted(origin);
		if (!(await this.isOriginApproved(origin))) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Origin is not authorized'));
		}
		await this.touchOrigin(origin);
	}

	private async promptForApproval(
		origin: string,
		pageUrl: string | null,
		options?: { requestedCapabilities?: KeetaCapability[]; reason?: PendingOriginApprovalReason }
	): Promise<void> {
		// Double-check if origin is already approved before starting approval flow
		// BUT only skip for connection approvals, not capability approvals
		const isAlreadyApproved = await this.isOriginApproved(origin);
		if (isAlreadyApproved && options?.reason !== 'capability') {
			return;
		}

		const existingFlow = this.approvalsInFlight.get(origin);
		if (existingFlow) {
			await existingFlow;
			return;
		}

		const flow = this.runApprovalFlow(origin, pageUrl, options);
		this.approvalsInFlight.set(origin, flow);

		try {
			await flow;
		} finally {
			this.approvalsInFlight.delete(origin);
		}
	}

	private async runApprovalFlow(
		origin: string,
		pageUrl: string | null,
		options?: { requestedCapabilities?: KeetaCapability[]; reason?: PendingOriginApprovalReason }
	): Promise<void> {
		const lockedState = await this.getWalletLockedState();

		const defaultCapabilities: KeetaCapability[] = ['read', 'transact'];
		const requestedCapabilities: KeetaCapability[] = Array.from(
			new Set(options?.requestedCapabilities ?? defaultCapabilities)
		);
		const reason: PendingOriginApprovalReason = options?.reason ?? 'connect';
		const approval = await this.addPendingOriginApproval(origin, pageUrl, requestedCapabilities, reason);

		try {
			await this.openWalletWindow(lockedState === true);
			await this.waitForWalletUnlock();
			await this.waitForApprovalDecision(approval.id);
		} finally {
			this.pendingApprovalDecisions.delete(approval.id);
			await this.removePendingOriginApproval(approval.id);
		}
	}

	private async getWalletLockedState(): Promise<boolean | null> {
		try {
			const result = await chrome.storage.local.get([SESSION_STORAGE_KEY]);
			const raw = result[SESSION_STORAGE_KEY];
			if (isObject(raw) && typeof raw.isLocked === 'boolean') {
				return (raw.isLocked);
			}
		} catch {
			secureLogger.warn('[KeetaWallet] Failed to read wallet session state');
		}
		return (null);
	}

	private async waitForWalletUnlock(): Promise<void> {
		const deadline = Date.now() + APPROVAL_TIMEOUT_MS;
		while (Date.now() < deadline) {
			const locked = await this.getWalletLockedState();
			if (locked === false || locked === null) {
				return;
			}
			await this.delay(UNLOCK_CHECK_INTERVAL_MS);
		}

		secureLogger.warn('[KeetaWallet] Timed out waiting for wallet unlock.');
		throw (makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'Wallet unlock timed out'));
	}

	private async openWalletWindow(forUnlock: boolean): Promise<void> {
		const reason = forUnlock ? 'unlock prompt' : 'connection approval';

		// Check if side panel is already open - no need to open anything else
		if (await this.hasActiveSidePanel()) {
			return;
		}

		// Check if user prefers side panel mode
		let prefersSidePanel = false;
		try {
			const settings = await getWalletSettings();
			prefersSidePanel = settings.defaultLayout === 'sidepanel';
		} catch {
			secureLogger.warn('[KeetaWallet] Failed to read wallet settings');
		}

		// If side panel mode, try to open side panel first
		if (prefersSidePanel && chrome.sidePanel && chrome.windows) {
			try {
				const browserWindow = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
				if (browserWindow.id !== undefined) {
					await chrome.sidePanel.open({ windowId: browserWindow.id });
					return;
				}
			} catch {
				secureLogger.warn('[KeetaWallet] Failed to open side panel');
				// Fall through to popup as a safe fallback when side panel API fails
			}
		}

		// Popup mode: existing popup logic
		const popupUrl = chrome.runtime.getURL(POPUP_PAGE_PATH);

		const popupAlreadyOpen = await this.hasActiveWalletPopup();
		if (popupAlreadyOpen) {
			const focusedStandalone = await this.focusStandaloneWalletPopup(reason);
			if (focusedStandalone) {
				return;
			}

			if (await this.focusExistingWalletTab(popupUrl, reason)) {
				return;
			}
		}

		if (chrome.action?.openPopup) {
			try {
				await chrome.action.openPopup();
				return;
			} catch {
				secureLogger.warn('[KeetaWallet] chrome.action.openPopup failed');

				const hasPopup = await this.hasActiveWalletPopup();
				if (hasPopup) {
					return;
				}
			}
		} else {
			secureLogger.warn('[KeetaWallet] chrome.action.openPopup not available; attempting fallback strategies.');
		}

		if (await this.focusExistingWalletTab(popupUrl, reason)) {
			return;
		}

		// Fallback to standalone popup window if all else fails
		secureLogger.info('[WALLET_WINDOW] Creating standalone popup window as fallback');
		await this.openStandalonePopupWindow(popupUrl, reason);
	}

	private async hasActiveWalletPopup(): Promise<boolean> {
		const popupUrl = chrome.runtime.getURL(POPUP_PAGE_PATH);

		// Check stored window reference first
		if (this.walletPopupWindowId !== null) {
			try {
				const windowInfo = await chrome.windows.get(this.walletPopupWindowId);
				if (windowInfo) {
					return (true);
				}
			} catch {
				this.walletPopupWindowId = null;
				this.walletPopupTabId = null;
			}
		}

		// Enhanced detection for in-browser popups
		const getContexts = Reflect.get(chrome.runtime, 'getContexts');
		if (isGetContexts(getContexts)) {
			try {
				const contexts = await getContexts({ contextTypes: ['POPUP'] });
				if (contexts.some((context) => context.documentUrl?.startsWith(popupUrl))) {
					return (true);
				}
			} catch {
				void 0;
			}
		}

		// Check extension views (legacy method)
		if (typeof chrome.extension?.getViews === 'function') {
			try {
				const views = chrome.extension.getViews({ type: 'popup' });
				if (views.some((view) => view?.location?.href?.startsWith(popupUrl))) {
					return (true);
				}
			} catch {
				void 0;
			}
		}

		// Additional check: Look for any open windows with the popup URL
		try {
			const windows = await chrome.windows.getAll({ populate: true });
			const popupWindows = windows.filter(window =>
				window.tabs?.some(tab => tab.url?.startsWith(popupUrl))
			);
			if (popupWindows.length > 0) {
				return (true);
			}
		} catch {
			void 0;
		}
		return (false);
	}

	/**
	 * Check if a side panel is currently open for this extension.
	 * Uses chrome.runtime.getContexts API (Chrome 116+) to detect SIDE_PANEL contexts.
	 */
	private async hasActiveSidePanel(): Promise<boolean> {
		// Use runtime.getContexts to detect SIDE_PANEL contexts (Chrome 116+)
		const getContexts = Reflect.get(chrome.runtime, 'getContexts');
		if (isGetContexts(getContexts)) {
			try {
				const contexts = await getContexts({ contextTypes: ['SIDE_PANEL'] });
				// If any side panel context exists, it's our extension's side panel
				if (contexts.length > 0) {
					return (true);
				}
			} catch {
				void 0;
			}
		}
		return (false);
	}

	private async focusExistingWalletTab(popupUrl: string, _ignoreReason: string): Promise<boolean> {
		try {
			const tabs = await chrome.tabs.query({ url: `${popupUrl}*` });
			const targetTab = tabs[0];
			if (targetTab) {
				if (typeof targetTab.windowId === 'number') {
					await chrome.windows.update(targetTab.windowId, { focused: true });
					this.walletPopupWindowId = targetTab.windowId;
				}
				if (typeof targetTab.id === 'number') {
					await chrome.tabs.update(targetTab.id, { active: true });
					this.walletPopupTabId = targetTab.id;
				}
				return (true);
			}
		} catch {
			secureLogger.warn('[KeetaWallet] Unable to query existing wallet tabs');
		}

		return (false);
	}

	private async openStandalonePopupWindow(popupUrl: string, _ignoreReason: string): Promise<void> {
		try {
			const createdWindow = await chrome.windows.create({
				url: popupUrl,
				focused: true,
				type: 'popup',
				width: 360,
				height: 600
			});
			this.walletPopupWindowId = typeof createdWindow?.id === 'number' ? createdWindow.id : null;
			const createdTab = createdWindow?.tabs?.[0];
			this.walletPopupTabId = typeof createdTab?.id === 'number' ? createdTab.id : null;
		} catch {
			secureLogger.error('[KeetaWallet] Failed to create wallet popup window');
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to present wallet window'));
		}
	}

	private async focusStandaloneWalletPopup(_ignoreReason: string): Promise<boolean> {
		if (this.walletPopupWindowId === null) {
			return (false);
		}

		try {
			await chrome.windows.update(this.walletPopupWindowId, { focused: true });
			if (this.walletPopupTabId !== null) {
				try {
					await chrome.tabs.update(this.walletPopupTabId, { active: true });
				} catch {
					this.walletPopupTabId = null;
				}
			}
			return (true);
		} catch {
			this.walletPopupWindowId = null;
			this.walletPopupTabId = null;
			return (false);
		}
	}

	private async delay(ms: number): Promise<void> {
		await new Promise((resolve) => setTimeout(resolve, ms));
	}

	private async requireTrustedContentSender(
		sender: chrome.runtime.MessageSender,
		message: { origin?: string }
	): Promise<void> {
		// 1) Sender must be our own content script, not an external extension
		if (sender.id !== chrome.runtime.id) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Untrusted sender'));
		}

		// 2) Sender must be associated with a tab (no extension pages / popups)
		if (!sender.tab || typeof sender.tab.id !== 'number') {
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Sender is not a tab'));
		}

		// 3) Ensure we have a concrete origin from the sender
		if (typeof sender.origin !== 'string' || sender.origin.trim().length === 0) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Missing sender origin'));
		}

		const senderOrigin = sender.origin;

		// 4) Basic protocol-level validation + dev HTTP whitelist
		if (senderOrigin.startsWith('https://')) {
			// Production HTTPS origin - allowed at this stage; final allowlisting is enforced separately
		} else if (senderOrigin.startsWith('http://')) {
			// Development HTTP origin - must be an explicit dev origin
			if (!DEV_ORIGINS.has(senderOrigin)) {
				throw (makeSerializedError(
					KETA_ERROR_CODES.UNAUTHORIZED,
					`HTTP origin not in development whitelist: ${senderOrigin}`
				));
			}
		} else {
			// Disallow file://, chrome-extension://, and other schemes for dapp traffic
			throw (makeSerializedError(
				KETA_ERROR_CODES.UNAUTHORIZED,
				'Origin protocol not allowed'
			));
		}

		// 5) Enforce top-level frame only
		if (sender.frameId !== undefined && sender.frameId !== 0) {
			throw (makeSerializedError(
				KETA_ERROR_CODES.UNAUTHORIZED,
				'Only top-level frames may access Keeta provider'
			));
		}

		// 6) Cross-check claimed message.origin against the sender origin
		if (message.origin && message.origin !== senderOrigin) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Origin mismatch'));
		}

		// 7) Cross-check sender.url / tab.url with the origin
		const urlCandidates = new Set<string>();
		if (typeof sender.url === 'string') {
			urlCandidates.add(sender.url);
		}
		if (typeof sender.tab.url === 'string') {
			urlCandidates.add(sender.tab.url);
		}

		let hasMatchingUrl = false;
		for (const candidate of urlCandidates) {
			try {
				const parsed = new URL(candidate);
				if (parsed.origin === senderOrigin) {
					hasMatchingUrl = true;
					break;
				}
			} catch {
				// Ignore malformed URLs and continue checking
			}
		}

		// 8) If runtime contexts API is available, use it as an additional cross-check
		const getContexts = Reflect.get(chrome.runtime, 'getContexts');
		if (!hasMatchingUrl && isGetContexts(getContexts)) {
			try {
				const contexts = await getContexts({ contextTypes: ['TAB'] });
				for (const context of contexts) {
					const documentUrl = context.documentUrl;
					if (!documentUrl) { continue; }
					try {
						const parsed = new URL(documentUrl);
						if (parsed.origin === senderOrigin) {
							hasMatchingUrl = true;
							break;
						}
					} catch {
						// Ignore malformed URLs
					}
				}
			} catch {
				// If getContexts fails, fall back to the basic checks above
			}
		}

		if (!hasMatchingUrl) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Sender URL does not match origin'));
		}
	}

	/**
	 * Gates the extension-control messages that grant approvals, resolve pending
	 * requests and revoke origins. sender.id alone is not sufficient: this
	 * extension's own content scripts run on every website and carry the same id,
	 * so an id-only check would accept these messages from a page context.
	 *
	 * The discriminator is the origin, not sender.tab. The approval UI itself is
	 * opened with chrome.windows.create({type:'popup'}) and its page reports a
	 * tab, so rejecting tab senders would block every approve/reject the user
	 * makes from that window. A content script instead carries its host page's
	 * origin, which fails the chrome-extension:// check below.
	 */
	private async requireTrustedExtensionSender(sender: chrome.runtime.MessageSender): Promise<void> {
		const untrusted = makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Untrusted sender');

		if (!sender.id || sender.id !== chrome.runtime.id) {
			throw (untrusted);
		}

		const candidate = sender.origin ?? sender.url;
		if (!candidate) {
			throw (untrusted);
		}

		let url: URL;
		try {
			url = new URL(candidate);
		} catch {
			throw (untrusted);
		}

		if (url.protocol !== 'chrome-extension:' || url.host !== chrome.runtime.id) {
			throw (untrusted);
		}
	}

	private isOriginAllowlisted(origin: string): boolean {
		return (checkOriginAllowlisted(origin, ORIGIN_RULES));
	}

	private ensureOriginIsAllowlisted(origin: string): void {
		if (!this.isOriginAllowlisted(origin)) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Origin is not allowlisted'));
		}
	}

	/**
	 * Derives the caller's origin from the sender only. The page-claimed origin
	 * is never a fallback here: requireTrustedContentSender has already proven
	 * sender.origin is present and matches what the page claimed, so accepting
	 * page-supplied input would only matter if that check were ever relaxed —
	 * at which point it would be an origin-spoofing hole.
	 */
	private extractSenderOrigin(sender: chrome.runtime.MessageSender): string {
		if (typeof sender.origin === 'string' && sender.origin.length > 0) {
			return (sender.origin);
		}
		if (typeof sender.url === 'string') {
			try {
				return (new URL(sender.url).origin);
			} catch {
				// ignore
			}
		}
		throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Unable to determine sender origin'));
	}

	private extractSenderPageUrl(sender: chrome.runtime.MessageSender, fallback?: string): string | null {
		const candidates = new Set<string>();
		if (typeof sender.url === 'string') {
			candidates.add(sender.url);
		}
		if (typeof sender.tab?.url === 'string') {
			candidates.add(sender.tab.url);
		}

		for (const candidate of candidates) {
			const normalized = this.normalizeTrustedPageUrl(candidate, sender.origin);
			if (normalized) {
				return (normalized);
			}
		}

		if (typeof fallback === 'string' && fallback.trim().length > 0) {
			secureLogger.warn('[KeetaWallet] Ignoring untrusted pageUrl provided by dapp message:', {
				claimedPageUrl: fallback,
				origin: sender.origin
			});
		}

		return (null);
	}

	private normalizeTrustedPageUrl(candidate: string, expectedOrigin?: string): string | null {
		try {
			const parsed = new URL(candidate);
			if (expectedOrigin && parsed.origin !== expectedOrigin) {
				return (null);
			}

			return (`${parsed.origin}${parsed.pathname}${parsed.search}`);
		} catch {
			return (null);
		}
	}

	private async getSiteStatusResponse(origin: string): Promise<BackgroundResponse> {
		try {
			// Add timeout protection to prevent hanging
			const timeoutPromise = new Promise<never>((_, reject) => {
				setTimeout(() => reject(new Error('Site status request timeout')), 5000);
			});

			const state = await Promise.race([
				this.getSiteStatus(origin),
				timeoutPromise
			]);

			return ({ id: 0, result: state });
		} catch (error) {
			secureLogger.error('Error getting site status:', error);
			return ({
				id: 0,
				error: makeSerializedError(
					KETA_ERROR_CODES.UNKNOWN_ERROR,
					error instanceof Error ? error.message : 'Failed to get site status'
				)
			});
		}
	}

	private async getSiteStatus(origin: string): Promise<KeetaProviderState> {
		const [network, accounts, approved, isLocked] = await Promise.all([
			this.getNetwork(),
			this.getAccounts(),
			this.isOriginApproved(origin),
			this.getWalletLockedState()
		]);

		const locked = isLocked ?? true;
		return ({
			isConnected: approved && accounts.length > 0,
			selectedAddress: approved && accounts.length > 0 ? accounts[0] : null,
			network: this.getNetworkNameFromChainId(network.chainId),
			chainId: network.chainId,
			isLocked: locked, // Default to locked for security
			isUnlocked: !locked
		});
	}

	private async getNetwork(): Promise<KeetaNetwork> {
		const result = await chrome.storage.local.get(['network']);
		const storedValue = result.network;
		let networkName: KeetaNetworkName = 'test';
		if (typeof storedValue === 'string') {
			try {
				networkName = parseNetworkName(storedValue);
			} catch {
				// Fallback to test network if an unsupported value (like legacy "dev") is encountered
				networkName = 'test';
			}
		}

		return (this.buildNetworkInfo(networkName));
	}

	private buildNetworkInfo(network: KeetaNetworkName): KeetaNetwork {

		const map: { [key in KeetaNetworkName]: KeetaNetwork } = {
			test: {
				chainId: NETWORK_CHAIN_IDS.test,
				name: 'Keeta Test Network',
				rpcUrl: '', // Keeta uses SDK-based connections, not RPC endpoints
				blockExplorerUrl: 'https://explorer.test.keeta.com'
			},
			main: {
				chainId: NETWORK_CHAIN_IDS.main,
				name: 'Keeta Main Network',
				rpcUrl: '', // Keeta uses SDK-based connections, not RPC endpoints
				blockExplorerUrl: 'https://explorer.keeta.com'
			}
		};
		return (map[network]);
	}

	private getNetworkNameFromChainId(chainId: string): KeetaNetworkName {
		for (const [name, id] of Object.entries(NETWORK_CHAIN_IDS)) {
			if (id === chainId && (name === 'test' || name === 'main')) {
				return (name);
			}
		}
		return ('test');
	}

	private getNetworkNameFromChainParams(params: unknown): KeetaNetworkName {
		if (!isObject(params) || typeof params.chainId !== 'string') {
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid chain switch parameters'));
		}
		return (this.getNetworkNameFromChainId(params.chainId));
	}

	private async switchNetwork(network: KeetaNetworkName): Promise<void> {
		// Validate network before switching
		if (network !== 'test' && network !== 'main') {
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unsupported network'));
		}

		await chrome.storage.local.set({ network });
	}

	private async getAccounts(): Promise<string[]> {
		const result = await chrome.storage.local.get([SESSION_STORAGE_KEY]);
		const session = result[SESSION_STORAGE_KEY];
		if (session && isObject(session)) {
			const sessionRecord = session;
			const isLocked =
				typeof sessionRecord.isLocked === 'boolean' ? (sessionRecord.isLocked) : false;

			if (!isLocked && isObject(sessionRecord.account)) {
				const accountRecord = sessionRecord.account;
				if (typeof accountRecord.publicKeyString === 'string') {
					return ([accountRecord.publicKeyString]);
				}
			}
		}
		return ([]);
	}

	private async getBalance(address: string): Promise<string> {
		try {
			const { client } = await this.getUserClient();
			const token = toTokenAddressString(address) ?? toTokenAddressString(client.baseToken);
			if (!token) {
				return ('0x0');
			}
			const balance = await client.balance(token);
			return (toHexString(balance));
		} catch (error) {
			if (isSerializedError(error)) {
				throw (error);
			}
			secureLogger.error('Failed to get balance:', error);
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Failed to get balance'));
		}
	}

	private async sendTransaction(
		transaction: KeetaTransaction,
		origin: string,
		pageUrl: string | null
	): Promise<string> {
		const risk = this.evaluateTransactionRisk(transaction, origin);
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'transaction',
			transaction,
			...(risk ? { risk } : {})
		});

		try {
			const lockedState = await this.getWalletLockedState();
			await this.openWalletWindow(lockedState === true);
			await this.waitForWalletUnlock();
			const result = await this.waitForRequestCompletion(request.id);
			// Notify Activity tab that a transaction was submitted by a dApp
			try {
				const txHash = typeof result === 'string' && result.length > 0 ? result : null;
				const timestamp = Date.now();
				await chrome.storage.local.set({
					lastTransaction: { kind: 'transaction-submitted', transactionHash: txHash, timestamp },
					lastActivityEvent: { kind: 'transaction-submitted', transactionHash: txHash, timestamp }
				});
			} catch {
				void 0;
			}
			return (result);
		} catch (error) {
			await this.removePendingDappRequest(request.id);
			if (isSerializedError(error)) {
				throw (error);
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process transaction'));
		}
	}

	private async signMessage(message: string, origin: string, pageUrl: string | null): Promise<string> {
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'signMessage',
			message
		});

		try {
			const lockedState = await this.getWalletLockedState();
			await this.openWalletWindow(lockedState === true);
			await this.waitForWalletUnlock();
			return (await this.waitForRequestCompletion(request.id));
		} catch (error) {
			await this.removePendingDappRequest(request.id);
			if (isSerializedError(error)) {
				throw (error);
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process signature request'));
		}
	}

	private async signBlock(blockData: unknown, origin: string, pageUrl: string | null): Promise<string> {
		const summary = this.buildBlockSigningSummary(blockData)
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'signBlock',
			message: summary.message,
			blockData: summary.blockData,
			truncated: summary.truncated
		})

		try {
			const lockedState = await this.getWalletLockedState()
			await this.openWalletWindow(lockedState === true)
			await this.waitForWalletUnlock()
			return (await this.waitForRequestCompletion(request.id))
		} catch (error) {
			await this.removePendingDappRequest(request.id)
			if (isSerializedError(error)) {
				throw (error)
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message))
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process block signature request'))
		}
	}

	private parseAmountToBigInt(amount: string): bigint | null {
		try {
			return (parseAndValidateAmount(amount, 9)); // 9 decimals for KTA
		} catch (error) {
			secureLogger.error('Amount parsing failed:', error);
			return (null);
		}
	}

	private formatRawAmount(amount: bigint): string {
		const scale = 9n;
		const divisor = 10n ** scale;
		const whole = amount / divisor;
		const fraction = amount % divisor;
		if (fraction === 0n) {
			return (whole.toString());
		}
		const fractionStr = fraction.toString().padStart(Number(scale), '0').replace(/0+$/, '');
		return (`${whole.toString()}.${fractionStr}`);
	}

	private evaluateTransactionRisk(
		transaction: KeetaTransaction,
		origin: string
	): TransactionRiskAssessment | null {
		const factors: string[] = [];
		let level: 'low' | 'medium' | 'high' = 'low';

		if (transaction.data && typeof transaction.data === 'string' && transaction.data.trim().length > 0) {
			level = 'medium';
			factors.push('Smart contract interaction');
		}

		const amountValue = this.parseAmountToBigInt(transaction.amount);
		if (amountValue !== null) {
			const highValueThreshold = 5_000_000_000_000n; // ~5,000 KTA with 9 decimals
			if (amountValue >= highValueThreshold) {
				level = 'high';
				factors.push('High-value transfer');
			}
		}

		if (origin?.startsWith('http://')) {
			if (level === 'low') {
				level = 'medium';
			}
			factors.push('Insecure origin (http)');
		}

		if (factors.length === 0) {
			return (null);
		}

		return ({
			level,
			message: factors.join(' • ')
		} satisfies TransactionRiskAssessment);
	}


	private extractFeeFromBlocks(blocks: readonly BlockInstance[]): bigint | null {
		for (const block of blocks) {
			if (!block) {
				continue;
			}

			const maybeFee: unknown = Reflect.get(block, 'fee');
			if (typeof maybeFee === 'bigint') {
				return (maybeFee);
			}
			if (typeof maybeFee === 'number') {
				return (BigInt(maybeFee));
			}
			if (typeof maybeFee === 'string') {
				try {
					return (BigInt(maybeFee));
				} catch {
					// Ignore parsing errors and continue searching
				}
			}
		}

		return (null);
	}

	// Native Keeta SDK Methods
	private async getKeetaAccount(): Promise<unknown> {
		try {
			const result = await chrome.storage.local.get([SESSION_STORAGE_KEY]);
			const session: unknown = result[SESSION_STORAGE_KEY];

			if (!isObject(session)) {
				throw (new Error('No active session or account available'));
			}

			const accountValue: unknown = Reflect.get(session, 'account');
			let publicKeyString: string | null = null;

			if (typeof accountValue === 'string') {
				publicKeyString = accountValue;
			} else if (isObject(accountValue)) {
				const pkCandidate: unknown = Reflect.get(accountValue, 'publicKeyString');
				if (typeof pkCandidate === 'string') {
					publicKeyString = pkCandidate;
				} else if (isObject(pkCandidate)) {
					const toStringFn: unknown = Reflect.get(pkCandidate, 'toString');
					if (typeof toStringFn === 'function') {
						publicKeyString = String(toStringFn.call(pkCandidate));
					}
				}
			}

			if (!publicKeyString) {
				throw (new Error('No account address available in session'));
			}

			const networkRaw: unknown = Reflect.get(session, 'network');
			const network = typeof networkRaw === 'string' ? networkRaw : 'test';

			return ({
				publicKeyString,
				network
			});
		} catch (error) {
			secureLogger.error('Failed to get Keeta account:', error);
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Failed to get account'));
		}
	}

	private getCachedBalance(origin: string, address: string): string | undefined {
		const originCache = this.balanceCache.get(origin);
		return (originCache?.get(address));
	}

	private setCachedBalance(origin: string, address: string, balance: string): void {
		let originCache = this.balanceCache.get(origin);
		if (!originCache) {
			originCache = new Map<string, string>();
			this.balanceCache.set(origin, originCache);
		}
		originCache.set(address, balance);
	}

	private getCachedAllBalances(origin: string): unknown[] | undefined {
		return (this.allBalancesCache.get(origin));
	}

	private setCachedAllBalances(origin: string, balances: unknown[]): void {
		this.allBalancesCache.set(origin, balances);
	}

	private async ensureWalletUnlockedForBalances(): Promise<void> {
		try {
			const lockedState = await this.getWalletLockedState();
			if (lockedState === true) {
				await this.openWalletWindow(true);
				await this.waitForWalletUnlock();
			}
		} catch (error) {
			secureLogger.warn('Failed to unlock wallet for balance query:', error);
		}
	}

	private extractErrorMessage(error: unknown): string | null {
		if (error instanceof Error && typeof error.message === 'string') {
			return (error.message);
		}
		if (typeof error === 'string') {
			return (error);
		}
		if (isObject(error)) {
			const message = Reflect.get(error, 'message');
			if (typeof message === 'string') {
				return (message);
			}
		}
		return (null);
	}

	private isDynamicImportError(error: unknown): boolean {
		const message = this.extractErrorMessage(error);
		if (!message) {
			return (false);
		}
		return (message.includes('import() is disallowed') || message.includes('ServiceWorkerGlobalScope'));
	}

	private async getFallbackBaseTokenBalance(): Promise<{ token: string; raw: string } | null> {
		try {
			const { client } = await this.getUserClient();
			const baseTokenAddress = toTokenAddressString(client.baseToken);
			if (!baseTokenAddress) {
				return (null);
			}
			const balance = await client.balance(baseTokenAddress);
			return ({ token: baseTokenAddress, raw: balance.toString() });
		} catch (error) {
			secureLogger.error('Fallback balance retrieval failed:', error);
			return (null);
		}
	}

	private async withDynamicImportFallback<T>(
		context: string,
		primary: () => Promise<T>,
		fallback: () => Promise<T | null>
	): Promise<T> {
		try {
			return (await primary());
		} catch (error) {
			if (!this.isDynamicImportError(error)) {
				throw (error);
			}

			secureLogger.warn(`${context}: Dynamic import unavailable in Service Worker, attempting fallback path`);
			try {
				const fallbackResult = await fallback();
				if (fallbackResult !== null) {
					return (fallbackResult);
				}
			} catch (fallbackError) {
				secureLogger.error(`${context}: Fallback balance retrieval failed`, fallbackError);
			}

			throw (error);
		}
	}

	private async getKeetaBalance(address: string): Promise<string> {
		try {
			return (await this.withDynamicImportFallback(
				'getKeetaBalance',
				async () => {
					const { client } = await this.getUserClient();
					const token = toTokenAddressString(address) ?? toTokenAddressString(client.baseToken);
					if (!token) {
						return ('0');
					}
					const balance = await client.balance(token);
					return (balance.toString());
				},
				async () => {
					const fallback = await this.getFallbackBaseTokenBalance();
					return (fallback?.raw ?? null);
				}
			));
		} catch (error) {
			if (isSerializedError(error)) {
				throw (error);
			}
			secureLogger.error('Failed to get Keeta balance:', error);
			throw (makeSerializedError(KETA_ERROR_CODES.BALANCE_UNAVAILABLE, 'Unable to determine balance'));
		}
	}

	private async getAllKeetaBalances(): Promise<unknown[]> {
		try {
			return (await this.withDynamicImportFallback(
				'getAllKeetaBalances',
				async () => {
					const { client } = await this.getUserClient();
					const balances = await client.allBalances();

					return (await Promise.all(
						balances.map(async (entry: unknown) => {
							if (!isObject(entry)) { return (null); }
							const token = Reflect.get(entry, 'token');
							const tokenAddress = toTokenAddressString(token);
							let metadata: string | undefined;
							if (tokenAddress) {
								try {
									const tokenAccountRef = KeetaNet.lib.Account.fromPublicKeyString(tokenAddress);
									const tokenState = await client.state({ account: tokenAccountRef });
									metadata = tokenState.info?.metadata;
								} catch (metadataError) {
									secureLogger.warn(`Failed to fetch metadata for token ${tokenAddress}:`, metadataError);
								}
							}

							const balance = Reflect.get(entry, 'balance');
							return ({
								token: tokenAddress,
								balance: normaliseBigIntString(balance),
								metadata
							});
						})
					));
				},
				async () => {
					const fallback = await this.getFallbackBaseTokenBalance();
					if (!fallback) {
						return (null);
					}
					return ([
						{
							token: fallback.token,
							balance: normaliseBigIntString(fallback.raw),
							metadata: undefined
						}
					]);
				}
			));
		} catch (error) {
			if (isSerializedError(error)) {
				throw (error);
			}
			secureLogger.error('Failed to get all Keeta balances:', error);
			throw (makeSerializedError(KETA_ERROR_CODES.BALANCE_UNAVAILABLE, 'Unable to enumerate balances'));
		}
	}

	private async getNormalizedTokenBalances(): Promise<unknown[]> {
		try {
			const { client } = await this.getUserClient();
			const raw = await client.allBalances();

			const baseToken = client.baseToken;
			const baseTokenAddress = toTokenAddressString(baseToken);

			const entries = await Promise.all(
				raw.map(async (entry: unknown) => {
					if (!isObject(entry)) { return (null); }
					const token = Reflect.get(entry, 'token');
					const balance = Reflect.get(entry, 'balance');

					const tokenAddress = toTokenAddressString(token) ?? '';
					const balanceStr = normaliseBigIntString(balance);
					let metadata: string | undefined;

					try {
						if (tokenAddress) {
							const tokenAccountRef = KeetaNet.lib.Account.fromPublicKeyString(tokenAddress);
							const tokenState = await client.state({ account: tokenAccountRef });
							metadata = tokenState?.info?.metadata;
						}
					} catch {
						metadata = undefined;
					}

					const { decimalPlaces, fieldType } = extractDecimalsAndFieldTypeFromMetadata(metadata);
					let infoName: string | undefined;
					let infoTicker: string | undefined;
					try {
						// Reuse tokenState if available in closure, otherwise query again for safety
						if (tokenAddress) {
							const tokenAccountRef = KeetaNet.lib.Account.fromPublicKeyString(tokenAddress);
							const state = await client.state({ account: tokenAccountRef });
							const info: unknown = isObject(state) ? Reflect.get(state, 'info') : undefined;
							const maybeName: unknown = isObject(info) ? (Reflect.get(info, 'name') ?? Reflect.get(info, 'displayName')) : undefined;
							const infoTickerValue: unknown = isObject(info) ? Reflect.get(info, 'ticker') : undefined;
							if (typeof maybeName === 'string') { infoName = maybeName; }
							if (typeof infoTickerValue === 'string' && infoTickerValue.length > 0) { infoTicker = infoTickerValue; }
						}
					} catch {
						// ignore info fallback failures
					}
					const displayNameCandidate = getTokenDisplayName(metadata);
					const infoNameCandidate = infoName;
					let name =
						typeof displayNameCandidate === 'string' && displayNameCandidate.length > 0
							? displayNameCandidate
							: (typeof infoNameCandidate === 'string' && infoNameCandidate.length > 0
								? infoNameCandidate
								: '');

					const displayTickerCandidate = getTokenTicker(metadata);
					const infoTickerCandidate = infoTicker;
					let ticker =
						typeof displayTickerCandidate === 'string' && displayTickerCandidate.length > 0
							? displayTickerCandidate
							: (typeof infoTickerCandidate === 'string' && infoTickerCandidate.length > 0
								? infoTickerCandidate
								: '');

					const isBase = baseTokenAddress && tokenAddress === baseTokenAddress;
					let finalDecimalPlaces = decimalPlaces;
					const finalField: 'decimalPlaces' = fieldType;
					if (isBase) {
						finalDecimalPlaces = 9;
						if (!ticker) { ticker = 'KTA'; }
						if (!name) { name = 'Keeta Token'; }
					}

					if (!name) { name = `Token ${tokenAddress.slice(-8)}`; }
					if (!ticker) { ticker = tokenAddress.slice(-4).toUpperCase(); }

					let formattedAmount = balanceStr;
					try {
						const amountBig = BigInt(balanceStr);
						formattedAmount = formatTokenAmountWithCommas(amountBig, finalDecimalPlaces);
					} catch {
						// keep raw string
					}

					let icon: string | undefined;
					const kisIcon = getTokenIconFromMetadata(metadata);
					if (kisIcon) {
						icon = getTokenIconDataUrl(kisIcon) || undefined;
					} else if (isBase) {
						const baseIcon = getBaseTokenIcon();
						icon = baseIcon ? getTokenIconDataUrl(baseIcon) || undefined : undefined;
					}

					return ({
						token: tokenAddress,
						name,
						ticker,
						decimalPlaces: finalDecimalPlaces,
						fieldType: finalField,
						balance: balanceStr,
						formattedAmount,
						metadata,
						icon,
						isBaseToken: Boolean(isBase)
					});
				})
			);

			return (entries);
		} catch (error) {
			secureLogger.error('Failed to compute normalized token balances:', error);
			if (isSerializedError(error)) { throw (error); }
			throw (makeSerializedError(KETA_ERROR_CODES.BALANCE_UNAVAILABLE, 'Unable to normalize balances'));
		}
	}



	private async getKeetaHistory(_ignoreAccount: string): Promise<{ records: { [key: string]: unknown }[] }> {
		try {
			const { client } = await this.getUserClient();
			const history = await client.history();
			const records: { [key: string]: unknown }[] = history.map((entry: unknown) => {
				if (!isObject(entry)) { return ({}); }
				return ({
					voteStaple: Reflect.get(entry, 'voteStaple'),
					effects: Reflect.get(entry, 'effects')
				});
			});
			return ({ records });
		} catch (error) {
			secureLogger.error('Failed to get Keeta history:', error);
			return ({ records: [] });
		}
	}

	private async getKeetaChain(): Promise<unknown[]> {
		try {
			const { client } = await this.getUserClient();
			const chain = await client.chain();
			return (chain);
		} catch (error) {
			secureLogger.error('Failed to get Keeta chain:', error);
			return ([]);
		}
	}

	private async getKeetaTokenMetadata(tokenAddress: string): Promise<BuilderTokenMetadata | null> {
		try {
			const { client } = await this.getUserClient();

			const baseTokenAddress = toAccountString(client.baseToken) ?? undefined;

			const tokenAccount = KeetaNet.lib.Account.fromPublicKeyString(tokenAddress);
			const tokenState = await client.state({ account: tokenAccount });

			const rawMetadata = typeof tokenState.info?.metadata === 'string' ? tokenState.info.metadata : undefined;
			const infoName = typeof tokenState.info?.name === 'string' ? tokenState.info.name : '';
			const infoDescription = typeof tokenState.info?.description === 'string' ? tokenState.info.description : '';

			const fetchedMetadata: TokenMetadata | null = rawMetadata
				? null
				: infoName || infoDescription
					? {
						decimalPlaces: 0,
						fieldType: 'decimalPlaces',
						name: infoDescription || infoName || '',
						ticker: infoName || infoDescription || '',
						fullMetadata: undefined
					}
					: null;

			const processed = await processTokenMetadata(
				tokenAddress,
				rawMetadata,
				fetchedMetadata,
				baseTokenAddress
			);

			return ({
				decimalPlaces: processed.decimalPlaces,
				fieldType: processed.fieldType,
				name: processed.name,
				ticker: processed.ticker,
				fullMetadata: processed.metadata ?? undefined,
				metadata: processed.metadata ?? undefined
			} satisfies BuilderTokenMetadata);
		} catch (error) {
			secureLogger.error('Failed to get token metadata:', error);
			return (null);
		}
	}

	private async getKeetaKtaPrice(): Promise<unknown> {
		try {
			return (await this.getKtaPriceFromCoinGecko());
		} catch (error) {
			secureLogger.error('Failed to get Keeta KTA price:', error);
			return (null);
		}
	}

	private async getKtaPriceFromCoinGecko(): Promise<unknown> {
		try {
			const now = Date.now();
			if (ktaPriceCache && now - ktaPriceCacheTimestamp < KTA_PRICE_CACHE_TTL_MS) {
				return (ktaPriceCache);
			}

			const result = await runBackgroundEffect(
				Effect.provide(fetchKtaPriceExtendedEffect, HttpClientServiceLive)
			);

			ktaPriceCache = {
				usd: result.usd,
				usd_24h_change: result.usd_24h_change,
				usd_24h_vol: result.usd_24h_vol,
				usd_market_cap: result.usd_market_cap,
				lastUpdated: result.lastUpdated
			};
			ktaPriceCacheTimestamp = now;

			return (ktaPriceCache);
		} catch (error) {
			secureLogger.error('Failed to get KTA price from CoinGecko:', error);
			return (null);
		}
	}

	private async getKeetaNetwork(): Promise<unknown> {
		try {
			const network = await this.getNetwork();
			return (network);
		} catch (error) {
			secureLogger.error('Failed to get Keeta network:', error);
			return (this.buildNetworkInfo('test'));
		}
	}

	private async sendKeetaTokens(recipient: string, amount: string, token: string, origin: string, pageUrl: string | null): Promise<string> {
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'sendTokens',
			recipient,
			amount,
			token
		});

		try {
			const lockedState = await this.getWalletLockedState();
			await this.openWalletWindow(lockedState === true);
			await this.waitForWalletUnlock();
			const result = await this.waitForRequestCompletion(request.id);
			// Notify Activity tab for dApp-initiated send
			try {
				const txHash = typeof result === 'string' && result.length > 0 ? result : null;
				const timestamp = Date.now();
				await chrome.storage.local.set({
					lastTransaction: { kind: 'transaction-submitted', transactionHash: txHash, timestamp },
					lastActivityEvent: { kind: 'transaction-submitted', transactionHash: txHash, timestamp }
				});
			} catch {
				void 0;
			}
			return (result);
		} catch (error) {
			await this.removePendingDappRequest(request.id);
			if (isSerializedError(error)) {
				throw (error);
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process send tokens request'));
		}
	}

	private async receiveKeetaTokens(sender: string, amount: string, token: string, origin: string, pageUrl: string | null): Promise<string> {
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'receiveTokens',
			sender,
			amount,
			token
		});

		try {
			const lockedState = await this.getWalletLockedState();
			await this.openWalletWindow(lockedState === true);
			await this.waitForWalletUnlock();
			const result = await this.waitForRequestCompletion(request.id);
			// Notify Activity tab for dApp-initiated receive
			try {
				const txHash = typeof result === 'string' && result.length > 0 ? result : null;
				const timestamp = Date.now();
				await chrome.storage.local.set({
					lastTransaction: { kind: 'transaction-submitted', transactionHash: txHash, timestamp },
					lastActivityEvent: { kind: 'transaction-submitted', transactionHash: txHash, timestamp }
				});
			} catch {
				void 0;
			}
			return (result);
		} catch (error) {
			await this.removePendingDappRequest(request.id);
			if (isSerializedError(error)) {
				throw (error);
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process receive tokens request'));
		}
	}

	private async createKeetaToken(
		name: string,
		ticker: string,
		decimalPlaces: number,
		initialSupply: string,
		accessMode: string,
		origin: string,
		pageUrl: string | null
	): Promise<string> {
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'createToken',
			name,
			ticker,
			decimalPlaces,
			initialSupply,
			accessMode
		});

		try {
			const lockedState = await this.getWalletLockedState();
			await this.openWalletWindow(lockedState === true);
			await this.waitForWalletUnlock();
			return (await this.waitForRequestCompletion(request.id));
		} catch (error) {
			await this.removePendingDappRequest(request.id);
			if (isSerializedError(error)) {
				throw (error);
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process create token request'));
		}
	}

	private async modifyKeetaTokenSupply(tokenAddress: string, amount: string, operation: string, origin: string, pageUrl: string | null): Promise<string> {
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'modifyTokenSupply',
			tokenAddress,
			amount,
			operation
		});

		try {
			const lockedState = await this.getWalletLockedState();
			await this.openWalletWindow(lockedState === true);
			await this.waitForWalletUnlock();
			return (await this.waitForRequestCompletion(request.id));
		} catch (error) {
			await this.removePendingDappRequest(request.id);
			if (isSerializedError(error)) {
				throw (error);
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process modify token supply request'));
		}
	}

	private async modifyKeetaTokenBalance(account: string, amount: string, tokenAddress: string, origin: string, pageUrl: string | null): Promise<string> {
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'modifyTokenBalance',
			account,
			amount,
			tokenAddress
		});

		try {
			const lockedState = await this.getWalletLockedState();
			await this.openWalletWindow(lockedState === true);
			await this.waitForWalletUnlock();
			return (await this.waitForRequestCompletion(request.id));
		} catch (error) {
			await this.removePendingDappRequest(request.id);
			if (isSerializedError(error)) {
				throw (error);
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process modify token balance request'));
		}
	}

	private async updateKeetaPermissions(account: string, permissions: string[], target: string | undefined, origin: string, pageUrl: string | null): Promise<string> {
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'updatePermissions',
			account,
			permissions,
			target
		});

		try {
			const lockedState = await this.getWalletLockedState();
			await this.openWalletWindow(lockedState === true);
			await this.waitForWalletUnlock();
			return (await this.waitForRequestCompletion(request.id));
		} catch (error) {
			await this.removePendingDappRequest(request.id);
			if (isSerializedError(error)) {
				throw (error);
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process update permissions request'));
		}
	}

	private async setKeetaInfo(
		info: { [key: string]: unknown },
		account: string,
		origin: string,
		pageUrl: string | null
	): Promise<string> {
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'setInfo',
			info,
			account
		});

		try {
			const lockedState = await this.getWalletLockedState();
			await this.openWalletWindow(lockedState === true);
			await this.waitForWalletUnlock();
			return (await this.waitForRequestCompletion(request.id));
		} catch (error) {
			await this.removePendingDappRequest(request.id);
			if (isSerializedError(error)) {
				throw (error);
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process set info request'));
		}
	}

	private async getKeetaAccountInfo(accountAddress: string): Promise<unknown> {
		try {
			const { client } = await this.getUserClient();
			const accountInfo = await client.client.getAccountInfo(accountAddress);

			// Serialize account info to remove SDK objects
			let type = 'ACCOUNT';
			let owner: string | null = null;
			let signers: string[] = [];

			try {
				const account = KeetaNet.lib.Account.fromPublicKeyString(accountAddress);
				// Token detection via supply in accountInfo
				if (readAccountSupply(accountInfo?.info) !== undefined) {
					type = 'TOKEN';
				}

				// Use ACLs-by-entity to detect storage and multisig roles
				try {
					const acls = await client.listACLsByEntity({ account });
					const aclEntries = Array.isArray(acls) ? acls : [];
					const isStorage = aclEntries.some((acl) => {
						try { return (typeof acl.entity?.isStorage === 'function' ? acl.entity.isStorage() : false); } catch { return (false); }
					});
					if (isStorage) {
						type = 'STORAGE';
						const ownerAcl = aclEntries.find((acl) => Array.isArray(acl.permissions?.base?.flags) && acl.permissions.base.flags.includes('OWNER'));
						owner = ownerAcl ? toTokenAddressString(ownerAcl.principal) : null;
					}

					const signerAcls = aclEntries.filter((acl) => Array.isArray(acl.permissions?.base?.flags) && acl.permissions.base.flags.includes('MULTISIG_SIGNER'));
					if (signerAcls.length > 0) {
						type = type === 'STORAGE' ? 'STORAGE' : 'MULTISIG';
						signers = signerAcls
							.map((acl) => toTokenAddressString(acl.principal))
							.filter((v): v is string => typeof v === 'string');
					}
				} catch {
					void 0;
				}
			} catch {
				// ignore type detection errors
			}

			const accountSupply = readAccountSupply(accountInfo.info);

			const serialized = {
				type,
				owner,
				signers,
				name: accountInfo.info?.name || null,
				description: accountInfo.info?.description || null,
				metadata: accountInfo.info?.metadata || null,
				supply: accountSupply !== undefined ? normaliseBigIntString(accountSupply) : null,
				representative: accountInfo.representative
					? toTokenAddressString(accountInfo.representative)
					: null
			};

			return (serialized);
		} catch (error) {
			secureLogger.error('Failed to get Keeta account info:', error);
			return (null);
		}
	}



	private async listKeetaStorageAccountsByOwner(owner: string): Promise<unknown[]> {
		try {
			const { client } = await this.getUserClient();
			const account = KeetaNet.lib.Account.fromPublicKeyString(owner);
			const entries = await client.listACLsByPrincipal([account]);
			const acls = Array.isArray(entries) ? entries : [];
			return (acls
				.filter((acl) => {
					try {
						return (typeof acl.entity?.isStorage === 'function' ? acl.entity.isStorage() : false);
					} catch {
						return (false);
					}
				})
				.map((acl) => ({
					principal: toTokenAddressString(acl.principal),
					entity: toTokenAddressString(acl.entity),
					target: toTokenAddressString(acl.target),
					permissions: normalisePermissionsFlags(acl.permissions)
				})));
		} catch (error) {
			secureLogger.error('Failed to list Keeta storage accounts by owner:', error);
			return ([]);
		}
	}


	private extractStorageCreationRequestFromBuilder(
		operations: { [key: string]: unknown }[]
	): {
		name: string;
		description: string;
		metadata: string;
		permissions: string[];
		hasUnsupportedOperations: boolean;
	} | null {
		let storageIdentifierCount = 0;
		let name: string | null = null;
		let description = '';
		let metadata = '';
		let permissions: string[] | undefined;
		let hasUnsupportedOperations = false;

		for (const operation of operations) {
			if (!isObject(operation)) {
				continue;
			}

			const type = typeof operation.type === 'string' ? operation.type : '';

			switch (type) {
				case 'generateIdentifier': {
					const algorithm = typeof operation.algorithm === 'string' ? operation.algorithm.toUpperCase() : '';
					if (algorithm === 'STORAGE') {
						storageIdentifierCount += 1;
					}
					break;
				}

				case 'setInfo': {
					const infoCandidate: unknown = Reflect.get(operation, 'info');
					const info = isObject(infoCandidate) ? infoCandidate : null;
					if (info) {
						const candidateNameRaw: unknown = Reflect.get(info, 'name');
						const candidateName = typeof candidateNameRaw === 'string' ? candidateNameRaw.trim() : '';
						if (candidateName) {
							name = candidateName;
						}

						const descriptionRaw: unknown = Reflect.get(info, 'description');
						if (typeof descriptionRaw === 'string') {
							description = descriptionRaw;
						}

						const metadataRaw: unknown = Reflect.get(info, 'metadata');
						if (typeof metadataRaw === 'string' && metadataRaw.trim().length > 0) {
							metadata = metadataRaw;
						}

						const defaultPermissionRaw: unknown = Reflect.get(info, 'defaultPermission');
						const defaultPermission = normalisePermissionsFlags(defaultPermissionRaw);
						if (defaultPermission && defaultPermission.length > 0) {
							permissions = defaultPermission;
						}
					}
					break;
				}

				case 'updatePermissions': {
					const permissionsRaw: unknown = Reflect.get(operation, 'permissions');
					const permissionFlags = normalisePermissionsFlags(permissionsRaw);
					if (permissionFlags && permissionFlags.length > 0) {
						permissions = permissionFlags;
					}
					break;
				}

				default: {
					if (type) {
						hasUnsupportedOperations = true;
					}
					break;
				}
			}
		}

		if (storageIdentifierCount === 0) {
			return (null);
		}

		if (storageIdentifierCount > 1 || !metadata) {
			hasUnsupportedOperations = true;
		}

		return ({
			name: name ?? 'Storage account',
			description,
			metadata,
			permissions: permissions ?? [],
			hasUnsupportedOperations
		});
	}

	private async createKeetaStorageAccount(name: string, description: string, metadata: string, permissions: string[], origin: string, pageUrl: string | null): Promise<string> {
		const request = await this.addPendingDappRequest(origin, pageUrl, {
			requestType: 'createStorageAccount',
			name,
			description,
			metadata,
			permissions
		});

		try {
			const lockedState = await this.getWalletLockedState();
			await this.openWalletWindow(lockedState === true);
			await this.waitForWalletUnlock();
			return (await this.waitForRequestCompletion(request.id));
		} catch (error) {
			await this.removePendingDappRequest(request.id);
			if (isSerializedError(error)) {
				throw (error);
			}
			if (error instanceof Error) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message));
			}
			throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process create storage account request'));
		}
	}

	private async getKeetaNetworkInfo(): Promise<unknown> {
		try {
			const network = await this.getNetwork();
			return ({
				name: network.name,
				chainId: network.chainId,
				displayName: network.name,
				rpcUrl: network.rpcUrl
			});
		} catch (error) {
			secureLogger.error('Failed to get Keeta network info:', error);
			return ({ name: 'test', chainId: '0x1', displayName: 'Keeta Test Network' });
		}
	}

	private async getKeetaBaseToken(): Promise<unknown> {
		try {
			const { client } = await this.getUserClient();
			const baseToken = client.baseToken;
			const address = toTokenAddressString(baseToken);
			const metadata = isObject(baseToken) && typeof baseToken.metadata === 'string' ? baseToken.metadata : undefined;
			const ticker = isObject(baseToken) && typeof baseToken.ticker === 'string' ? baseToken.ticker : undefined;
			const decimalPlaces = isObject(baseToken) && typeof baseToken.decimalPlaces === 'number' ? baseToken.decimalPlaces : undefined;
			const name = isObject(baseToken) && typeof baseToken.name === 'string' ? baseToken.name : undefined;
			return ({
				address,
				metadata,
				decimalPlaces,
				ticker,
				name
			});
		} catch (error) {
			secureLogger.error('Failed to get Keeta base token:', error);
			return (null);
		}
	}

	private async getKeetaRepresentatives(): Promise<unknown[]> {
		try {
			const { client } = await this.getUserClient();
			const repsRaw = isObject(client) ? Reflect.get(client, 'representatives') : undefined;
			const representatives = Array.isArray(repsRaw) ? repsRaw : [];

			return (representatives.map((rep) => {
				const record = isObject(rep) ? rep : {};
				const representativeAddress = toTokenAddressString(
					isObject(record) ? record.representative : rep
				);
				const endpoint = isObject(record) && typeof record.url === 'string' ? record.url : undefined;
				const weightValue = isObject(record) ? Reflect.get(record, 'weight') : undefined;

				return ({
					representative: representativeAddress,
					endpoint,
					weight: weightValue !== undefined ? normaliseBigIntString(weightValue) : undefined
				});
			}));
		} catch (error) {
			secureLogger.error('Failed to get Keeta representatives:', error);
			return ([]);
		}
	}

	private async isOriginApproved(origin: string): Promise<boolean> {
		const permissions = await this.getOriginPermissions();
		return ((permissions[origin]?.approved));
	}

	private async setOriginApproved(origin: string, approved: boolean): Promise<void> {
		this.ensureOriginIsAllowlisted(origin);
		const permissions = await this.getOriginPermissions();
		const existing = permissions[origin];
		const now = Date.now();
		const capabilitiesToRemove = !approved ? extractCapabilityKeys(existing?.capabilities) : [];
		permissions[origin] = {
			approved,
			approvedAt: approved ? now : existing?.approvedAt ?? now,
			lastUsed: now,
			capabilities: approved ? existing?.capabilities ?? {} : {}
		};
		this.markOriginPermissionsDirty(origin);
		await this.flushOriginPermissions(true);

		if (capabilitiesToRemove.length > 0) {
			await this.removeCapabilitySecrets(origin, capabilitiesToRemove);
		}
	}

	private generateCapabilityToken(): string {
		if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
			return (crypto.randomUUID());
		}
		return (`cap_${Date.now().toString(16)}_${this.generateEntropyHex(16)}`);
	}

	private async getCapabilitySecretKey(origin: string, capability: KeetaCapability): Promise<string> {
		const cacheKey = `${origin}::${capability}`;
		const cached = this.capabilitySecretKeyCache.get(cacheKey);
		if (cached) {
			return (cached);
		}

		const digest = await crypto.subtle.digest('SHA-256', capabilityKeyEncoder.encode(origin));
		const originHash = bytesToHex(new Uint8Array(digest)).slice(0, ORIGIN_HASH_LENGTH);
		const secretKey = `${CAPABILITY_TOKEN_SECRET_PREFIX}.${capability}.${originHash}`;
		this.capabilitySecretKeyCache.set(cacheKey, secretKey);
		return (secretKey);
	}

	private createCapabilityTokenSecret(token: string): StoredSecret {
		const salt = crypto.getRandomValues(new Uint8Array(16));
		const iv = crypto.getRandomValues(new Uint8Array(12));
		const payload = capabilityTokenEncoder.encode(JSON.stringify({ token }));

		return ({
			version: CAPABILITY_TOKEN_SECRET_VERSION,
			saltB64: toBase64(salt),
			ivB64: toBase64(iv),
			dataB64: toBase64(payload)
		} satisfies StoredSecret);
	}

	private parseCapabilityTokenSecret(secret: NormalisedStoredSecret): string | null {
		const payloadBytes = fromBase64(secret.dataB64);
		const decoded = capabilityTokenDecoder.decode(payloadBytes);
		let payloadData: unknown;
		try {
			payloadData = JSON.parse(decoded);
		} catch {
			return (null);
		}

		const parsed = Schema.decodeUnknownEither(CapabilityTokenSecretSchema)(payloadData);
		if (Either.isLeft(parsed)) {
			return (null);
		}
		return (parsed.right.token);
	}

	private async storeCapabilityTokenSecret(secretKey: string, token: string): Promise<void> {
		const secret = this.createCapabilityTokenSecret(token);
		await runSecureStoreEffect(secureStoreSetEffect(secretKey, secret));
	}

	private async readCapabilityTokenSecret(secretKey: string): Promise<string | null> {
		const stored = await runSecureStoreEffect(secureStoreGetEffect(secretKey));
		if (!stored) {
			return (null);
		}

		const token = this.parseCapabilityTokenSecret(stored);
		if (!token) {
			await runSecureStoreEffect(secureStoreRemoveEffect(secretKey)).catch((error: unknown) => {
				secureLogger.warn('Failed to remove corrupt capability token secret', { error, secretKey });
			});
			return (null);
		}

		return (token);
	}

	private async deleteCapabilityTokenSecret(origin: string, capability: KeetaCapability): Promise<void> {
		try {
			const secretKey = await this.getCapabilitySecretKey(origin, capability);
			await runSecureStoreEffect(secureStoreRemoveEffect(secretKey));
		} catch (error) {
			secureLogger.warn('Failed to delete capability token secret', { origin, capability, error });
		}
	}

	private async removeCapabilitySecrets(origin: string, capabilities: KeetaCapability[]): Promise<void> {
		const unique = Array.from(new Set(capabilities));
		if (unique.length === 0) {
			return;
		}

		await Promise.all(unique.map((capability) => this.deleteCapabilityTokenSecret(origin, capability)));
	}

	private async hashCapabilityToken(token: string): Promise<string> {
		const digest = await crypto.subtle.digest('SHA-256', capabilityTokenEncoder.encode(token));
		return (bytesToHex(new Uint8Array(digest)));
	}

	private async grantCapabilities(origin: string, capabilities: KeetaCapability[]): Promise<CapabilityToken[]> {
		const unique = Array.from(new Set(capabilities));
		if (unique.length === 0) {
			return ([]);
		}

		const permissions = await this.getOriginPermissions();
		const record = permissions[origin];
		if (!record?.approved) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Origin must be approved before granting capabilities'));
		}

		const now = Date.now();
		const tokens: CapabilityToken[] = [];
		record.capabilities = record.capabilities ?? {};

		for (const capability of unique) {
			const token = this.generateCapabilityToken();
			const expiresAt = capability === 'read' ? null : now + CAPABILITY_TOKEN_TTL_MS;
			const secretKey = await this.getCapabilitySecretKey(origin, capability);
			try {
				await this.storeCapabilityTokenSecret(secretKey, token);
			} catch (error) {
				secureLogger.error('Failed to persist capability token secret', { origin, capability, error });
				await this.deleteCapabilityTokenSecret(origin, capability);
				throw (makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Failed to issue capability token'));
			}

			const tokenHash = await this.hashCapabilityToken(token);
			record.capabilities[capability] = { tokenHash, grantedAt: now, expiresAt };
			tokens.push({ capability, token, grantedAt: now, expiresAt });
		}

		this.markOriginPermissionsDirty(origin);
		await this.flushOriginPermissions(true);
		return (tokens);
	}

	private async getMissingCapabilities(origin: string, capabilities: KeetaCapability[]): Promise<KeetaCapability[]> {
		if (capabilities.length === 0) {
			return ([]);
		}

		const permissions = await this.getOriginPermissions();
		const record = permissions[origin];
		if (!record?.capabilities) {
			return (Array.from(new Set(capabilities)));
		}

		const now = Date.now();
		const missing = new Set<KeetaCapability>();
		for (const capability of new Set(capabilities)) {
			const grant = record.capabilities[capability];
			if (!grant) {
				missing.add(capability);
				continue;
			}
			if (grant.expiresAt !== null && grant.expiresAt <= now) {
				missing.add(capability);
			}
		}
		return (Array.from(missing));
	}

	private async ensureCapabilities(
		origin: string,
		pageUrl: string | null,
		capabilities: KeetaCapability[]
	): Promise<void> {
		const required = Array.from(new Set(capabilities));
		if (required.length === 0) {
			return;
		}

		const missing = await this.getMissingCapabilities(origin, required);
		if (missing.length === 0) {
			return;
		}

		const isApproved = await this.isOriginApproved(origin);
		let capabilitiesNeedingApproval = missing;

		if (isApproved) {
			// Only 'read' is implied by connecting — an approved origin is one the
			// user agreed could see their wallet, so re-prompting to read is noise.
			//
			// 'transact' is deliberately NOT auto-granted. The usual connect prompt
			// requests read+transact together and approving it grants both, so this
			// costs nothing in the common flow. What it stops is escalation: an
			// origin approved for a narrower set (say read-only) previously received
			// transaction capability the first time it asked, without a prompt.
			const autoGranted = missing.filter((capability) => capability === 'read');
			capabilitiesNeedingApproval = missing.filter((capability) => capability !== 'read');
			if (autoGranted.length > 0) {
				await this.grantCapabilities(origin, autoGranted);
			}
		}

		if (capabilitiesNeedingApproval.length > 0) {
			await this.promptForApproval(origin, pageUrl, {
				requestedCapabilities: capabilitiesNeedingApproval,
				reason: 'capability'
			});
		}

		const remaining = await this.getMissingCapabilities(origin, required);
		if (remaining.length > 0) {
			throw (makeSerializedError(
				KETA_ERROR_CODES.USER_REJECTED_REQUEST,
				`Missing capabilities: ${remaining.join(', ')}`
			));
		}
	}

	private async getCapabilityTokensForOrigin(
		origin: string,
		capabilities: KeetaCapability[]
	): Promise<CapabilityToken[]> {
		if (capabilities.length === 0) {
			return ([]);
		}

		const permissions = await this.getOriginPermissions();
		const record = permissions[origin];
		const grants = record?.capabilities;
		if (!grants) {
			return ([]);
		}

		const now = Date.now();
		const tokens: CapabilityToken[] = [];
		let mutated = false;
		const missingSecrets = new Set<KeetaCapability>();
		for (const capability of new Set(capabilities)) {
			const grant = grants[capability];
			if (!grant) {
				continue;
			}
			if (grant.expiresAt !== null && grant.expiresAt <= now) {
				Reflect.deleteProperty(grants, capability);
				mutated = true;
				await this.deleteCapabilityTokenSecret(origin, capability);
				continue;
			}

			let resolvedToken: string | null = null;

			if (typeof grant.token === 'string' && grant.token.trim().length > 0 && !grant.tokenHash) {
				const legacyToken = grant.token;
				try {
					const secretKey = await this.getCapabilitySecretKey(origin, capability);
					await this.storeCapabilityTokenSecret(secretKey, legacyToken);
					const tokenHash = await this.hashCapabilityToken(legacyToken);
					grant.tokenHash = tokenHash;
					delete grant.token;
					resolvedToken = legacyToken;
					mutated = true;
				} catch (error) {
					secureLogger.error('Failed to migrate legacy capability token to secure storage', { origin, capability, error });
					Reflect.deleteProperty(grants, capability);
					mutated = true;
					await this.deleteCapabilityTokenSecret(origin, capability);
					missingSecrets.add(capability);
					continue;
				}
			} else if (typeof grant.tokenHash === 'string' && grant.tokenHash.trim().length > 0) {
				const secretKey = await this.getCapabilitySecretKey(origin, capability);
				const storedToken = await this.readCapabilityTokenSecret(secretKey);
				if (!storedToken) {
					secureLogger.warn('Capability token secret missing; regenerating token', { origin, capability });
					Reflect.deleteProperty(grants, capability);
					mutated = true;
					await this.deleteCapabilityTokenSecret(origin, capability);
					missingSecrets.add(capability);
					continue;
				}
				const storedHash = await this.hashCapabilityToken(storedToken);
				if (storedHash !== grant.tokenHash) {
					secureLogger.warn('Capability token hash mismatch; regenerating token', { origin, capability });
					Reflect.deleteProperty(grants, capability);
					mutated = true;
					await this.deleteCapabilityTokenSecret(origin, capability);
					missingSecrets.add(capability);
					continue;
				}
				resolvedToken = storedToken;
			} else {
				Reflect.deleteProperty(grants, capability);
				mutated = true;
				await this.deleteCapabilityTokenSecret(origin, capability);
				missingSecrets.add(capability);
				continue;
			}

			if (!resolvedToken) {
				missingSecrets.add(capability);
				continue;
			}

			tokens.push({
				capability,
				token: resolvedToken,
				grantedAt: grant.grantedAt,
				expiresAt: grant.expiresAt
			});
		}
		if (mutated) {
			this.markOriginPermissionsDirty(origin);
			await this.flushOriginPermissions(true);
		}

		if (missingSecrets.size > 0) {
			const replenished = await this.grantCapabilities(origin, Array.from(missingSecrets));
			tokens.push(...replenished);
		}
		return (tokens);
	}

	private async getGrantedCapabilitiesForOrigin(origin: string): Promise<KeetaCapability[]> {
		const permissions = await this.getOriginPermissions();
		const record = permissions[origin];
		if (!record?.capabilities) {
			return ([]);
		}

		const now = Date.now();
		const capabilities: KeetaCapability[] = [];
		for (const [key, value] of Object.entries(record.capabilities)) {
			if (!isCapability(key)) {
				continue;
			}
			if (!value) {
				continue;
			}
			if (value.expiresAt !== null && value.expiresAt <= now) {
				continue;
			}
			capabilities.push(key);
		}
		return (capabilities);
	}

	private async refreshCapabilitiesForOrigin(
		origin: string,
		pageUrl: string | null,
		requested: KeetaCapability[]
	): Promise<CapabilityToken[]> {
		const unique = Array.from(new Set(requested));
		const targets = unique.length > 0 ? unique : await this.getGrantedCapabilitiesForOrigin(origin);
		if (targets.length === 0) {
			return ([]);
		}

		const permissions = await this.getOriginPermissions();
		const record = permissions[origin];
		if (!record?.capabilities) {
			await this.ensureCapabilities(origin, pageUrl, targets);
			return (await this.getCapabilityTokensForOrigin(origin, targets));
		}

		const now = Date.now();
		const refreshable: KeetaCapability[] = [];
		const needsPrompt: KeetaCapability[] = [];

		for (const capability of targets) {
			const grant = record.capabilities?.[capability];
			if (!grant) {
				needsPrompt.push(capability);
				continue;
			}
			if (grant.expiresAt === null) {
				continue;
			}
			if (grant.expiresAt <= now) {
				needsPrompt.push(capability);
				continue;
			}
			if (grant.expiresAt - now <= CAPABILITY_TOKEN_REFRESH_WINDOW_MS) {
				refreshable.push(capability);
			}
		}

		if (needsPrompt.length > 0) {
			await this.ensureCapabilities(origin, pageUrl, needsPrompt);
		}

		if (refreshable.length > 0) {
			await this.grantCapabilities(origin, refreshable);
		}

		return (await this.getCapabilityTokensForOrigin(origin, targets));
	}

	private async requireCapabilityToken(
		origin: string,
		capability: KeetaCapability,
		providedToken: string | null
	): Promise<void> {
		const permissions = await this.getOriginPermissions();
		const record = permissions[origin];
		const grant = record?.capabilities?.[capability];
		if (!grant) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `Missing ${capability} capability`));
		}
		if (grant.expiresAt !== null && grant.expiresAt <= Date.now()) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `${capability} capability expired`));
		}
		if (!providedToken || providedToken.trim().length === 0) {
			throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `${capability} capability token is required`));
		}

		if (typeof grant.tokenHash === 'string' && grant.tokenHash.trim().length > 0) {
			const providedHash = await this.hashCapabilityToken(providedToken);
			if (providedHash !== grant.tokenHash) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `${capability} capability token is invalid`));
			}
			return;
		}

		if (typeof grant.token === 'string' && grant.token.trim().length > 0) {
			if (providedToken !== grant.token) {
				throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `${capability} capability token is invalid`));
			}

			try {
				const secretKey = await this.getCapabilitySecretKey(origin, capability);
				await this.storeCapabilityTokenSecret(secretKey, providedToken);
				const tokenHash = await this.hashCapabilityToken(providedToken);
				grant.tokenHash = tokenHash;
				delete grant.token;
				this.markOriginPermissionsDirty(origin);
				await this.flushOriginPermissions(true);
			} catch (error) {
				secureLogger.warn('Failed to migrate capability token after validation', { origin, capability, error });
			}
			return;
		}

		throw (makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `${capability} capability token is invalid`));
	}

	private extractCapabilityToken(candidate: unknown): string | null {
		if (!isObject(candidate)) {
			return (null);
		}
		const token: unknown = Reflect.get(candidate, 'capabilityToken');
		return (typeof token === 'string' && token.trim().length > 0 ? token : null);
	}

	private parseRequestedCapabilities(value: unknown): KeetaCapability[] {
		if (!Array.isArray(value)) {
			return ([]);
		}
		return (value.filter((entry): entry is KeetaCapability => isCapability(entry)));
	}

	private async touchOrigin(origin: string): Promise<void> {
		const permissions = await this.getOriginPermissions();
		const existing = permissions[origin];
		if (!existing) {
			return;
		}
		existing.lastUsed = Date.now();
		this.markOriginPermissionsDirty(origin);
	}

	private markOriginPermissionsDirty(origin?: string): void {
		if (origin) {
			this.originPermissionsDirty.add(origin);
		}
		this.scheduleOriginPermissionsFlush();
	}

	private scheduleOriginPermissionsFlush(): void {
		if (this.originPermissionsFlushTimer) {
			return;
		}

		this.originPermissionsFlushTimer = setTimeout(() => {
			this.originPermissionsFlushTimer = null;
			void this.flushOriginPermissions();
		}, ORIGIN_PERMISSIONS_FLUSH_INTERVAL_MS);
	}

	private async flushOriginPermissions(force: boolean = false): Promise<void> {
		if (!this.originPermissionsCache) {
			this.originPermissionsDirty.clear();
			return;
		}

		if (!force && this.originPermissionsDirty.size === 0) {
			return;
		}

		if (this.originPermissionsFlushPromise) {
			if (!force) {
				return;
			}
			await this.originPermissionsFlushPromise;
		}

		if (!force && this.originPermissionsDirty.size === 0) {
			return;
		}

		if (this.originPermissionsFlushTimer) {
			clearTimeout(this.originPermissionsFlushTimer);
			this.originPermissionsFlushTimer = null;
		}

		const payload = this.originPermissionsCache;
		const dirtySnapshot = new Set(this.originPermissionsDirty);
		this.originPermissionsFlushPromise = (async () => {
			try {
				await chrome.storage.local.set({ [ORIGIN_PERMISSIONS_KEY]: payload });
			} catch (error) {
				secureLogger.warn('Failed to flush origin permissions', { error });
			} finally {
				for (const originKey of dirtySnapshot) {
					this.originPermissionsDirty.delete(originKey);
				}
			}
		})();

		await this.originPermissionsFlushPromise;
		this.originPermissionsFlushPromise = null;
	}

	private normalizeOriginPermissions(
		value: unknown,
		now: number
	): {
		map: { [key: string]: OriginPermission };
		mutated: boolean;
		capabilityRevocations: { origin: string; capabilities: KeetaCapability[] }[];
		disallowedOrigins: { origin: string; capabilities: KeetaCapability[] }[];
	} {
		let mutated = false;
		const map: { [key: string]: OriginPermission } = {};
		const capabilityRevocations: { origin: string; capabilities: KeetaCapability[] }[] = [];
		const disallowedOrigins: { origin: string; capabilities: KeetaCapability[] }[] = [];

		if (!isObject(value)) {
			return ({ map, mutated, capabilityRevocations, disallowedOrigins });
		}

		for (const [origin, record] of Object.entries(value)) {
			if (!this.isOriginAllowlisted(origin)) {
				mutated = true;
				if (isObject(record)) {
					const capabilities = Reflect.get(record, 'capabilities');
					const disallowedCapabilities = extractCapabilityKeys(capabilities);
					if (disallowedCapabilities.length > 0) {
						disallowedOrigins.push({ origin, capabilities: disallowedCapabilities });
					}
				}
				continue;
			}

			if (!isObject(record)) {
				mutated = true;
				continue;
			}


			const approvedAtRaw = Reflect.get(record, 'approvedAt');
			const lastUsedRaw = Reflect.get(record, 'lastUsed');
			const approvedRaw = Reflect.get(record, 'approved');

			const approvedAt =
				typeof approvedAtRaw === 'number' && Number.isFinite(approvedAtRaw) ? approvedAtRaw : now;
			let lastUsed =
				typeof lastUsedRaw === 'number' && Number.isFinite(lastUsedRaw) ? lastUsedRaw : approvedAt;

			if (lastUsed < approvedAt) {
				lastUsed = approvedAt;
			}

			let isApproved = Boolean(approvedRaw);

			const capabilitiesRaw = Reflect.get(record, 'capabilities');
			const { grants: capabilities, mutated: capabilitiesMutated, revoked } = this.sanitizeCapabilityGrants(
				capabilitiesRaw,
				now
			);

			if (capabilitiesMutated) {
				mutated = true;
			}

			if (revoked.length > 0) {
				capabilityRevocations.push({ origin, capabilities: revoked });
			}

			if (isApproved) {
				const inactivityAnchor = lastUsed || approvedAt;
				if (!inactivityAnchor || inactivityAnchor + ORIGIN_APPROVAL_MAX_INACTIVITY_MS <= now) {
					isApproved = false;
					mutated = true;
				}
			}

			if (!isApproved && capabilities) {
				const capabilityKeys = extractCapabilityKeys(capabilities);
				if (capabilityKeys.length > 0) {
					capabilityRevocations.push({ origin, capabilities: capabilityKeys });
				}
			}

			map[origin] = {
				approved: isApproved,
				approvedAt,
				lastUsed,
				capabilities: isApproved ? capabilities : undefined
			};
		}

		return ({ map, mutated, capabilityRevocations, disallowedOrigins });
	}

	private async loadOriginPermissions(now: number): Promise<{ [key: string]: OriginPermission }> {
		try {
			const result = await chrome.storage.local.get([ORIGIN_PERMISSIONS_KEY]);
			const permissions = result[ORIGIN_PERMISSIONS_KEY];
			const { map, mutated, capabilityRevocations, disallowedOrigins } = this.normalizeOriginPermissions(
				permissions,
				now
			);

			this.originPermissionsCache = map;
			this.lastOriginPermissionsValidation = now;

			for (const { origin, capabilities } of capabilityRevocations) {
				await this.removeCapabilitySecrets(origin, capabilities);
			}

			for (const { origin, capabilities } of disallowedOrigins) {
				await this.removeCapabilitySecrets(origin, capabilities);
			}

			if (mutated) {
				this.markOriginPermissionsDirty();
				await this.flushOriginPermissions(true);
			}

			return (map);
		} finally {
			this.originPermissionsLoadPromise = null;
		}
	}

	private async revalidateCachedOriginPermissions(now: number): Promise<void> {
		if (!this.originPermissionsCache) {
			return;
		}

		const { map, mutated, capabilityRevocations, disallowedOrigins } = this.normalizeOriginPermissions(
			this.originPermissionsCache,
			now
		);

		this.originPermissionsCache = map;
		this.lastOriginPermissionsValidation = now;

		for (const { origin, capabilities } of capabilityRevocations) {
			await this.removeCapabilitySecrets(origin, capabilities);
		}

		for (const { origin, capabilities } of disallowedOrigins) {
			await this.removeCapabilitySecrets(origin, capabilities);
		}

		if (mutated) {
			this.markOriginPermissionsDirty();
			await this.flushOriginPermissions(true);
		}
	}

	private async getOriginPermissions(): Promise<{ [key: string]: OriginPermission }> {
		const now = Date.now();

		if (!this.originPermissionsCache) {
			this.originPermissionsLoadPromise ??= this.loadOriginPermissions(now);
			return (await this.originPermissionsLoadPromise);
		}

		if (now - this.lastOriginPermissionsValidation >= ORIGIN_PERMISSIONS_VALIDATION_INTERVAL_MS) {
			await this.revalidateCachedOriginPermissions(now);
		}

		return (this.originPermissionsCache);
	}

	private sanitizeCapabilityGrants(
		value: unknown,
		now: number
	): {
		grants: CapabilityGrantsMap | undefined;
		mutated: boolean;
		revoked: KeetaCapability[];
	} {
		if (!isObject(value)) {
			return ({ grants: undefined, mutated: Boolean(value), revoked: [] });
		}

		const grants: CapabilityGrantsMap = {};
		const revoked: KeetaCapability[] = [];
		let mutated = false;

		for (const [key, grantValue] of Object.entries(value)) {
			if (!isCapability(key) || !isObject(grantValue)) {
				mutated = true;
				if (isCapability(key)) {
					revoked.push(key);
				}
				continue;
			}

			const tokenCandidate: unknown = Reflect.get(grantValue, 'token');
			const tokenHashCandidate: unknown = Reflect.get(grantValue, 'tokenHash');
			const grantedAtCandidate: unknown = Reflect.get(grantValue, 'grantedAt');
			const expiresCandidate: unknown = Reflect.get(grantValue, 'expiresAt');

			const token = typeof tokenCandidate === 'string' && tokenCandidate.trim().length > 0 ? tokenCandidate : null;
			const tokenHash =
				typeof tokenHashCandidate === 'string' && tokenHashCandidate.trim().length > 0 ? tokenHashCandidate : null;
			const grantedAt =
				typeof grantedAtCandidate === 'number' && Number.isFinite(grantedAtCandidate)
					? grantedAtCandidate
					: null;
			const expiresAt =
				expiresCandidate === null
					? null
					: typeof expiresCandidate === 'number' && Number.isFinite(expiresCandidate)
						? expiresCandidate
						: null;

			if ((!token && !tokenHash) || grantedAt === null) {
				mutated = true;
				revoked.push(key);
				continue;
			}

			if (expiresAt !== null && expiresAt <= now) {
				mutated = true;
				revoked.push(key);
				continue;
			}

			grants[key] = {
				...(tokenHash ? { tokenHash } : {}),
				...(token && !tokenHash ? { token } : {}),
				grantedAt,
				expiresAt
			};
		}

		const hasGrants = Object.keys(grants).length > 0;
		return ({
			grants: hasGrants ? grants : undefined,
			mutated,
			revoked
		});
	}

	private async broadcastStateToOrigin(origin: string): Promise<void> {
		const state = await this.getSiteStatus(origin);
		const message: BackgroundStateMessage = {
			target: KEYTHINGS_CONTENT_BRIDGE_TARGET,
			type: 'state',
			state
		};
		await this.broadcastToOrigin(origin, message);
	}

	private async broadcastChainChange(): Promise<void> {
		const network = await this.getNetwork();
		const message: BackgroundEventMessage = {
			target: KEYTHINGS_CONTENT_BRIDGE_TARGET,
			type: 'event',
			event: 'chainChanged',
			payload: network.chainId
		};
		await this.broadcastToApprovedOrigins(message);
		await this.broadcastStateToApprovedOrigins();
	}

	async broadcastLockChange(isLocked: boolean): Promise<void> {
		const message: BackgroundEventMessage = {
			target: KEYTHINGS_CONTENT_BRIDGE_TARGET,
			type: 'event',
			event: 'lockChanged',
			payload: isLocked
		};
		await this.broadcastToApprovedOrigins(message);
		await this.broadcastStateToApprovedOrigins();
	}

	private async broadcastToApprovedOrigins(message: BackgroundStateMessage | BackgroundEventMessage): Promise<void> {
		const permissions = await this.getOriginPermissions();
		const tabs = await chrome.tabs.query({});

		for (const tab of tabs) {
			const origin = this.extractOriginFromTab(tab);
			if (!origin) {
				continue;
			}
			if (!permissions[origin]?.approved) {
				continue;
			}
			await this.safeSendMessage(tab.id, message);
		}
	}

	private async broadcastToOrigin(origin: string, message: BackgroundStateMessage | BackgroundEventMessage): Promise<void> {
		const tabs = await chrome.tabs.query({});
		for (const tab of tabs) {
			const tabOrigin = this.extractOriginFromTab(tab);
			if (tabOrigin !== origin) {
				continue;
			}
			await this.safeSendMessage(tab.id, message);
		}
	}

	private async broadcastStateToApprovedOrigins(): Promise<void> {
		const permissions = await this.getOriginPermissions();
		const origins = Object.entries(permissions)
			.filter(([, info]) => (info?.approved))
			.map(([origin]) => origin);

		await Promise.all(origins.map((origin) => this.broadcastStateToOrigin(origin)));
	}

	private extractOriginFromTab(tab: chrome.tabs.Tab): string | null {
		const url = tab.url ?? tab.pendingUrl;
		if (!url) {
			return (null);
		}
		try {
			return (new URL(url).origin);
		} catch {
			return (null);
		}
	}

	private async safeSendMessage(
		tabId: number | undefined,
		message: BackgroundStateMessage | BackgroundEventMessage
	): Promise<void> {
		if (typeof tabId !== 'number') {
			return;
		}
		try {
			await chrome.tabs.sendMessage(tabId, message);
		} catch {
			// Swallow errors from tabs without the content script or closed tabs.
		}
	}
}

export const walletProviderHandler = new WalletProviderHandler();
