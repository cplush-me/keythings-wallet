/// <reference types="chrome" />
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
  type TransactionRiskAssessment,
} from '../lib/wallet-provider';
import { sendRuntimeMessage } from '../lib/runtime-messaging';
import { dappRequestStore } from '../lib/dapp-request-store';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { z } from 'zod';
import { CoinGeckoSimplePriceResponseSchema } from '../lib/coingecko-schemas';
import type {
  ApprovalDecision,
  PendingOriginApproval,
  PendingOriginApprovalReason,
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
  PendingTransactionRequest,
  PendingUpdatePermissionsRequest,
} from '../types/dapp-requests';
import { SESSION_STORAGE_KEY } from '../lib/session-keys';
import { userClientRegistry } from './user-client-registry';
import type { UserClientContext } from './user-client-registry';
import {
  MAX_DECIMAL_PRECISION,
  MAX_SAFE_AMOUNT,
  MAX_TX_DATA_LENGTH,
  MIN_SAFE_AMOUNT,
  MIN_ADDRESS_LENGTH,
  MAX_ADDRESS_LENGTH,
  VALID_ADDRESS_PREFIXES,
  validateKeetaAddress,
  validateTransactionData,
  validateNonce,
  parseAndValidateAmount,
  validateSignMessage,
} from '../lib/input-validation';
import { normalizeAccountPublicKey } from '../lib/public-key-utils';
import { secureLogger } from '../lib/secure-logger';
import { safeParseJson, safeSerialize } from '../lib/safe-json';
import {
  extractDecimalsAndFieldTypeFromMetadata,
  getTokenDisplayName,
  getTokenTicker,
  getTokenIconFromMetadata,
  getTokenIconDataUrl,
  getBaseTokenIcon,
  formatTokenAmountWithCommas,
} from '../lib/keeta-amount-utils';
import { processTokenMetadata } from '../lib/token-service';
import type { TokenMetadata } from '../lib/keeta-provider';
import {
  secureStoreGet,
  secureStoreRemove,
  secureStoreSet,
  type NormalisedStoredSecret,
  type StoredSecret,
} from '../lib/secure-store-client';
import { quoteBuilderFee, type PermissionFlagNames } from '@keetanetwork/wallet-core';

declare const process: { env?: Record<string, string | undefined> };
declare const chrome: typeof globalThis extends { chrome: infer Chrome } ? Chrome : never;

type BlockInstance = InstanceType<typeof KeetaNet.lib.Block>;

const ADDRESS_BODY_PATTERN = /^[a-z2-7]+$/;
const DECIMAL_AMOUNT_PATTERN = /^\d+(?:\.\d+)?$/;
const INTEGER_AMOUNT_PATTERN = /^\d+$/;
const HEX_AMOUNT_PATTERN = /^0x[0-9a-fA-F]+$/i;
const HEX_DATA_PATTERN = /^(?:0x)?[0-9a-fA-F]*$/;
const HEX_NONCE_PATTERN = /^0x[0-9a-fA-F]+$/i;
const DECIMAL_NONCE_PATTERN = /^\d+$/;
const TRANSACTION_AMOUNT_DECIMALS = 9;
const BUILDER_MAX_OPERATION_COUNT = 500;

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
type BuilderSendParams = Parameters<BuilderInstance['send']>;
type BuilderReceiveParams = Parameters<BuilderInstance['receive']>;
type BuilderPermissionsParam = BuilderUpdatePermissionsParams[1];
type BuilderOptionsParam = BuilderUpdatePermissionsParams[4];
type AccountInstance = ReturnType<typeof KeetaNet.lib.Account.fromPublicKeyString>;
type FilteredStapleMap = ReturnType<UserClientInstance['filterStapleOperations']>;
type StapleEntry = FilteredStapleMap[keyof FilteredStapleMap] extends Array<infer Entry> ? Entry : never;
type _StapleOperationRecord = StapleEntry extends { filteredOperations: infer Ops }
  ? Ops extends Array<infer Operation>
    ? Operation
    : never
  : never;

const isPermissionFlagArray = (value: unknown): value is PermissionFlagNames =>
  Array.isArray(value) && value.every((flag) => typeof flag === 'string');

const normalizeBuilderTokenMetadata = (value: unknown): BuilderTokenMetadata | null => {
  if (!isObject(value)) {
    return null;
  }

  const decimals = typeof value.decimals === 'number' ? value.decimals : 9;
  const fieldType = value.fieldType === 'decimalPlaces' ? 'decimalPlaces' : 'decimals';
  const name = typeof value.name === 'string' ? value.name : '';
  const ticker = typeof value.ticker === 'string' ? value.ticker : '';
  const fullMetadata = typeof value.fullMetadata === 'string' ? value.fullMetadata : undefined;
  const metadata = typeof value.metadata === 'string' ? value.metadata : undefined;

  if (
    !fullMetadata &&
    metadata === undefined &&
    typeof value.decimals !== 'number' &&
    typeof value.name !== 'string' &&
    typeof value.ticker !== 'string'
  ) {
    return null;
  }

  return {
    decimals,
    fieldType,
    name,
    ticker,
    ...(fullMetadata ? { fullMetadata } : {}),
    ...(metadata !== undefined ? { metadata } : {}),
  };
};

const BUILDER_WARNING_CODES = [
  'TOKEN_METADATA_MISSING',
  'TOKEN_METADATA_MALFORMED',
  'UNSUPPORTED_OPERATION',
  'FEE_ESTIMATION_FAILED',
] as const satisfies ReadonlyArray<BuilderSummaryWarning['code']>;

type BuilderWarningCode = (typeof BUILDER_WARNING_CODES)[number];

const isBuilderWarningCode = (value: unknown): value is BuilderWarningCode =>
  typeof value === 'string' && (BUILDER_WARNING_CODES as readonly string[]).includes(value);

const BuilderOperationSchema = z
  .object({
    type: z.string().min(1),
  })
  .passthrough();

const BuilderOperationsSchema = z.array(BuilderOperationSchema).max(BUILDER_MAX_OPERATION_COUNT);

const isSupportedBuilderOperationType = (value: unknown): value is SupportedBuilderOperationType =>
  typeof value === 'string' && (BUILDER_OPERATION_TYPES as readonly string[]).includes(value);

const addBuilderWarning = (
  warnings: BuilderSummaryWarning[],
  warning: BuilderSummaryWarning,
): void => {
  const exists = warnings.some(
    (entry) =>
      entry.code === warning.code &&
      entry.message === warning.message &&
      (entry.token ?? null) === (warning.token ?? null),
  );

  if (!exists) {
    warnings.push(warning);
  }
};

type AccountReferenceData = {
  _serialized?: boolean;
  publicKeyString?: string;
};

const toAccountInstance = (value: AccountReferenceData | AccountInstance | string | null | undefined): AccountInstance | null => {
  if (!value) {
    globalThis.console.log('[TOKEN_DEBUG] toAccountInstance: value is null/undefined');
    return null;
  }

  if (KeetaNet.lib.Account.isInstance?.(value)) {
    const accountStr = toAccountString(value);
    globalThis.console.log('[TOKEN_DEBUG] toAccountInstance: Already AccountInstance, account:', accountStr);
    return value as AccountInstance;
  }

  if (typeof value === 'string') {
    try {
      const account = KeetaNet.lib.Account.fromPublicKeyString(value);
      globalThis.console.log('[TOKEN_DEBUG] toAccountInstance: Converted string to Account:', value);
      return account;
    } catch (error) {
      globalThis.console.error('[TOKEN_DEBUG] toAccountInstance: Failed to convert string to Account:', value, error);
      secureLogger.debug('[toAccountInstance] Failed to convert string to Account:', error);
      return null;
    }
  }

  if ('publicKeyString' in value && typeof value.publicKeyString === 'string') {
    try {
      const account = KeetaNet.lib.Account.fromPublicKeyString(value.publicKeyString);
      globalThis.console.log('[TOKEN_DEBUG] toAccountInstance: Converted account reference to Account:', {
        publicKeyString: value.publicKeyString,
        _serialized: '_serialized' in value ? value._serialized : undefined,
        accountResult: toAccountString(account),
      });
      return account;
    } catch (error) {
      globalThis.console.error('[TOKEN_DEBUG] toAccountInstance: Failed to convert account reference to Account:', {
        value,
        error,
      });
      secureLogger.debug('[toAccountInstance] Failed to convert account reference to Account:', error);
      return null;
    }
  }

  globalThis.console.warn('[TOKEN_DEBUG] toAccountInstance: Unrecognized value type:', typeof value, value);
  return null;
};

/**
 * Validates that an account is not a keyed account (user's wallet account).
 * Token accounts are generated identifiers and should not be keyed accounts.
 */
const isKeyedAccount = (account: AccountInstance | null, userAccount: AccountInstance | null): boolean => {
  if (!account || !userAccount) {
    globalThis.console.log('[TOKEN_DEBUG] isKeyedAccount: Missing account or userAccount', {
      hasAccount: !!account,
      hasUserAccount: !!userAccount,
    });
    return false;
  }
  
  try {
    const accountString = toAccountString(account);
    const userAccountString = toAccountString(userAccount);
    const isMatch = accountString === userAccountString;
    globalThis.console.log('[TOKEN_DEBUG] isKeyedAccount: Comparison result', {
      accountString,
      userAccountString,
      isMatch,
    });
    return isMatch;
  } catch (error) {
    globalThis.console.error('[TOKEN_DEBUG] isKeyedAccount: Error comparing accounts', error);
    return false;
  }
};

const toBuilderBlockOptions = (
  options: Record<string, unknown> | undefined,
  generatedAccount: AccountReferenceData | null,
): BuilderOptionsParam | undefined => {
  if (!options) {
    globalThis.console.log('[TOKEN_DEBUG] toBuilderBlockOptions: No options provided');
    return undefined;
  }

  const result: NonNullable<BuilderOptionsParam> = {};

  if ('account' in options) {
    const accountCandidate = options.account as AccountReferenceData | string | AccountInstance | null | undefined;
    
    globalThis.console.log('[TOKEN_DEBUG] toBuilderBlockOptions: Account provided in options', {
      accountCandidateType: typeof accountCandidate,
      accountCandidate: typeof accountCandidate === 'string' 
        ? accountCandidate 
        : typeof accountCandidate === 'object' && accountCandidate !== null && 'publicKeyString' in accountCandidate
          ? (accountCandidate as AccountReferenceData).publicKeyString
          : 'object',
      hasGeneratedAccount: !!generatedAccount,
      generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null,
    });
    
    // CRITICAL: If account is explicitly provided, it MUST resolve successfully
    // Do not fall back to generatedAccount or user's account - throw error if it fails
    const accountInstance = toAccountInstance(accountCandidate);
    if (!accountInstance) {
      const errorMsg = `Invalid account reference provided: ${typeof accountCandidate === 'string' ? accountCandidate : 'invalid account object'}`;
      globalThis.console.error('[TOKEN_DEBUG] toBuilderBlockOptions: Failed to resolve account from options', {
        accountCandidate,
        errorMsg,
      });
      throw makeSerializedError(
        KETA_ERROR_CODES.UNKNOWN_ERROR,
        errorMsg,
      );
    }
    
    const resolvedAccountStr = toAccountString(accountInstance);
    globalThis.console.log('[TOKEN_DEBUG] toBuilderBlockOptions: Successfully resolved account from options', {
      resolvedAccount: resolvedAccountStr,
    });
    
    result.account = accountInstance;
  } else if (generatedAccount) {
    // Only use generatedAccount if no account was explicitly provided in options
    globalThis.console.log('[TOKEN_DEBUG] toBuilderBlockOptions: Using generatedAccount fallback', {
      generatedAccount: generatedAccount.publicKeyString,
    });
    const accountInstance = toAccountInstance(generatedAccount);
    if (accountInstance) {
      const resolvedAccountStr = toAccountString(accountInstance);
      globalThis.console.log('[TOKEN_DEBUG] toBuilderBlockOptions: Successfully resolved generatedAccount', {
        resolvedAccount: resolvedAccountStr,
      });
      result.account = accountInstance;
    } else {
      globalThis.console.warn('[TOKEN_DEBUG] toBuilderBlockOptions: Failed to resolve generatedAccount', {
        generatedAccount,
      });
    }
  } else {
    globalThis.console.log('[TOKEN_DEBUG] toBuilderBlockOptions: No account in options and no generatedAccount');
  }

  if ('signer' in options) {
    const signerCandidate = options.signer as AccountReferenceData | string | AccountInstance | null | undefined;
    const signerInstance = toAccountInstance(signerCandidate);
    if (signerInstance) {
      const keyType = (signerInstance as unknown as { keyType?: unknown }).keyType;
      const allowed =
        keyType === KeetaNet.lib.Account.AccountKeyAlgorithm.ECDSA_SECP256K1 ||
        keyType === KeetaNet.lib.Account.AccountKeyAlgorithm.ED25519 ||
        keyType === KeetaNet.lib.Account.AccountKeyAlgorithm.ECDSA_SECP256R1;
      if (allowed) {
        (result as Record<string, unknown>).signer = signerInstance;
      }
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
};

const toAcceptedPermissions = (value: unknown): BuilderPermissionsParam | undefined => {
  if (value instanceof KeetaNet.lib.Permissions) {
    return value;
  }

  if (isObject(value)) {
    const flags = (value as { base?: { flags?: unknown } }).base?.flags;
    if (isPermissionFlagArray(flags)) {
      return new KeetaNet.lib.Permissions(flags);
    }
  }

  return undefined;
};

const toTrimmedString = (value: unknown): string | null => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  if (isObject(value) && typeof (value as { publicKeyString?: unknown }).publicKeyString === 'string') {
    return toTrimmedString((value as { publicKeyString: string }).publicKeyString);
  }

  return null;
};

const toAccountString = (value: unknown): string | null => {
  // Handle AccountInstance objects - they have publicKeyString.get() method
  if (KeetaNet.lib.Account.isInstance?.(value)) {
    try {
      const accountInstance = value as AccountInstance;
      const publicKeyString = (accountInstance as { publicKeyString?: { get?: () => string } | string }).publicKeyString;
      if (publicKeyString) {
        if (typeof publicKeyString === 'object' && typeof publicKeyString.get === 'function') {
          const accountStr = publicKeyString.get();
          if (typeof accountStr === 'string' && accountStr.trim()) {
            return accountStr.trim();
          }
        } else if (typeof publicKeyString === 'string' && publicKeyString.trim()) {
          return publicKeyString.trim();
        }
      }
    } catch {
      // Fall through to other methods
    }
  }
  
  const candidate = toTrimmedString(value);
  if (candidate) {
    try {
      return normalizeAccountPublicKey({ publicKeyString: candidate });
    } catch {
      return candidate;
    }
  }

  if (isObject(value) && typeof (value as { toString?: () => string }).toString === 'function') {
    try {
      const fromToString = (value as { toString: () => string }).toString();
      if (typeof fromToString === 'string' && fromToString.trim() && fromToString !== '[object Object]') {
        return fromToString.trim();
      }
    } catch {
      // ignore conversion errors
    }
  }

  return null;
};

const toAmountString = (value: unknown): string | null => {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  return null;
};

const parseBuilderOperations = (
  operations: unknown,
): PendingBuilderPublishRequest['operations'] => {
  if (!Array.isArray(operations)) {
    return [];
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

  return parsed;
};

const parseBuilderSendSummary = (
  operations: unknown,
): PendingBuilderPublishRequest['summary']['sendOperations'] => {
  if (!Array.isArray(operations)) {
    return [];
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
      amount,
    };
    const token = toAccountString(entry.token);
    if (token) {
      record.token = token;
    }
    const metadata = normalizeBuilderTokenMetadata((entry as Record<string, unknown>).tokenMetadata);
    if (metadata) {
      record.tokenMetadata = metadata;
    }

    parsed.push(record);
  }

  return parsed;
};

const parseBuilderReceiveSummary = (
  operations: unknown,
): PendingBuilderPublishRequest['summary']['receiveOperations'] => {
  if (!Array.isArray(operations)) {
    return [];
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
      amount,
    };
    const token = toAccountString(entry.token);
    if (token) {
      record.token = token;
    }
    const toValue = toAccountString((entry as Record<string, unknown>).to);
    if (toValue) {
      record.to = toValue;
    }
    const metadata = normalizeBuilderTokenMetadata((entry as Record<string, unknown>).tokenMetadata);
    if (metadata) {
      record.tokenMetadata = metadata;
    }

    parsed.push(record);
  }

  return parsed;
};

const parseBuilderOtherSummary = (
  operations: unknown,
): PendingBuilderPublishRequest['summary']['otherOperations'] => {
  if (!Array.isArray(operations)) {
    return [];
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
      description,
    };

    for (const [key, value] of Object.entries(entry)) {
      if (key !== 'type' && key !== 'description') {
        record[key] = value;
      }
    }

    parsed.push(record);
  }

  return parsed;
};

const toAccountInfo = (value: unknown): BuilderSetInfoParams[0] | null => {
  if (!isObject(value)) {
    return null;
  }

  const name = typeof value.name === 'string' ? value.name : '';
  const description = typeof value.description === 'string' ? value.description : '';
  const metadata = typeof value.metadata === 'string' ? value.metadata : '';

  const info: BuilderSetInfoParams[0] = { name, description, metadata };

  if ('supply' in value) {
    const supplyCandidate = (value as { supply?: unknown }).supply;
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
    const quorumCandidate = (value as { multisigQuorum?: unknown }).multisigQuorum;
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

  const defaultPermissionCandidate = (value as { defaultPermission?: unknown }).defaultPermission;
  if (defaultPermissionCandidate instanceof KeetaNet.lib.Permissions) {
    info.defaultPermission = defaultPermissionCandidate;
  } else if (isPermissionFlagArray(defaultPermissionCandidate)) {
    // Handle plain array of permission flags (e.g., ['ACCESS'])
    // This is required for identifier accounts (tokens) - they need default permissions
    info.defaultPermission = new KeetaNet.lib.Permissions(defaultPermissionCandidate);
    globalThis.console.log('[TOKEN_DEBUG] toAccountInfo: Converted defaultPermission array to Permissions object', {
      flags: defaultPermissionCandidate,
    });
  } else if (isObject(defaultPermissionCandidate)) {
    const baseFlags = (defaultPermissionCandidate as { base?: { flags?: unknown } }).base?.flags;
    if (isPermissionFlagArray(baseFlags)) {
      info.defaultPermission = new KeetaNet.lib.Permissions(baseFlags);
    }
  }

  return info;
};

const CapabilityTokenSecretSchema = z.object({
  token: z.string().min(1),
});

const KeetaAddressSchema = z.string().superRefine((value, ctx) => {
  if (value.trim() === '') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Address must be a non-empty string' });
    return;
  }

  if (!VALID_ADDRESS_PREFIXES.some((prefix) => value.startsWith(prefix))) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Invalid address format. Expected prefix: ${VALID_ADDRESS_PREFIXES.join(' or ')}`,
    });
    return;
  }

  const prefixIndex = value.indexOf('_');
  if (prefixIndex === -1 || prefixIndex === value.length - 1) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid address encoding. Must include prefix separator' });
    return;
  }

  const addressBody = value.slice(prefixIndex + 1);
  if (!ADDRESS_BODY_PATTERN.test(addressBody)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Invalid address encoding. Must be base32 (lowercase a-z, 2-7)',
    });
    return;
  }

  if (addressBody.length < MIN_ADDRESS_LENGTH) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Address too short. Minimum length: ${MIN_ADDRESS_LENGTH} characters`,
    });
    return;
  }

  if (addressBody.length > MAX_ADDRESS_LENGTH) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Address too long. Maximum length: ${MAX_ADDRESS_LENGTH} characters`,
    });
  }
});

const TransactionAmountSchema = z.string().superRefine((value, ctx) => {
  const trimmed = value.trim();
  if (trimmed === '') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Amount cannot be empty' });
    return;
  }

  let parsedAmount: bigint | null = null;

  if (HEX_AMOUNT_PATTERN.test(trimmed)) {
    parsedAmount = BigInt(trimmed);
  } else if (DECIMAL_AMOUNT_PATTERN.test(trimmed)) {
    const [whole, fractional = ''] = trimmed.split('.');

    if (TRANSACTION_AMOUNT_DECIMALS > MAX_DECIMAL_PRECISION) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Decimal precision exceeds supported maximum (${MAX_DECIMAL_PRECISION})`,
      });
      return;
    }

    if (fractional.length > TRANSACTION_AMOUNT_DECIMALS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Amount has more decimal places (${fractional.length}) than supported (${TRANSACTION_AMOUNT_DECIMALS})`,
      });
      return;
    }

    const decimalsBigInt = BigInt(TRANSACTION_AMOUNT_DECIMALS);
    const scale = BigInt(10) ** decimalsBigInt;
    const base = BigInt(whole) * scale;
    const normalizedFractional = fractional.padEnd(TRANSACTION_AMOUNT_DECIMALS, '0');
    const fraction = normalizedFractional ? BigInt(normalizedFractional) : BigInt(0);
    parsedAmount = base + fraction;
  } else if (INTEGER_AMOUNT_PATTERN.test(trimmed)) {
    parsedAmount = BigInt(trimmed);
  } else {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid amount format' });
    return;
  }

  if (parsedAmount < MIN_SAFE_AMOUNT) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Amount cannot be negative' });
    return;
  }

  if (parsedAmount > MAX_SAFE_AMOUNT) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Amount exceeds maximum safe value (${MAX_SAFE_AMOUNT.toString()})`,
    });
  }
});

const TransactionDataSchema = z.string().superRefine((value, ctx) => {
  if (value.length > MAX_TX_DATA_LENGTH) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `Transaction data too large (max ${MAX_TX_DATA_LENGTH} bytes, got ${value.length})`,
    });
    return;
  }

  if (value.length === 0) {
    return;
  }

  if (!HEX_DATA_PATTERN.test(value)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Transaction data must be hex-encoded' });
    return;
  }

  const payload = value.startsWith('0x') || value.startsWith('0X') ? value.slice(2) : value;
  if (payload.length % 2 !== 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Transaction data hex payload must have an even length',
    });
    return;
  }

  if (payload.length > 0 && /^0+$/i.test(payload)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Transaction data cannot be entirely zeroed' });
  }
});

const TransactionNonceSchema = z.string().superRefine((value, ctx) => {
  const trimmed = value.trim();
  if (trimmed === '') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Nonce must be a string' });
    return;
  }

  let nonceValue: number | null = null;
  if (HEX_NONCE_PATTERN.test(trimmed)) {
    nonceValue = Number.parseInt(trimmed, 16);
  } else if (DECIMAL_NONCE_PATTERN.test(trimmed)) {
    nonceValue = Number.parseInt(trimmed, 10);
  }

  if (nonceValue === null || Number.isNaN(nonceValue)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid nonce format' });
    return;
  }

  if (!Number.isFinite(nonceValue) || nonceValue < 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Nonce must be a non-negative number' });
    return;
  }

  if (nonceValue > Number.MAX_SAFE_INTEGER) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Nonce exceeds maximum safe value' });
  }
});

const TransactionPayloadSchema = z
  .object({
    to: KeetaAddressSchema,
    amount: TransactionAmountSchema,
    from: KeetaAddressSchema.optional(),
    token: KeetaAddressSchema.optional(),
    data: TransactionDataSchema.optional(),
    gasLimit: z.string().optional(),
    nonce: TransactionNonceSchema.optional(),
    operations: z.array(z.unknown()).optional(),
  })
  .passthrough();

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

type PendingApprovalMap = Record<string, PendingOriginApproval>;
type PendingRequestMap = Record<string, PendingDappRequest>;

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
};

type ConnectedOriginInfo = {
  origin: string;
  approvedAt: number | null;
  lastUsed: number | null;
};

type PendingRequestInput =
  | Omit<PendingTransactionRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
  | Omit<PendingSignMessageRequest, 'id' | 'createdAt' | 'origin' | 'pageUrl'>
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

type ChromeRuntimeWithContexts = typeof chrome.runtime & {
  getContexts?: (filter: { contextTypes?: string[] }) => Promise<Array<{ documentUrl?: string }>>;
};

interface OriginCapabilityGrant {
  tokenHash?: string;
  token?: string;
  grantedAt: number;
  expiresAt: number | null;
}

interface OriginPermission {
  approved: boolean;
  approvedAt: number;
  lastUsed: number;
  capabilities?: Partial<Record<KeetaCapability, OriginCapabilityGrant>>;
}

const ORIGIN_PERMISSIONS_KEY = 'keetaOriginPermissions';
const PENDING_APPROVALS_STORAGE_KEY = 'keetaPendingOriginApprovals';
const PENDING_APPROVALS_UPDATE_MESSAGE = 'keeta:pending-approvals-updated';
const PENDING_REQUESTS_UPDATE_MESSAGE = 'keeta:pending-requests-updated';
const APPROVAL_TIMEOUT_MS = 180_000; // 3 minutes
const UNLOCK_CHECK_INTERVAL_MS = 500;
const CAPABILITY_TOKEN_TTL_MS = 86_400_000; // 24 hours
const SUPPORTED_CAPABILITIES: readonly KeetaCapability[] = ['read', 'sign', 'transact', 'network'];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}


function isRpcRequestMessage(value: unknown): value is RpcRequestMessage {
  if (!isObject(value)) return false;
  return (
    value.source === KEYTHINGS_CONTENT_BRIDGE_TARGET &&
    value.type === 'keeta:rpc-request' &&
    typeof value.id === 'number' &&
    typeof value.method === 'string'
  );
}

function isSiteStatusRequestMessage(value: unknown): value is SiteStatusRequestMessage {
  if (!isObject(value)) return false;
  return value.source === KEYTHINGS_CONTENT_BRIDGE_TARGET && value.type === 'keeta:get-site-status';
}

function isExtensionControlMessage(value: unknown): value is ExtensionControlMessage {
  if (!isObject(value)) {
    return false;
  }

  return (
    value.type === 'keeta:getPendingApprovals' ||
    value.type === 'keeta:respondPendingApproval' ||
    value.type === 'keeta:getPendingRequests' ||
    value.type === 'keeta:respondPendingRequest' ||
    value.type === 'keeta:listConnectedOrigins' ||
    value.type === 'keeta:disconnectOrigin'
  );
}

const isCapability = (value: unknown): value is KeetaCapability =>
  typeof value === 'string' && SUPPORTED_CAPABILITIES.includes(value as KeetaCapability);

const extractCapabilityKeys = (value: unknown): KeetaCapability[] => {
  if (!isObject(value)) {
    return [];
  }

  return Object.keys(value as Record<string, unknown>).filter((key): key is KeetaCapability =>
    isCapability(key),
  );
};

function isApprovalDecisionValue(value: unknown): value is ApprovalDecision {
  return value === 'approve' || value === 'reject';
}

function parsePendingApproval(value: unknown): PendingOriginApproval | null {
  if (!isObject(value)) {
    return null;
  }

  const id = typeof value.id === 'string' ? value.id : null;
  const origin = typeof value.origin === 'string' ? value.origin : null;
  const createdAt = typeof value.createdAt === 'number' ? value.createdAt : null;

  if (!id || !origin || createdAt === null) {
    return null;
  }

  const pageUrl = typeof value.pageUrl === 'string' ? value.pageUrl : null;

  const capabilities = Array.isArray(value.requestedCapabilities)
    ? value.requestedCapabilities.filter((entry): entry is KeetaCapability => isCapability(entry))
    : [];

  const reason: PendingOriginApprovalReason = value.reason === 'capability' ? 'capability' : 'connect';

  return {
    id,
    origin,
    pageUrl,
    createdAt,
    requestedCapabilities: capabilities.length > 0 ? capabilities : ['read', 'transact'],
    reason,
  };
}

function parseNetworkName(value: unknown): KeetaNetworkName {
  if (value === 'main' || value === 'test') {
    return value;
  }
  throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unsupported network');
}

function ensureString(value: unknown, errorMessage: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, errorMessage);
  }
  return value;
}

function ensureInteger(value: unknown, errorMessage: string): number {
  if (typeof value === 'number' && Number.isInteger(value)) {
    return value;
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isInteger(parsed)) {
      return parsed;
    }
  }

  throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, errorMessage);
}

function ensureStringArray(value: unknown, errorMessage: string): string[] {
  if (!Array.isArray(value)) {
    throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, errorMessage);
  }

  const normalized = value.map((entry) => {
    if (typeof entry !== 'string' || entry.trim() === '') {
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, errorMessage);
    }
    return entry;
  });

  return normalized;
}

function ensureRecord(value: unknown, errorMessage: string): Record<string, unknown> {
  if (!isObject(value) || Array.isArray(value)) {
    throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, errorMessage);
  }

  return value;
}

function ensureTransaction(value: unknown): KeetaTransaction {
  if (!isObject(value)) {
    throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid transaction payload');
  }
  const tx = value as Record<string, unknown>;
  const to = ensureString(tx.to, 'Transaction "to" address is required');
  const amount = ensureString(tx.amount, 'Transaction "amount" is required');
  
  // Validate address format
  validateKeetaAddress(to);
  
  // Validate and parse amount to ensure it's within safe bounds
  parseAndValidateAmount(amount, 9);
  
  const result: KeetaTransaction = {
    to,
    amount,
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

  return result;
}

function parseTransactionOperation(value: unknown): KeetaTransactionOperation | null {
  if (!isObject(value) || typeof (value as { type?: unknown }).type !== 'string') {
    return null;
  }

  const record = value as Record<string, unknown>;
  const operation: KeetaTransactionOperation = { type: record.type as string };

  if (typeof record.tokenAccount === 'string') {
    operation.tokenAccount = record.tokenAccount;
  }

  if (typeof record.amount === 'string') {
    operation.amount = record.amount;
  }

  if (isObject(record.info) && !Array.isArray(record.info)) {
    operation.info = record.info as Record<string, unknown>;
  }

  return operation;
}

function parseTransactionPayload(value: unknown): KeetaTransaction | null {
  const result = TransactionPayloadSchema.safeParse(value);
  if (!result.success) {
    return null;
  }

  const { operations, ...payload } = result.data;
  const transaction: KeetaTransaction = {
    to: payload.to,
    amount: payload.amount,
  };

  if (payload.from) {
    transaction.from = payload.from;
  }
  if (payload.token) {
    transaction.token = payload.token;
  }
  if (payload.data) {
    transaction.data = payload.data;
  }
  if (payload.gasLimit) {
    transaction.gasLimit = payload.gasLimit;
  }
  if (payload.nonce) {
    transaction.nonce = payload.nonce;
  }

  if (operations && Array.isArray(operations)) {
    const parsedOperations = operations
      .map(parseTransactionOperation)
      .filter((operation): operation is KeetaTransactionOperation => operation !== null);

    if (parsedOperations.length > 0) {
      transaction.operations = parsedOperations;
    }
  }

  return transaction;
}

function parseTransactionRisk(value: unknown): TransactionRiskAssessment | null {
  if (!isObject(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  const level = record.level;
  const message = record.message;

  if (
    (level === 'low' || level === 'medium' || level === 'high') &&
    typeof message === 'string'
  ) {
    return { level, message } satisfies TransactionRiskAssessment;
  }

  return null;
}

function parsePermissionsArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }

  const entries = value
    .map((entry) => toStringIfPossible(entry))
    .filter((entry): entry is string => entry !== null && entry.length > 0);

  return entries.length > 0 ? entries : [];
}

function _parsePendingRequest(value: unknown): PendingDappRequest | null {
  if (!isObject(value)) {
    return null;
  }

  const id = typeof value.id === 'string' ? value.id : null;
  const origin = typeof value.origin === 'string' ? value.origin : null;
  const createdAt = typeof value.createdAt === 'number' ? value.createdAt : null;
  const pageUrl = typeof value.pageUrl === 'string' ? value.pageUrl : null;
  const requestType = typeof value.requestType === 'string' ? value.requestType : null;

  if (!id || !origin || createdAt === null || !requestType) {
    return null;
  }

  switch (requestType) {
    case 'transaction': {
      const transaction = parseTransactionPayload((value as Record<string, unknown>).transaction);
      if (!transaction) {
        return null;
      }
      const risk = parseTransactionRisk((value as Record<string, unknown>).risk);
      return {
        id,
        origin,
        pageUrl,
        createdAt,
        requestType: 'transaction',
        transaction,
        risk,
      } satisfies PendingTransactionRequest;
    }

    case 'signMessage': {
      const message = typeof value.message === 'string' ? value.message : null;
      if (!message) {
        return null;
      }

      return {
        id,
        origin,
        pageUrl,
        createdAt,
        requestType: 'signMessage',
        message,
      } satisfies PendingSignMessageRequest;
    }

    case 'sendTokens': {
      const recipient = typeof value.recipient === 'string' ? value.recipient : null;
      const amount = typeof value.amount === 'string' ? value.amount : null;
      const token = typeof value.token === 'string' ? value.token : null;

      if (!recipient || !amount || !token) {
        return null;
      }

      return {
        id,
        origin,
        pageUrl,
        createdAt,
        requestType: 'sendTokens',
        recipient,
        amount,
        token,
      } satisfies PendingSendTokensRequest;
    }

    case 'receiveTokens': {
      const sender = typeof value.sender === 'string' ? value.sender : null;
      const amount = typeof value.amount === 'string' ? value.amount : null;
      const token = typeof value.token === 'string' ? value.token : null;

      if (!sender || !amount || !token) {
        return null;
      }

      return {
        id,
        origin,
        pageUrl,
        createdAt,
        requestType: 'receiveTokens',
        sender,
        amount,
        token,
      } satisfies PendingReceiveTokensRequest;
    }

    case 'createToken': {
      const name = typeof value.name === 'string' && value.name.trim().length > 0 ? value.name : null;
      const symbol = typeof value.symbol === 'string' ? value.symbol : '';
      const decimalsRaw = (value as { decimals?: unknown }).decimals;
      let decimals: number | null = null;

      if (typeof decimalsRaw === 'number' && Number.isFinite(decimalsRaw)) {
        decimals = Math.trunc(decimalsRaw);
      } else if (typeof decimalsRaw === 'string' && decimalsRaw.trim().length > 0) {
        const parsed = Number(decimalsRaw);
        if (Number.isFinite(parsed)) {
          decimals = Math.trunc(parsed);
        }
      }

      const initialSupplyValue = (value as { initialSupply?: unknown }).initialSupply;
      const initialSupply = typeof initialSupplyValue === 'string'
        ? initialSupplyValue
        : typeof initialSupplyValue === 'number' && Number.isFinite(initialSupplyValue)
          ? Math.trunc(initialSupplyValue).toString()
          : null;

      const accessMode = typeof value.accessMode === 'string' ? value.accessMode : 'public';

      if (!name || decimals === null || !initialSupply) {
        return null;
      }

      return {
        id,
        origin,
        pageUrl,
        createdAt,
        requestType: 'createToken',
        name,
        symbol,
        decimals,
        initialSupply,
        accessMode,
      } satisfies PendingCreateTokenRequest;
    }

    case 'modifyTokenSupply': {
      const tokenAddress = typeof value.tokenAddress === 'string' ? value.tokenAddress : null;
      const amount = typeof value.amount === 'string' ? value.amount : null;
      const operation = typeof value.operation === 'string' ? value.operation : null;

      if (!tokenAddress || !amount || !operation) {
        return null;
      }

      return {
        id,
        origin,
        pageUrl,
        createdAt,
        requestType: 'modifyTokenSupply',
        tokenAddress,
        amount,
        operation,
      } satisfies PendingModifyTokenSupplyRequest;
    }

    case 'modifyTokenBalance': {
      const account = typeof value.account === 'string' ? value.account : null;
      const amount = typeof value.amount === 'string' ? value.amount : null;
      const tokenAddress = typeof value.tokenAddress === 'string' ? value.tokenAddress : null;

      if (!account || !amount || !tokenAddress) {
        return null;
      }

      return {
        id,
        origin,
        pageUrl,
        createdAt,
        requestType: 'modifyTokenBalance',
        account,
        amount,
        tokenAddress,
      } satisfies PendingModifyTokenBalanceRequest;
    }

    case 'updatePermissions': {
      const account = typeof value.account === 'string' ? value.account : null;
      const permissions = parsePermissionsArray((value as { permissions?: unknown }).permissions);
      const target = typeof value.target === 'string' ? value.target : undefined;

      if (!account || permissions === null) {
        return null;
      }

      return {
        id,
        origin,
        pageUrl,
        createdAt,
        requestType: 'updatePermissions',
        account,
        permissions,
        ...(target ? { target } : {}),
      } satisfies PendingUpdatePermissionsRequest;
    }

    case 'setInfo': {
      const account = typeof value.account === 'string' ? value.account : null;
      const info = isObject((value as { info?: unknown }).info)
        ? ((value as { info?: Record<string, unknown> }).info as Record<string, unknown>)
        : null;

      if (!account || !info) {
        return null;
      }

      return {
        id,
        origin,
        pageUrl,
        createdAt,
        requestType: 'setInfo',
        info,
        account,
      } satisfies PendingSetInfoRequest;
    }

    case 'createStorageAccount': {
      const name = typeof value.name === 'string' ? value.name : null;
      const description = typeof value.description === 'string' ? value.description : null;
      const metadata = typeof value.metadata === 'string' ? value.metadata : null;
      const permissions = parsePermissionsArray((value as { permissions?: unknown }).permissions);

      if (!name || !description || !metadata || permissions === null) {
        return null;
      }

      return {
        id,
        origin,
        pageUrl,
        createdAt,
        requestType: 'createStorageAccount',
        name,
        description,
        metadata,
        permissions,
      } satisfies PendingCreateStorageAccountRequest;
    }

    case 'builderPublish': {
      const summary = isObject(value.summary) ? value.summary : null;

      if (!summary) {
        secureLogger.warn('[PARSE_PENDING] builderPublish missing summary');
        return null;
      }

      const transfers = Array.isArray(summary.transfers)
        ? (summary.transfers as BuilderTransferSummary[]).filter((entry) =>
            typeof entry === 'object' && entry !== null && typeof entry.amount === 'string',
          )
        : [];

      const networkFee = isObject(summary.networkFee) && typeof summary.networkFee.amount === 'string'
        ? (() => {
            const feeFieldType: 'decimalPlaces' | 'decimals' =
              summary.networkFee.fieldType === 'decimalPlaces'
                ? 'decimalPlaces'
                : summary.networkFee.fieldType === 'decimals'
                  ? 'decimals'
                  : 'decimalPlaces';
            return {
              amount: summary.networkFee.amount,
              formatted: typeof summary.networkFee.formatted === 'string' ? summary.networkFee.formatted : summary.networkFee.amount,
              token: typeof summary.networkFee.token === 'string' ? summary.networkFee.token : null,
              decimals: typeof summary.networkFee.decimals === 'number' ? summary.networkFee.decimals : 9,
              fieldType: feeFieldType,
              ticker: typeof summary.networkFee.ticker === 'string' ? summary.networkFee.ticker : 'KTA',
            };
          })()
        : null;

      const warnings = Array.isArray(summary.warnings)
        ? (summary.warnings as BuilderSummaryWarning[]).filter((entry) =>
            typeof entry === 'object' &&
            entry !== null &&
            isBuilderWarningCode((entry as BuilderSummaryWarning).code) &&
            typeof entry.message === 'string',
          )
        : [];

      return {
        id,
        origin,
        pageUrl,
        createdAt,
        requestType: 'builderPublish',
        operations: parseBuilderOperations(value.operations),
        summary: {
          hasSendOperations: Boolean(summary.hasSendOperations),
          hasReceiveOperations: Boolean(summary.hasReceiveOperations),
          totalOperations: typeof summary.totalOperations === 'number' ? summary.totalOperations : 0,
          sendOperations: parseBuilderSendSummary(summary.sendOperations),
          receiveOperations: parseBuilderReceiveSummary(summary.receiveOperations),
          otherOperations: parseBuilderOtherSummary(summary.otherOperations),
          transfers,
          networkFee,
          warnings,
        },
      };
    }

    default:
      secureLogger.warn('[PARSE_PENDING] Unknown request type:', requestType);
      return null;
  }
}

function toStringIfPossible(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  if (!value) {
    return null;
  }

  if (isObject(value)) {
    const normalised = normalizeAccountPublicKey(value as { publicKeyString?: unknown });
    if (normalised) {
      return normalised;
    }
  }

  if (typeof (value as { toString?: () => string }).toString === 'function') {
    const str = (value as { toString: () => string }).toString();
    if (typeof str === 'string') {
      const trimmed = str.trim();
      return trimmed.length > 0 ? trimmed : null;
    }
  }

  return null;
}

function toTokenAddressString(value: unknown): string | null {
  return toStringIfPossible(value);
}

function toAdjustMethodName(value: unknown): 'ADD' | 'SUBTRACT' | 'SET' | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    switch (value) {
      case 0:
        return 'ADD';
      case 1:
        return 'SUBTRACT';
      case 2:
        return 'SET';
      default:
        return undefined;
    }
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    const upper = trimmed.toUpperCase();
    if (upper === 'ADD' || upper === '0') return 'ADD';
    if (upper === 'SUBTRACT' || upper === '1') return 'SUBTRACT';
    if (upper === 'SET' || upper === '2') return 'SET';
    const numeric = Number.parseInt(trimmed, 10);
    if (!Number.isNaN(numeric)) return toAdjustMethodName(numeric);
  }

  return undefined;
}

function normaliseBigIntString(value: unknown): string {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return BigInt(Math.trunc(value)).toString();
  }
  const candidate = toStringIfPossible(value);
  return candidate ?? '0';
}

const toHexString = (value: bigint): string => `0x${value.toString(16)}`;

function normalisePermissionsFlags(value: unknown): string[] | undefined {
  if (!value) {
    return undefined;
  }

  if (Array.isArray(value)) {
    return value
      .map((entry) => toStringIfPossible(entry))
      .filter((entry): entry is string => entry !== null);
  }

  if (isObject(value) && Array.isArray((value as { base?: { flags?: unknown } }).base?.flags)) {
    const flags = (value as { base?: { flags?: unknown } }).base?.flags as unknown[];
    return flags
      .map((entry) => toStringIfPossible(entry))
      .filter((entry): entry is string => entry !== null);
  }

  return undefined;
}

// Development origins whitelist (for http:// validation)
const DEV_ORIGINS = new Set([
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://localhost:3002',
  'http://127.0.0.1:3002',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

const ORIGIN_APPROVAL_MAX_INACTIVITY_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

type OriginAllowlistRule =
  | { type: 'exact'; origin: string }
  | { type: 'wildcard'; protocol: string; hostnameSuffix: string };

const getEnvCandidates = (keys: string[]): (string | undefined)[] => {
  const candidates: (string | undefined)[] = [];
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;

  if (metaEnv) {
    for (const key of keys) {
      candidates.push(metaEnv[key]);
    }
  }

  if (typeof process !== 'undefined') {
    const processEnv = (process as unknown as { env?: Record<string, string | undefined> }).env;
    if (processEnv) {
      for (const key of keys) {
        candidates.push(processEnv[key]);
      }
    }
  }

  return candidates;
};

const parseOriginAllowlistRules = (raw: string | undefined): OriginAllowlistRule[] => {
  if (!raw || raw.trim().length === 0) {
    return [];
  }

  const rules: OriginAllowlistRule[] = [];

  for (const entry of raw.split(',').map((value) => value.trim()).filter((value) => value.length > 0)) {
    try {
      const url = new URL(entry);
      rules.push({ type: 'exact', origin: url.origin });
      continue;
    } catch {
      // Ignore and try wildcard handling below.
    }

    const wildcardMatch = entry.match(/^(https?:)\/\/\*\.([\w.-]+)$/i);
    if (wildcardMatch) {
      const protocol = wildcardMatch[1].toLowerCase();
      const hostnameSuffix = wildcardMatch[2].toLowerCase();
      if (hostnameSuffix.length > 0) {
        rules.push({ type: 'wildcard', protocol, hostnameSuffix });
        continue;
      }
    }

    secureLogger.warn('[KeetaWallet] Ignoring invalid origin allowlist entry:', entry);
  }

  return rules;
};

const originAllowlistValue = getEnvCandidates(['VITE_APP_ORIGIN_ALLOWLIST', 'APP_ORIGIN_ALLOWLIST']).find(
  (value): value is string => typeof value === 'string' && value.trim().length > 0,
);

// Default allowlist for development and production environments
const DEFAULT_ORIGIN_ALLOWLIST = [
  // Development origins
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3001',
  'http://127.0.0.1:3001',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  // Production wildcards
  'https://*.keeta.network',
  'https://*.keeta.com',
].join(',');

const ORIGIN_ALLOWLIST_RULES = parseOriginAllowlistRules(originAllowlistValue || DEFAULT_ORIGIN_ALLOWLIST);

class WalletProviderHandler {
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

  constructor() {
    // Initialize IndexedDB store for dapp requests
    void dappRequestStore.initialize().catch((error: unknown) => {
      secureLogger.error('Failed to initialize dapp request store:', error);
    });

    chrome.runtime.onMessage.addListener(
      (
        message: unknown,
        sender: chrome.runtime.MessageSender,
        sendResponse: (response?: BackgroundResponse | ExtensionResponse | void) => void,
      ) => {
        // Don't handle session messages - let the session controller handle them
        if (typeof message === 'object' && message !== null && 'type' in message) {
          const messageType = (message as { type: string }).type;
          if (messageType.startsWith('keeta:session:')) {
            return false; // Let other handlers process session messages
          }
        }

        this.handleRuntimeMessage(message, sender, sendResponse).catch((error: unknown) => {
          secureLogger.error('Error handling runtime message:', error);
          // Extract message id for error response
          interface RpcMessage {
            id?: number;
          }
          const rpcMessage = message as RpcMessage;
          sendResponse({ 
            id: rpcMessage.id ?? 0, 
            error: makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Internal error') 
          });
        });
        return true; // Always return true to indicate we will handle the response asynchronously
      },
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
      return await userClientRegistry.getActiveClient();
    } catch (error) {
      if (isSerializedError(error)) {
        throw error;
      }
      if (error instanceof Error) {
        throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, error.message);
      }
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Wallet is locked');
    }
  }

  private async handleRuntimeMessage(
    message: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: BackgroundResponse | ExtensionResponse | void) => void,
  ): Promise<void> {
    try {
      if (isRpcRequestMessage(message)) {
        await this.requireTrustedContentSender(sender, message);
        const origin = this.extractSenderOrigin(sender, message.origin);
        const pageUrl = this.extractSenderPageUrl(sender, message.pageUrl);
        this.ensureOriginIsAllowlisted(origin);
        const response = await this.handleRpcRequest(message, origin, pageUrl);
        
        // Force complete serialization before sending to prevent SDK object leakage
        const serialized = safeSerialize(response, 'RPC response serialization');
        if (serialized) {
          sendResponse(serialized);
        } else {
          secureLogger.error('Failed to serialize RPC response');
          // Send minimal error response
          interface RpcMessage {
            id: number;
          }
          const rpcMessage = message as RpcMessage;
          sendResponse({ 
            id: rpcMessage.id, 
            error: makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Response serialization failed') 
          });
        }
        return;
      }

      if (isSiteStatusRequestMessage(message)) {
        await this.requireTrustedContentSender(sender, message);
        const origin = this.extractSenderOrigin(sender, message.origin);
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
      if (isObject(message) && typeof (message as { id?: unknown }).id === 'number') {
        sendResponse({ id: (message as { id: number }).id, error: serialized });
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
      return { type: 'keeta:pending-approvals', approvals };
    }

    if (message.type === 'keeta:respondPendingApproval') {
      const approvalId = typeof message.approvalId === 'string' ? message.approvalId.trim() : '';
      const decision = message.decision;

      if (!approvalId || !isApprovalDecisionValue(decision)) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid approval response payload');
      }

      await this.handleApprovalDecision(approvalId, decision);
      return { type: 'keeta:approval-processed', approvalId };
    }

    if (message.type === 'keeta:getPendingRequests') {
      const requests = await this.listPendingDappRequests();
      return { type: 'keeta:pending-requests', requests };
    }

    if (message.type === 'keeta:respondPendingRequest') {
      const requestId = typeof message.requestId === 'string' ? message.requestId.trim() : '';
      const decision = message.decision;

      if (!requestId || !isApprovalDecisionValue(decision)) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid request response payload');
      }

      await this.handleRequestDecision(requestId, decision, message.payload);
      return { type: 'keeta:request-processed', requestId };
    }

    if (message.type === 'keeta:listConnectedOrigins') {
      const origins = await this.listConnectedOrigins();
      return { type: 'keeta:connected-origins', origins };
    }

    if (message.type === 'keeta:disconnectOrigin') {
      const origin = typeof message.origin === 'string' ? message.origin.trim() : '';
      if (!origin) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid origin to disconnect');
      }
      await this.disconnectOrigin(origin);
      return { type: 'keeta:origin-disconnected', origin };
    }

    return { type: 'keeta:pending-approvals', approvals: [] };
  }

  private getEphemeralStorageArea(): chrome.storage.StorageArea {
    return chrome.storage.session ?? chrome.storage.local;
  }

  private generateEntropyHex(byteLength: number = 16): string {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buffer = new Uint8Array(byteLength);
      crypto.getRandomValues(buffer);
      return Array.from(buffer, (value) => value.toString(16).padStart(2, '0')).join('');
    }

    throw new Error('Secure random number generation is unavailable');
  }

  private async getPendingOriginApprovalsMap(): Promise<PendingApprovalMap> {
    try {
      const area = this.getEphemeralStorageArea();
      const result = await area.get([PENDING_APPROVALS_STORAGE_KEY]);
      secureLogger.debug('[KeetaWallet] Raw storage result:', result);
      const payload = (result as Record<string, unknown>)[PENDING_APPROVALS_STORAGE_KEY];
      secureLogger.debug('[KeetaWallet] Payload from storage:', payload);

      if (isObject(payload)) {
        const entries = Object.entries(payload)
          .map(([key, value]) => {
            const parsed = parsePendingApproval(value);
            secureLogger.debug('[KeetaWallet] Parsed entry:', key, parsed);
            return parsed ? ([key, parsed] as const) : null;
          })
          .filter((entry): entry is readonly [string, PendingOriginApproval] => entry !== null);

        const finalMap = Object.fromEntries(entries);
        secureLogger.debug('[KeetaWallet] Final approvals map:', finalMap);
        return finalMap;
      }
    } catch (error) {
      secureLogger.debug('[KeetaWallet] Error reading pending origin approvals:', error);
      secureLogger.warn('[KeetaWallet] Failed to read pending origin approvals:', error);
    }

    return {};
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
      return crypto.randomUUID();
    }
    return `approval-${Date.now().toString(16)}-${this.generateEntropyHex(8)}`;
  }

  private generateRequestId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `request-${Date.now().toString(16)}-${this.generateEntropyHex(8)}`;
  }

  private async addPendingOriginApproval(
    origin: string,
    pageUrl: string | null,
    requestedCapabilities: KeetaCapability[],
    reason: PendingOriginApprovalReason,
  ): Promise<PendingOriginApproval> {
    secureLogger.debug('[KeetaWallet] addPendingOriginApproval called with:', { origin, requestedCapabilities, reason });
    const approvals = await this.getPendingOriginApprovalsMap();
    const uniqueCapabilities = Array.from(new Set(requestedCapabilities.length > 0 ? requestedCapabilities : ['read', 'transact'])) as KeetaCapability[];
    const approval: PendingOriginApproval = {
      id: this.generateApprovalId(),
      origin,
      pageUrl,
      createdAt: Date.now(),
      requestedCapabilities: uniqueCapabilities,
      reason,
    };
    secureLogger.debug('[KeetaWallet] Created approval object:', approval);
    approvals[approval.id] = approval;
    secureLogger.debug('[KeetaWallet] Storing approval in map, total approvals now:', Object.keys(approvals).length);
    await this.savePendingOriginApprovals(approvals);
    await this.notifyPendingApprovalsUpdated();
    secureLogger.debug('[KeetaWallet] Approval stored and notifications sent');
    return approval;
  }

  private async removePendingOriginApproval(approvalId: string): Promise<void> {
    secureLogger.debug('[KeetaWallet] removePendingOriginApproval called for ID:', approvalId);
    const approvals = await this.getPendingOriginApprovalsMap();
    if (!approvals[approvalId]) {
      secureLogger.debug('[KeetaWallet] Approval not found, nothing to remove');
      return;
    }

    secureLogger.debug('[KeetaWallet] Removing approval:', approvals[approvalId]);
    delete approvals[approvalId];
    await this.savePendingOriginApprovals(approvals);
    await this.notifyPendingApprovalsUpdated();
    secureLogger.debug('[KeetaWallet] Approval removed and notifications sent');
  }

  private async listPendingOriginApprovals(): Promise<PendingOriginApproval[]> {
    secureLogger.debug('[KeetaWallet] listPendingOriginApprovals called');
    const approvals = await this.getPendingOriginApprovalsMap();
    secureLogger.debug('[KeetaWallet] Raw approvals map:', approvals);
    const sortedApprovals = Object.values(approvals).sort((a, b) => a.createdAt - b.createdAt);
    secureLogger.debug('[KeetaWallet] Sorted approvals:', sortedApprovals);
    return sortedApprovals;
  }

  private async getPendingOriginApproval(approvalId: string): Promise<PendingOriginApproval | null> {
    const approvals = await this.getPendingOriginApprovalsMap();
    return approvals[approvalId] ?? null;
  }

  private async getPendingDappRequestsMap(): Promise<PendingRequestMap> {
    try {
      const requests = await dappRequestStore.getAllRequests();
      return Object.fromEntries(requests.map(r => [r.id, r]));
    } catch (error) {
      secureLogger.warn('Failed to read pending dapp requests:', error);
      return {};
    }
  }


  private async addPendingDappRequest(
    origin: string,
    pageUrl: string | null,
    request: PendingRequestInput,
  ): Promise<PendingDappRequest> {
    const _requests = await this.getPendingDappRequestsMap();
    
    const baseRequest = {
      id: this.generateRequestId(),
      origin,
      pageUrl,
      createdAt: Date.now(),
    } as const;

    let created: PendingDappRequest;

    switch (request.requestType) {
      case 'transaction':
        created = {
          ...baseRequest,
          requestType: 'transaction',
          transaction: request.transaction,
          ...(request.risk ? { risk: request.risk } : {}),
        } satisfies PendingTransactionRequest;
        break;
      case 'signMessage':
        created = {
          ...baseRequest,
          requestType: 'signMessage',
          message: request.message,
        } satisfies PendingSignMessageRequest;
        break;
      case 'sendTokens':
        created = {
          ...baseRequest,
          requestType: 'sendTokens',
          recipient: request.recipient,
          amount: request.amount,
          token: request.token,
        } satisfies PendingSendTokensRequest;
        break;
      case 'receiveTokens':
        created = {
          ...baseRequest,
          requestType: 'receiveTokens',
          sender: request.sender,
          amount: request.amount,
          token: request.token,
        } satisfies PendingReceiveTokensRequest;
        break;
      case 'createToken':
        created = {
          ...baseRequest,
          requestType: 'createToken',
          name: request.name,
          symbol: request.symbol,
          decimals: request.decimals,
          initialSupply: request.initialSupply,
          accessMode: request.accessMode,
        } satisfies PendingCreateTokenRequest;
        break;
      case 'modifyTokenSupply':
        created = {
          ...baseRequest,
          requestType: 'modifyTokenSupply',
          tokenAddress: request.tokenAddress,
          amount: request.amount,
          operation: request.operation,
        } satisfies PendingModifyTokenSupplyRequest;
        break;
      case 'modifyTokenBalance':
        created = {
          ...baseRequest,
          requestType: 'modifyTokenBalance',
          account: request.account,
          amount: request.amount,
          tokenAddress: request.tokenAddress,
        } satisfies PendingModifyTokenBalanceRequest;
        break;
      case 'updatePermissions':
        created = {
          ...baseRequest,
          requestType: 'updatePermissions',
          account: request.account,
          permissions: request.permissions,
          ...(request.target ? { target: request.target } : {}),
        } satisfies PendingUpdatePermissionsRequest;
        break;
      case 'setInfo':
        created = {
          ...baseRequest,
          requestType: 'setInfo',
          info: request.info,
          account: request.account,
        } satisfies PendingSetInfoRequest;
        break;
      case 'createStorageAccount':
        created = {
          ...baseRequest,
          requestType: 'createStorageAccount',
          name: request.name,
          description: request.description,
          metadata: request.metadata,
          permissions: request.permissions,
        } satisfies PendingCreateStorageAccountRequest;
        break;
      case 'switchNetwork':
        created = {
          ...baseRequest,
          requestType: 'switchNetwork',
          network: request.network,
          chainId: request.chainId,
        } satisfies PendingSwitchNetworkRequest;
        break;
      case 'builderPublish':
        created = {
          ...baseRequest,
          requestType: 'builderPublish',
          operations: request.operations,
          summary: request.summary,
        };
        break;
      default:
        throw new Error(`Unsupported pending request type: ${(request as { requestType: string }).requestType}`);
    }

    await dappRequestStore.addRequest(created);
    secureLogger.debug('[ADD_PENDING_REQUEST] ✅ Request saved to IndexedDB with ID:', created.id);
    await this.notifyPendingRequestsUpdated();
    return created;
  }

  private async removePendingDappRequest(requestId: string): Promise<void> {
    await dappRequestStore.removeRequest(requestId);
    await this.notifyPendingRequestsUpdated();
  }

  private async listPendingDappRequests(): Promise<PendingDappRequest[]> {
    secureLogger.debug('[LIST_PENDING] Fetching pending dapp requests from storage...');
    const requests = await this.getPendingDappRequestsMap();
    secureLogger.debug('[LIST_PENDING] Requests map:', requests);
    secureLogger.debug('[LIST_PENDING] Request count:', Object.keys(requests).length);
    const sorted = Object.values(requests).sort((a, b) => a.createdAt - b.createdAt);
    secureLogger.debug('[LIST_PENDING] Sorted requests:', sorted);
    return sorted;
  }

  private async getPendingDappRequest(requestId: string): Promise<PendingDappRequest | null> {
    const requests = await this.getPendingDappRequestsMap();
    return requests[requestId] ?? null;
  }

  private async waitForApprovalDecision(approvalId: string): Promise<void> {
    secureLogger.debug('[KeetaWallet] waitForApprovalDecision called for approval ID:', approvalId);
    const earlyDecision = this.pendingApprovalDecisions.get(approvalId);
    secureLogger.debug('[KeetaWallet] Early decision found:', earlyDecision);
    
    if (earlyDecision) {
      this.pendingApprovalDecisions.delete(approvalId);
      if (earlyDecision === 'approve') {
        secureLogger.debug('[KeetaWallet] Early approval decision, returning');
        return;
      }
      secureLogger.debug('[KeetaWallet] Early rejection decision, throwing error');
      throw makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'User rejected the request');
    }

    await new Promise<void>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        this.approvalResultResolvers.delete(approvalId);
        this.pendingApprovalDecisions.delete(approvalId);
        const timeoutError = makeSerializedError(
          KETA_ERROR_CODES.USER_REJECTED_REQUEST,
          'Approval timed out',
        );
        reject(timeoutError);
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
          reject(error);
        },
      };

      this.approvalResultResolvers.set(approvalId, completion);
    });
  }

  private async waitForRequestCompletion(requestId: string): Promise<string> {
    const earlyDecision = this.pendingRequestDecisions.get(requestId);
    if (earlyDecision) {
      this.pendingRequestDecisions.delete(requestId);
      if (earlyDecision.decision === 'approve') {
        const result = typeof earlyDecision.result === 'string' ? earlyDecision.result : null;
        if (result) {
          return result;
        }
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid approval response payload');
      }
      throw makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'User rejected the request');
    }

    return new Promise<string>((resolve, reject) => {
      const timeoutId = setTimeout(() => {
        this.requestResultResolvers.delete(requestId);
        this.pendingRequestDecisions.delete(requestId);
        const timeoutError = makeSerializedError(
          KETA_ERROR_CODES.USER_REJECTED_REQUEST,
          'Approval timed out',
        );
        reject(timeoutError);
        void this.removePendingDappRequest(requestId);
      }, APPROVAL_TIMEOUT_MS);

      const completion: RequestCompletion = {
        resolve: (result) => {
          clearTimeout(timeoutId);
          this.requestResultResolvers.delete(requestId);
          this.pendingRequestDecisions.delete(requestId);
          resolve(typeof result === 'string' ? result : String(result ?? ''));
        },
        reject: (error) => {
          clearTimeout(timeoutId);
          this.requestResultResolvers.delete(requestId);
          this.pendingRequestDecisions.delete(requestId);
          reject(error);
        },
      };

      this.requestResultResolvers.set(requestId, completion);
    });
  }

  private async buildBuilderPendingRequestPayload(
    operations: Array<Record<string, unknown>>,
  ): Promise<{
    operations: PendingBuilderPublishRequest['operations'];
    summary: PendingBuilderPublishRequest['summary'];
  }> {
    const validated = BuilderOperationsSchema.safeParse(operations);
    if (!validated.success) {
      throw makeSerializedError(
        KETA_ERROR_CODES.UNKNOWN_ERROR,
        'Invalid builder operations payload',
      );
    }

    const normalisedOperations = parseBuilderOperations(validated.data);
    const warnings: BuilderSummaryWarning[] = [];

    const sendSummary = parseBuilderSendSummary(validated.data);
    const receiveSummary = parseBuilderReceiveSummary(validated.data);
    const otherSummary = parseBuilderOtherSummary(validated.data);

    const metadataCache = new Map<string, BuilderTokenMetadata | null>();
    const ensureTokenMetadata = async (
      tokenAddress: string | undefined,
      existing: BuilderTokenMetadata | null | undefined,
    ): Promise<BuilderTokenMetadata | null> => {
      if (!tokenAddress) {
        return existing ?? null;
      }

      if (metadataCache.has(tokenAddress)) {
        return metadataCache.get(tokenAddress) ?? null;
      }

      const metadata = existing ?? (await this.getKeetaTokenMetadata(tokenAddress));
      if (!metadata) {
        addBuilderWarning(warnings, {
          code: 'TOKEN_METADATA_MISSING',
          message: 'Token metadata is missing. Amount formatting may be imprecise.',
          token: tokenAddress,
        });
      }

      metadataCache.set(tokenAddress, metadata ?? null);
      return metadata ?? null;
    };

    const sendOperations = await Promise.all(
      sendSummary.map(async (entry) => ({
        ...entry,
        tokenMetadata: await ensureTokenMetadata(entry.token, entry.tokenMetadata),
      })),
    );

    const receiveOperations = await Promise.all(
      receiveSummary.map(async (entry) => ({
        ...entry,
        tokenMetadata: await ensureTokenMetadata(entry.token, entry.tokenMetadata),
      })),
    );

    const transfers: BuilderTransferSummary[] = [];
    sendOperations.forEach((entry, _index) => {
      transfers.push({
        id: transfers.length,
        type: 'send',
        amount: entry.amount,
        token: entry.token,
        from: null,
        to: entry.to,
        tokenMetadata: entry.tokenMetadata,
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
        tokenMetadata: entry.tokenMetadata,
      });
    });

    for (const operation of validated.data) {
      if (!isSupportedBuilderOperationType(operation.type)) {
        addBuilderWarning(warnings, {
          code: 'UNSUPPORTED_OPERATION',
          message: `Operation "${operation.type}" may not be fully supported by the wallet UI.`,
        });
      }
    }

    const networkFee = await this.estimateBuilderNetworkFee(validated.data, warnings);

    return {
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
        warnings,
      },
    };
  }

  private async estimateBuilderNetworkFee(
    operations: Array<Record<string, unknown>>,
    warnings: BuilderSummaryWarning[],
  ): Promise<BuilderNetworkFeeSummary | null> {
    try {
      globalThis.console.log('[TOKEN_DEBUG] estimateBuilderNetworkFee: Called', {
        operationCount: operations.length,
        operations: operations.map((op) => {
          if (!op || typeof op !== 'object') {
            return { type: 'invalid', algorithm: 'invalid' };
          }
          const typedOp = op as Record<string, unknown>;
          return {
            type: typedOp.type,
            algorithm: typedOp.algorithm,
            hasType: 'type' in typedOp,
            hasAlgorithm: 'algorithm' in typedOp,
            keys: Object.keys(typedOp),
          };
        }),
      });
      
      // NOTE: For fee estimation, we don't need to compute blocks during preparation
      // The network handles fee calculation automatically, and quoteBuilderFee will call computeBlocks() itself
      // We just need to build the operations without extracting accounts
      // This avoids issues with placeholder accounts that aren't available until blocks are computed
      
      globalThis.console.log('[TOKEN_DEBUG] estimateBuilderNetworkFee: Preparing builder for fee estimation (no block computation)', {
        operationCount: operations.length,
      });
      
      const { client, builder } = await this.prepareBuilderExecution(operations, {
        computeBlocksAfterGenerateIdentifier: false, // Don't compute blocks - quoteBuilderFee will handle it
      });
      const fee = await quoteBuilderFee(client, builder);

      const tokenAddress = toTokenAddressString(client.baseToken);
      let decimals = 9;
      let fieldType: 'decimalPlaces' | 'decimals' = 'decimalPlaces';
      let ticker = 'KTA';

      if (tokenAddress) {
        const metadata = await this.getKeetaTokenMetadata(tokenAddress);
        if (metadata) {
          decimals = typeof metadata.decimals === 'number' ? metadata.decimals : decimals;
          fieldType = metadata.fieldType ?? fieldType;
          ticker = metadata.ticker || ticker;
        } else {
          addBuilderWarning(warnings, {
            code: 'TOKEN_METADATA_MISSING',
            message: 'Failed to load base token metadata for network fee display.',
            token: tokenAddress,
          });
        }
      }

      const formatted = formatTokenAmountWithCommas(BigInt(fee), decimals, fieldType);

      return {
        amount: fee.toString(),
        formatted,
        token: tokenAddress ?? null,
        decimals,
        fieldType,
        ticker,
      } satisfies BuilderNetworkFeeSummary;
    } catch (error) {
      addBuilderWarning(warnings, {
        code: 'FEE_ESTIMATION_FAILED',
        message:
          error instanceof Error ? error.message : 'Failed to estimate network fee for this builder request.',
      });
      return null;
    }
  }

  private async queueBuilderApprovalRequest(
    operations: Array<Record<string, unknown>>,
    origin: string,
    pageUrl: string | null,
    payload?: {
      operations: PendingBuilderPublishRequest['operations'];
      summary: PendingBuilderPublishRequest['summary'];
    },
  ): Promise<string> {
    const requestPayload = payload ?? await this.buildBuilderPendingRequestPayload(operations);

    const request = await this.addPendingDappRequest(origin, pageUrl, {
      requestType: 'builderPublish',
      ...requestPayload,
    });

    const lockedState = await this.getWalletLockedState();
    await this.openWalletWindow(lockedState === true);
    await this.waitForRequestCompletion(request.id);
    return request.id;
  }

  private async queueNetworkSwitchRequest(
    origin: string,
    pageUrl: string | null,
    network: KeetaNetworkName,
  ): Promise<void> {
    const request = await this.addPendingDappRequest(origin, pageUrl, {
      requestType: 'switchNetwork',
      network,
      chainId: this.buildNetworkInfo(network).chainId,
    });

    const lockedState = await this.getWalletLockedState();
    await this.openWalletWindow(lockedState === true);
    await this.waitForRequestCompletion(request.id);
  }

  private async prepareBuilderExecution(
    operations: Array<Record<string, unknown>>,
    options?: { computeBlocksAfterGenerateIdentifier?: boolean },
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
      if (!op || typeof op !== 'object') return false;
      const typedOp = op as Record<string, unknown>;
      const opType = typedOp.type;
      const algorithm = typedOp.algorithm;
      const isGenerateIdentifier = opType === 'generateIdentifier';
      const isTokenAlgorithm = typeof algorithm === 'string' && algorithm.toUpperCase() === 'TOKEN';
      const result = isGenerateIdentifier && isTokenAlgorithm;
      
      if (isGenerateIdentifier) {
        globalThis.console.log('[TOKEN_DEBUG] prepareBuilderExecution: Checking for token generation', {
          opType,
          algorithm,
          algorithmType: typeof algorithm,
          isGenerateIdentifier,
          isTokenAlgorithm,
          result,
        });
      }
      
      return result;
    });
    
    // ADDITIONAL SAFEGUARD: If we see generateIdentifier followed by modifyTokenSupply or setInfo,
    // we MUST compute blocks after generation (even if algorithm isn't explicitly TOKEN)
    // This handles edge cases where the algorithm might not be set correctly
    let hasGenerateIdentifierWithSubsequentOps = false;
    for (let i = 0; i < operations.length; i++) {
      const op = operations[i];
      if (op && typeof op === 'object' && (op as Record<string, unknown>).type === 'generateIdentifier') {
        // Check if there are any operations after this that need the generated account
        const subsequentOps = operations.slice(i + 1);
        const hasModifyTokenSupply = subsequentOps.some((subOp) => 
          subOp && typeof subOp === 'object' && (subOp as Record<string, unknown>).type === 'modifyTokenSupply'
        );
        const hasSetInfo = subsequentOps.some((subOp) => 
          subOp && typeof subOp === 'object' && (subOp as Record<string, unknown>).type === 'setInfo'
        );
        
        if (hasModifyTokenSupply || hasSetInfo) {
          hasGenerateIdentifierWithSubsequentOps = true;
          globalThis.console.log('[TOKEN_DEBUG] prepareBuilderExecution: Found generateIdentifier followed by operations that need account', {
            hasModifyTokenSupply,
            hasSetInfo,
            operationIndex: i,
            totalOperations: operations.length,
          });
          break;
        }
      }
    }
    
    // ULTRA-SAFE CHECK: If generateIdentifier exists at all and there are multiple operations,
    // assume we need to compute blocks (this catches edge cases where algorithm field is missing)
    const hasGenerateIdentifier = operations.some((op) => 
      op && typeof op === 'object' && (op as Record<string, unknown>).type === 'generateIdentifier'
    );
    const hasMultipleOperations = operations.length > 1;
    const shouldForceComputeForMultipleOps = hasGenerateIdentifier && hasMultipleOperations;
    
    if (shouldForceComputeForMultipleOps && !hasTokenGenerationInOps && !hasGenerateIdentifierWithSubsequentOps) {
      globalThis.console.warn('[TOKEN_DEBUG] prepareBuilderExecution: generateIdentifier with multiple operations detected - forcing block computation', {
        hasGenerateIdentifier,
        hasMultipleOperations,
        operationCount: operations.length,
      });
    }
    
    // Force compute blocks if token generation is detected OR if generateIdentifier is followed by operations that need it
    // OR if generateIdentifier exists with multiple operations (ultra-safe fallback)
    const finalShouldComputeAfterGenerate = shouldComputeAfterGenerate || hasTokenGenerationInOps || hasGenerateIdentifierWithSubsequentOps || shouldForceComputeForMultipleOps;
    
    if ((hasTokenGenerationInOps || hasGenerateIdentifierWithSubsequentOps || shouldForceComputeForMultipleOps) && !shouldComputeAfterGenerate) {
      globalThis.console.warn('[TOKEN_DEBUG] prepareBuilderExecution: Token generation detected but computeBlocksAfterGenerateIdentifier was false. Forcing to true.', {
        hasTokenGenerationInOps,
        hasGenerateIdentifierWithSubsequentOps,
        shouldForceComputeForMultipleOps,
        shouldComputeAfterGenerate,
        finalShouldComputeAfterGenerate,
      });
    }
    
    globalThis.console.log('[TOKEN_DEBUG] prepareBuilderExecution: Client account details', {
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
      optionsValue: options,
    });

    globalThis.console.log('[TOKEN_DEBUG] prepareBuilderExecution: Starting', {
      operationCount: operations.length,
      userAccount: userAccountStr,
      operations: operations.map((op) => ({
        type: (op as { type?: unknown }).type,
        algorithm: (op as { algorithm?: unknown }).algorithm,
        hasOptions: !!(op as { options?: unknown }).options,
        optionsAccount: (op as { options?: { account?: unknown } }).options?.account,
      })),
    });

    builder.updateAccounts({
      account: client.account,
      ...(signerAccount ? { signer: signerAccount } : {}),
    });

    let generatedAccount: AccountReferenceData | null = null;
    let tokenGenerationDetected = false;

    for (let i = 0; i < operations.length; i++) {
      const rawOperation = operations[i];
      if (!isObject(rawOperation) || typeof rawOperation.type !== 'string') {
        continue;
      }

      const operation = rawOperation as Record<string, unknown>;

      globalThis.console.log(`[TOKEN_DEBUG] prepareBuilderExecution: Processing operation ${i + 1}/${operations.length}`, {
        type: operation.type,
        hasGeneratedAccount: !!generatedAccount,
        generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null,
        tokenGenerationDetected,
      });

      switch (operation.type) {
        case 'generateIdentifier': {
          const algorithm = typeof operation.algorithm === 'string' ? operation.algorithm.toUpperCase() : '';
          globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Processing', { algorithm });
          
          if (algorithm === 'STORAGE') {
            try {
              globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Generating STORAGE account');
              const pending = builder.generateIdentifier(KeetaNet.lib.Account.AccountKeyAlgorithm.STORAGE);
              
              // NOTE: We cannot access pending.account until blocks are computed
              // Store a placeholder - account will be extracted after computeBuilderBlocks
              // The pending object itself can be used as a reference in subsequent operations
              generatedAccount = { 
                publicKeyString: '_PENDING_STORAGE_', 
                _serialized: true,
              };
              globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Storage account generation initiated (account will be available after blocks computed)', {
                hasPending: !!pending,
              });
            } catch (error) {
              globalThis.console.error('[TOKEN_DEBUG] generateIdentifier: Storage generation failed', {
                error,
                errorMessage: error instanceof Error ? error.message : String(error),
                errorStack: error instanceof Error ? error.stack : undefined,
              });
              throw makeSerializedError(
                KETA_ERROR_CODES.UNKNOWN_ERROR,
                error instanceof Error ? error.message : 'Failed to generate storage account identifier',
              );
            }
          } else if (algorithm === 'TOKEN') {
            try {
              globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Generating TOKEN account');
              const pending = builder.generateIdentifier(KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN);
              
              // CRITICAL: If we're computing blocks (not publishing), compute blocks immediately after generating identifier
              // This is required to "seal" the token identifier and make pending.account available
              // According to Keeta docs: generateIdentifier → computeBuilderBlocks → modifyTokenSupply → setInfo
              if (finalShouldComputeAfterGenerate) {
                globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Computing blocks immediately after TOKEN generation');
                try {
                  await client.computeBuilderBlocks(builder);
                  globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: ✅ Blocks computed for TOKEN');
                } catch (computeError) {
                  globalThis.console.error('[TOKEN_DEBUG] generateIdentifier: ❌ Failed to compute blocks for TOKEN', {
                    error: computeError,
                    errorMessage: computeError instanceof Error ? computeError.message : String(computeError),
                    errorStack: computeError instanceof Error ? computeError.stack : undefined,
                  });
                  throw makeSerializedError(
                    KETA_ERROR_CODES.UNKNOWN_ERROR,
                    `Failed to compute blocks for token account: ${computeError instanceof Error ? computeError.message : 'Unknown error'}`,
                  );
                }
              }
              
              // After computing blocks (if we did), pending.account should now be available
              // Extract the account string
              // According to Keeta docs: token.account.publicKeyString.get() after computeBuilderBlocks
              let accountCandidate: string | null = null;
              
              globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Attempting to extract account', {
                shouldComputeAfterGenerate: finalShouldComputeAfterGenerate,
                hasPending: !!pending,
                pendingType: typeof pending,
                pendingKeys: pending && typeof pending === 'object' ? Object.keys(pending) : [],
                hasAccountProperty: pending && typeof pending === 'object' && 'account' in pending,
                // Try to see if pending itself is an account-like object
                hasPublicKeyString: pending && typeof pending === 'object' && 'publicKeyString' in pending,
              });
              
              // Try multiple approaches to extract the account
              try {
                // Approach 1: pending.account (standard way)
                if (finalShouldComputeAfterGenerate && pending && typeof pending === 'object' && 'account' in pending) {
                  const pendingAccount = (pending as { account?: unknown }).account;
                  
                  globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: pendingAccount details', {
                    hasPendingAccount: !!pendingAccount,
                    pendingAccountType: typeof pendingAccount,
                    isAccountInstance: KeetaNet.lib.Account.isInstance?.(pendingAccount),
                    pendingAccountKeys: pendingAccount && typeof pendingAccount === 'object' ? Object.keys(pendingAccount) : [],
                  });
                  
                  if (pendingAccount) {
                    // Try multiple methods to extract the account string
                    // 1. If it's an AccountInstance, use publicKeyString.get()
                    if (KeetaNet.lib.Account.isInstance?.(pendingAccount)) {
                      try {
                        const accountInstance = pendingAccount as AccountInstance;
                        const publicKeyString = (accountInstance as { publicKeyString?: { get?: () => string } }).publicKeyString;
                        
                        globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: AccountInstance details', {
                          hasPublicKeyString: !!publicKeyString,
                          publicKeyStringType: typeof publicKeyString,
                          hasGetMethod: publicKeyString && typeof publicKeyString === 'object' && typeof publicKeyString.get === 'function',
                        });
                        
                        if (publicKeyString && typeof publicKeyString.get === 'function') {
                          accountCandidate = publicKeyString.get();
                          globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Extracted via publicKeyString.get()', {
                            account: accountCandidate,
                          });
                        } else if (typeof publicKeyString === 'string') {
                          accountCandidate = publicKeyString;
                          globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Extracted via publicKeyString (string)', {
                            account: accountCandidate,
                          });
                        } else {
                          accountCandidate = toAccountString(accountInstance);
                          globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Extracted via toAccountString', {
                            account: accountCandidate,
                          });
                        }
                      } catch (instanceError) {
                        globalThis.console.warn('[TOKEN_DEBUG] generateIdentifier: Failed to extract from AccountInstance', {
                          error: instanceError,
                          errorMessage: instanceError instanceof Error ? instanceError.message : String(instanceError),
                        });
                        // Fall back to toAccountString
                        accountCandidate = toAccountString(pendingAccount);
                      }
                    } else {
                      // Try toAccountString for other types
                      accountCandidate = toAccountString(pendingAccount);
                      globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Extracted via toAccountString (non-AccountInstance)', {
                        account: accountCandidate,
                      });
                    }
                  }
                }
                
                // Approach 2: If pending itself has publicKeyString (maybe pending IS the account)
                if (!accountCandidate && pending && typeof pending === 'object' && 'publicKeyString' in pending) {
                  globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Trying pending.publicKeyString directly');
                  const pendingPublicKey = (pending as { publicKeyString?: { get?: () => string } | string }).publicKeyString;
                  if (pendingPublicKey && typeof pendingPublicKey === 'object' && typeof pendingPublicKey.get === 'function') {
                    accountCandidate = pendingPublicKey.get();
                    globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Extracted via pending.publicKeyString.get()', {
                      account: accountCandidate,
                    });
                  } else if (typeof pendingPublicKey === 'string') {
                    accountCandidate = pendingPublicKey;
                    globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Extracted via pending.publicKeyString (string)', {
                      account: accountCandidate,
                    });
                  }
                }
                
                // Approach 3: Try toAccountString on pending itself
                if (!accountCandidate && pending) {
                  accountCandidate = toAccountString(pending);
                  if (accountCandidate) {
                    globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Extracted via toAccountString(pending)', {
                      account: accountCandidate,
                    });
                  }
                }
                
                if (accountCandidate) {
                  globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: ✅ Successfully extracted account after computing blocks', {
                    account: accountCandidate,
                  });
                } else {
                  globalThis.console.warn('[TOKEN_DEBUG] generateIdentifier: All extraction methods failed - account not available');
                }
              } catch (extractError) {
                globalThis.console.error('[TOKEN_DEBUG] generateIdentifier: Error extracting account after computing blocks', {
                  error: extractError,
                  errorMessage: extractError instanceof Error ? extractError.message : String(extractError),
                  errorStack: extractError instanceof Error ? extractError.stack : undefined,
                });
              }
              
              // If we still don't have the account, try to get it from the builder's computed blocks
              if (!accountCandidate && finalShouldComputeAfterGenerate) {
                try {
                  // After computeBuilderBlocks, the pending account should be available
                  // Try accessing it again with different methods
                  if (pending && typeof pending === 'object') {
                    // Try accessing account property directly
                    const pendingWithAccount = pending as { account?: unknown };
                    if (pendingWithAccount.account) {
                      // Try as AccountInstance first
                      if (KeetaNet.lib.Account.isInstance?.(pendingWithAccount.account)) {
                        const accountInstance = pendingWithAccount.account as AccountInstance;
                        const publicKeyString = (accountInstance as { publicKeyString?: { get?: () => string } }).publicKeyString;
                        if (publicKeyString && typeof publicKeyString.get === 'function') {
                          accountCandidate = publicKeyString.get();
                        }
                      }
                      
                      // If still no account, try toAccountString
                      if (!accountCandidate) {
                        accountCandidate = toAccountString(pendingWithAccount.account);
                      }
                      
                      if (accountCandidate) {
                        globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: Extracted account from pending object (retry)', {
                          account: accountCandidate,
                        });
                      }
                    }
                  }
                } catch (retryError) {
                  globalThis.console.warn('[TOKEN_DEBUG] generateIdentifier: Retry extraction failed', {
                    error: retryError,
                  });
                }
              }
              
              if (accountCandidate) {
                generatedAccount = { publicKeyString: accountCandidate, _serialized: true };
                tokenGenerationDetected = true;
                globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: ✅ TOKEN account generated', {
                  tokenAccount: accountCandidate,
                  userAccount: userAccountStr,
                  accountsMatch: accountCandidate === userAccountStr,
                  blocksComputed: finalShouldComputeAfterGenerate,
                });
                secureLogger.debug('[BUILDER_PUBLISH] Token account generated:', accountCandidate);
              } else {
                // If we didn't compute blocks, we can't extract the account yet
                // Store a placeholder - account will be extracted after computeBuilderBlocks
                generatedAccount = { 
                  publicKeyString: '_PENDING_TOKEN_', 
                  _serialized: true,
                };
                tokenGenerationDetected = true;
                globalThis.console.log('[TOKEN_DEBUG] generateIdentifier: ✅ TOKEN account generation initiated (account will be available after blocks computed)', {
                  hasPending: !!pending,
                  userAccount: userAccountStr,
                  blocksComputed: finalShouldComputeAfterGenerate,
                });
                secureLogger.debug('[BUILDER_PUBLISH] Token account generation initiated');
              }
            } catch (error) {
              globalThis.console.error('[TOKEN_DEBUG] generateIdentifier: TOKEN generation failed', {
                error,
                errorMessage: error instanceof Error ? error.message : String(error),
                errorStack: error instanceof Error ? error.stack : undefined,
              });
              throw makeSerializedError(
                KETA_ERROR_CODES.UNKNOWN_ERROR,
                error instanceof Error ? error.message : 'Failed to generate token account identifier',
              );
            }
          }
          break;
        }

        case 'setInfo': {
          globalThis.console.log('[TOKEN_DEBUG] setInfo: Processing setInfo operation', {
            hasOptions: !!operation.options,
            optionsType: typeof operation.options,
            optionsAccount: (operation.options as { account?: unknown })?.account,
            tokenGenerationDetected,
            hasGeneratedAccount: !!generatedAccount,
            generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null,
          });
          
          const info = toAccountInfo(operation.info);
          const options = isObject(operation.options)
            ? toBuilderBlockOptions(operation.options as Record<string, unknown>, generatedAccount)
            : undefined;
          
          globalThis.console.log('[TOKEN_DEBUG] setInfo: After toBuilderBlockOptions', {
            hasOptions: !!options,
            optionsAccount: options?.account ? toAccountString(options.account) : null,
            hasGeneratedAccount: !!generatedAccount,
            generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null,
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
                globalThis.console.log('[TOKEN_DEBUG] setInfo: ✅ Using generated token account (priority)', {
                  targetAccount: targetAccountStr,
                });
                secureLogger.debug('[BUILDER_PUBLISH] Using generated token account for setInfo');
              } else {
                globalThis.console.warn('[TOKEN_DEBUG] setInfo: Failed to convert generatedAccount to AccountInstance', {
                  generatedAccount,
                });
              }
            }
            
            // Fall back to options.account if no generated account available
            if (!targetAccount) {
              globalThis.console.log('[TOKEN_DEBUG] setInfo: Falling back to options.account or generatedAccount');
              targetAccount = options?.account ?? toAccountInstance(generatedAccount);
              if (targetAccount) {
                const targetAccountStr = toAccountString(targetAccount);
                globalThis.console.log('[TOKEN_DEBUG] setInfo: Using fallback account', {
                  targetAccount: targetAccountStr,
                  source: options?.account ? 'options.account' : 'generatedAccount',
                });
              }
            }
            
            if (!targetAccount) {
              globalThis.console.error('[TOKEN_DEBUG] setInfo: ❌ No target account resolved', {
                tokenGenerationDetected,
                hasGeneratedAccount: !!generatedAccount,
                hasOptionsAccount: !!options?.account,
              });
              throw makeSerializedError(
                KETA_ERROR_CODES.UNKNOWN_ERROR,
                'setInfo operation requires an account. Token account may not have been generated yet.',
              );
            }
            
            const targetAccountStr = toAccountString(targetAccount);
            globalThis.console.log('[TOKEN_DEBUG] setInfo: Target account resolved', {
              targetAccount: targetAccountStr,
              userAccount: userAccountStr,
            });
            
            // CRITICAL VALIDATION: If this is a token creation flow, prevent setInfo on user's keyed account
            if (tokenGenerationDetected) {
              const userAccountInstance = client.account;
              const isUserAccount = isKeyedAccount(targetAccount, userAccountInstance);
              
              globalThis.console.log('[TOKEN_DEBUG] setInfo: Validation check', {
                tokenGenerationDetected,
                targetAccount: targetAccountStr,
                userAccount: userAccountStr,
                isUserAccount,
              });
              
              if (isUserAccount) {
                // If the provided account is the user's account but we have a generated token account, use that instead
                const generatedAccountInstance = toAccountInstance(generatedAccount);
                if (generatedAccountInstance) {
                  const generatedAccountStr = toAccountString(generatedAccountInstance);
                  globalThis.console.warn('[TOKEN_DEBUG] setInfo: ⚠️ REDIRECTING - setInfo was called on user account during token creation', {
                    originalTarget: targetAccountStr,
                    redirectingTo: generatedAccountStr,
                  });
                  secureLogger.warn(
                    '[BUILDER_PUBLISH] setInfo was called on user account during token creation. Redirecting to generated token account.',
                  );
                  targetAccount = generatedAccountInstance;
                } else {
                  globalThis.console.error('[TOKEN_DEBUG] setInfo: ❌ Cannot redirect - generatedAccount conversion failed', {
                    generatedAccount,
                  });
                  throw makeSerializedError(
                    KETA_ERROR_CODES.UNKNOWN_ERROR,
                    'setInfo cannot be called on user account during token creation. Token account must be used.',
                  );
                }
              } else {
                globalThis.console.log('[TOKEN_DEBUG] setInfo: ✅ Validation passed - target account is not user account');
              }
            }
            
            const finalTargetAccountStr = toAccountString(targetAccount);
            globalThis.console.log('[TOKEN_DEBUG] setInfo: ✅ Final target account for setInfo', {
              finalTargetAccount: finalTargetAccountStr,
              userAccount: userAccountStr,
              accountsMatch: finalTargetAccountStr === userAccountStr,
            });
            
            builder.setInfo(info, { ...options, account: targetAccount });
          }
          break;
        }

        case 'updatePermissions': {
          const accountCandidate =
            toAccountInstance(operation.account as AccountReferenceData | string | AccountInstance | null | undefined) ??
            toAccountInstance(generatedAccount);
          const permissions = toAcceptedPermissions(operation.permissions);
          if (!accountCandidate || !permissions) {
            break;
          }

          const tokenCandidate = toAccountInstance(
            operation.token as AccountReferenceData | string | AccountInstance | null | undefined,
          );
          const method =
            typeof operation.method === 'string'
              ? (toAdjustMethodName(operation.method) as BuilderUpdatePermissionsParams[3])
              : undefined;
          const options = isObject(operation.options)
            ? toBuilderBlockOptions(operation.options as Record<string, unknown>, generatedAccount)
            : undefined;

          builder.updatePermissions(accountCandidate, permissions, tokenCandidate ?? undefined, method, options);
          break;
        }

        case 'send': {
          const toAccount = toAccountInstance(
            operation.to as AccountReferenceData | string | AccountInstance | null | undefined,
          );
          const tokenAccount =
            toAccountInstance((operation as { token?: AccountReferenceData | string | AccountInstance }).token) ??
            (client.baseToken as BuilderSendParams[2]);
          const amountValue = toAmountString((operation as { amount?: unknown }).amount);
          const externalData =
            (operation as { data?: unknown }).data ??
            (operation as { external?: unknown }).external ??
            (operation as { externalData?: unknown }).externalData;

          if (!toAccount || !amountValue) {
            break;
          }

          builder.send(
            toAccount as BuilderSendParams[0],
            BigInt(amountValue),
            tokenAccount as BuilderSendParams[2],
            externalData as BuilderSendParams[3],
          );
          break;
        }

        case 'receive': {
          const fromAccount = toAccountInstance(
            operation.from as AccountReferenceData | string | AccountInstance | null | undefined,
          );
          const tokenAccount =
            toAccountInstance((operation as { token?: AccountReferenceData | string | AccountInstance }).token) ??
            (client.baseToken as BuilderReceiveParams[2]);
          const amountValue = toAmountString((operation as { amount?: unknown }).amount);
          const conditional =
            typeof (operation as { conditional?: unknown }).conditional === 'boolean'
              ? (operation as { conditional: boolean }).conditional
              : undefined;

          if (!fromAccount || !amountValue) {
            break;
          }

          builder.receive(
            fromAccount as BuilderReceiveParams[0],
            BigInt(amountValue),
            tokenAccount as BuilderReceiveParams[2],
            conditional as BuilderReceiveParams[3],
          );
          break;
        }

        case 'modifyTokenSupply': {
          globalThis.console.log('[TOKEN_DEBUG] modifyTokenSupply: Processing modifyTokenSupply operation', {
            amount: (operation as { amount?: unknown }).amount,
            hasOptions: !!operation.options,
            optionsAccount: (operation.options as { account?: unknown })?.account,
            tokenGenerationDetected,
            hasGeneratedAccount: !!generatedAccount,
            generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null,
          });
          
          const amountValue = toAmountString((operation as { amount?: unknown }).amount);
          const options = isObject(operation.options)
            ? toBuilderBlockOptions(operation.options as Record<string, unknown>, generatedAccount)
            : undefined;

          globalThis.console.log('[TOKEN_DEBUG] modifyTokenSupply: After toBuilderBlockOptions', {
            amountValue,
            hasOptions: !!options,
            optionsAccount: options?.account ? toAccountString(options.account) : null,
            hasGeneratedAccount: !!generatedAccount,
            generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null,
          });

          if (!amountValue) {
            globalThis.console.warn('[TOKEN_DEBUG] modifyTokenSupply: No amount value, skipping');
            break;
          }

          // CRITICAL: modifyTokenSupply MUST have an account - use generatedAccount if not provided
          // Do not default to user's account
          let tokenAccount = options?.account ?? toAccountInstance(generatedAccount);
          
          globalThis.console.log('[TOKEN_DEBUG] modifyTokenSupply: Initial tokenAccount resolution', {
            tokenAccount: tokenAccount ? toAccountString(tokenAccount) : null,
            source: options?.account ? 'options.account' : 'generatedAccount',
            generatedAccountValue: generatedAccount ? generatedAccount.publicKeyString : null,
            isPlaceholder: generatedAccount?.publicKeyString === '_PENDING_TOKEN_',
          });
          
          // If generatedAccount is a placeholder, we need to extract it from the builder's pending accounts
          // This happens when generateIdentifier was processed but blocks weren't computed yet
          if (!tokenAccount && generatedAccount?.publicKeyString === '_PENDING_TOKEN_') {
            globalThis.console.log('[TOKEN_DEBUG] modifyTokenSupply: Generated account is placeholder, checking if generateIdentifier is in operations');
            // Check if generateIdentifier operation is in the current operations array
            // If so, it should have been processed already and account extracted
            // If not, we need to look for it in a previous call (not possible) or require explicit account
            const hasGenerateIdentifier = operations.some((op) => 
              op && typeof op === 'object' && 'type' in op && op.type === 'generateIdentifier'
            );
            if (hasGenerateIdentifier) {
              globalThis.console.log('[TOKEN_DEBUG] modifyTokenSupply: generateIdentifier found in operations, account should be extracted');
              // The account should have been extracted when generateIdentifier was processed
              // But if it's still a placeholder, blocks might not have been computed yet
              // In this case, we need to wait for blocks to be computed first
            } else {
              globalThis.console.error('[TOKEN_DEBUG] modifyTokenSupply: generateIdentifier not in operations, cannot resolve account');
            }
          }
          
          // If we detected token generation, prioritize generatedAccount
          if (tokenGenerationDetected && generatedAccount && !tokenAccount) {
            // Check if generatedAccount is a valid account string (not placeholder)
            if (generatedAccount.publicKeyString && generatedAccount.publicKeyString !== '_PENDING_TOKEN_') {
              globalThis.console.log('[TOKEN_DEBUG] modifyTokenSupply: Retrying with generatedAccount (priority)');
              tokenAccount = toAccountInstance(generatedAccount);
              if (tokenAccount) {
                globalThis.console.log('[TOKEN_DEBUG] modifyTokenSupply: ✅ Resolved tokenAccount from generatedAccount', {
                  tokenAccount: toAccountString(tokenAccount),
                });
              }
            } else {
              globalThis.console.warn('[TOKEN_DEBUG] modifyTokenSupply: Generated account is placeholder, cannot use it');
            }
          }
          
          if (!tokenAccount) {
            // For fee estimation (when computeBlocksAfterGenerateIdentifier is false),
            // we can use the user's account as a temporary fallback since the network handles fees automatically
            // and quoteBuilderFee will compute blocks which will resolve the actual token account
            if (!finalShouldComputeAfterGenerate && generatedAccount?.publicKeyString === '_PENDING_TOKEN_') {
              globalThis.console.warn('[TOKEN_DEBUG] modifyTokenSupply: Using user account as temporary fallback for fee estimation', {
                userAccount: userAccountStr,
                reason: 'Token account not available yet, but fee estimation doesn\'t require actual account',
              });
              tokenAccount = client.account;
            } else {
              globalThis.console.error('[TOKEN_DEBUG] modifyTokenSupply: ❌ No tokenAccount resolved', {
                tokenGenerationDetected,
                hasGeneratedAccount: !!generatedAccount,
                hasOptionsAccount: !!options?.account,
                finalShouldComputeAfterGenerate,
              });
              throw makeSerializedError(
                KETA_ERROR_CODES.UNKNOWN_ERROR,
                'modifyTokenSupply operation requires an account. Token account may not have been generated yet.',
              );
            }
          }
          
          const tokenAccountStr = toAccountString(tokenAccount);
          globalThis.console.log('[TOKEN_DEBUG] modifyTokenSupply: Token account resolved', {
            tokenAccount: tokenAccountStr,
            userAccount: userAccountStr,
          });
          
          // CRITICAL VALIDATION: Prevent modifyTokenSupply on user's keyed account
          // EXCEPTION: Skip validation for fee estimation (when computeBlocksAfterGenerateIdentifier is false)
          // since we use user account as temporary fallback and network handles fees automatically
          if (tokenGenerationDetected && finalShouldComputeAfterGenerate) {
            const userAccountInstance = client.account;
            const isUserAccount = isKeyedAccount(tokenAccount, userAccountInstance);
            
            globalThis.console.log('[TOKEN_DEBUG] modifyTokenSupply: Validation check', {
              tokenGenerationDetected,
              tokenAccount: tokenAccountStr,
              userAccount: userAccountStr,
              isUserAccount,
            });
            
            if (isUserAccount) {
              // If the provided account is the user's account but we have a generated token account, use that instead
              const generatedAccountInstance = toAccountInstance(generatedAccount);
              if (generatedAccountInstance) {
                const generatedAccountStr = toAccountString(generatedAccountInstance);
                globalThis.console.warn('[TOKEN_DEBUG] modifyTokenSupply: ⚠️ REDIRECTING - modifyTokenSupply was called on user account', {
                  originalTokenAccount: tokenAccountStr,
                  redirectingTo: generatedAccountStr,
                });
                secureLogger.warn(
                  '[BUILDER_PUBLISH] modifyTokenSupply was called on user account during token creation. Redirecting to generated token account.',
                );
                tokenAccount = generatedAccountInstance;
              } else {
                globalThis.console.error('[TOKEN_DEBUG] modifyTokenSupply: ❌ Cannot redirect - generatedAccount conversion failed', {
                  generatedAccount,
                });
                throw makeSerializedError(
                  KETA_ERROR_CODES.UNKNOWN_ERROR,
                  'modifyTokenSupply cannot be called on user account during token creation. Token account must be used.',
                );
              }
            } else {
              globalThis.console.log('[TOKEN_DEBUG] modifyTokenSupply: ✅ Validation passed - token account is not user account');
            }
          }

          const finalTokenAccountStr = toAccountString(tokenAccount);
          globalThis.console.log('[TOKEN_DEBUG] modifyTokenSupply: ✅ Final token account for modifyTokenSupply', {
            finalTokenAccount: finalTokenAccountStr,
            userAccount: userAccountStr,
            accountsMatch: finalTokenAccountStr === userAccountStr,
            amount: amountValue,
          });

          builder.modifyTokenSupply(BigInt(amountValue), { account: tokenAccount });
          break;
        }

        default:
          break;
      }
    }

    globalThis.console.log('[TOKEN_DEBUG] prepareBuilderExecution: Completed', {
      hasGeneratedAccount: !!generatedAccount,
      generatedAccount: generatedAccount ? generatedAccount.publicKeyString : null,
      tokenGenerationDetected,
    });

    return { client, builder, generatedAccount };
  }

  private extractRequestResultValue(request: PendingDappRequest, payload: unknown): string {
    if (typeof payload === 'string' && payload.trim().length > 0) {
      return payload;
    }

    if (isObject(payload)) {
      const record = payload as Record<string, unknown>;
      const candidates = [record.result, record.txHash, record.signature];
      for (const candidate of candidates) {
        if (typeof candidate === 'string' && candidate.trim().length > 0) {
          return candidate;
        }
      }
    }

    throw makeSerializedError(
      KETA_ERROR_CODES.UNKNOWN_ERROR,
      request.requestType === 'transaction'
        ? 'Invalid transaction approval payload'
        : 'Invalid signature approval payload',
    );
  }

  private async handleRequestDecision(
    requestId: string,
    decision: ApprovalDecision,
    payload: unknown,
  ): Promise<void> {
    if (!requestId) {
      return;
    }

    this.pendingRequestDecisions.delete(requestId);
    const resolver = this.requestResultResolvers.get(requestId);
    const rejectionError = makeSerializedError(
      KETA_ERROR_CODES.USER_REJECTED_REQUEST,
      'User rejected the request',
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

    if (decision === 'approve') {
      const result = this.extractRequestResultValue(request, payload);
      if (resolver) {
        resolver.resolve(result);
      } else {
        this.pendingRequestDecisions.set(requestId, { decision, result });
      }
    } else {
      if (resolver) {
        resolver.reject(rejectionError);
      } else {
        this.pendingRequestDecisions.set(requestId, { decision });
      }
    }

    await this.removePendingDappRequest(requestId);
    if (decision === 'approve') {
      await this.broadcastStateToOrigin(request.origin);
    }
  }

  private async listConnectedOrigins(): Promise<ConnectedOriginInfo[]> {
    const permissions = await this.getOriginPermissions();
    return Object.entries(permissions)
      .filter(([, info]) => Boolean(info?.approved))
      .map(([origin, info]) => {
        const approvedAt = typeof info?.approvedAt === 'number' ? info.approvedAt : null;
        const lastUsed = typeof info?.lastUsed === 'number' ? info.lastUsed : approvedAt;
        const record: ConnectedOriginInfo = { origin, approvedAt, lastUsed };
        return record;
      })
      .sort((a, b) => {
        const aValue = a.lastUsed ?? 0;
        const bValue = b.lastUsed ?? 0;
        return bValue - aValue;
      });
  }

  private async disconnectOrigin(origin: string): Promise<void> {
    if (!origin) {
      return;
    }

    const permissions = await this.getOriginPermissions();
    const existing = permissions[origin];
    if (existing) {
      const capabilitiesToRemove = extractCapabilityKeys(existing.capabilities);
      delete permissions[origin];
      await chrome.storage.local.set({ [ORIGIN_PERMISSIONS_KEY]: permissions });
      if (capabilitiesToRemove.length > 0) {
        await this.removeCapabilitySecrets(origin, capabilitiesToRemove);
      }
    }

    await this.broadcastStateToOrigin(origin);
  }

  private async handleApprovalDecision(approvalId: string, decision: ApprovalDecision): Promise<void> {
    secureLogger.debug('[KeetaWallet] handleApprovalDecision called for approvalId:', approvalId, 'decision:', decision);
    secureLogger.debug('[KeetaWallet] Current pending decisions before processing:', Array.from(this.pendingApprovalDecisions.entries()));
    secureLogger.debug('[KeetaWallet] Current approval result resolvers:', Array.from(this.approvalResultResolvers.keys()));
    
    if (!approvalId) {
      secureLogger.debug('[KeetaWallet] No approvalId provided, returning early');
      return;
    }

    const resolver = this.approvalResultResolvers.get(approvalId);
    secureLogger.debug('[KeetaWallet] Resolver found for approvalId:', approvalId, 'resolver exists:', !!resolver);
    if (resolver) {
      if (decision === 'approve') {
        // Get the origin from the pending approval and mark it as approved
        const pendingApproval = await this.getPendingOriginApproval(approvalId);
        if (pendingApproval) {
          if (pendingApproval.reason === 'connect') {
            await this.setOriginApproved(pendingApproval.origin, true);
            // Verify the approval was persisted before proceeding
            const isApproved = await this.isOriginApproved(pendingApproval.origin);
            secureLogger.debug('[KeetaWallet] Origin approval persisted:', pendingApproval.origin, 'approved:', isApproved);
          }
          if (pendingApproval.requestedCapabilities?.length) {
            await this.grantCapabilities(pendingApproval.origin, pendingApproval.requestedCapabilities);
          }
          await this.broadcastStateToOrigin(pendingApproval.origin);
        }
        resolver.resolve();
      } else {
        resolver.reject(
          makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'User rejected the request'),
        );
      }
    } else {
      secureLogger.debug('[KeetaWallet] Setting early decision for approvalId:', approvalId, 'decision:', decision);
      secureLogger.debug('[KeetaWallet] Current pending decisions before set:', Array.from(this.pendingApprovalDecisions.entries()));
      if (decision === 'approve') {
        const pendingApproval = await this.getPendingOriginApproval(approvalId);
        if (pendingApproval) {
          if (pendingApproval.reason === 'connect') {
            await this.setOriginApproved(pendingApproval.origin, true);
            // Verify the approval was persisted before proceeding
            const isApproved = await this.isOriginApproved(pendingApproval.origin);
            secureLogger.debug('[KeetaWallet] Origin approval persisted (early decision):', pendingApproval.origin, 'approved:', isApproved);
          }
          if (pendingApproval.requestedCapabilities?.length) {
            await this.grantCapabilities(pendingApproval.origin, pendingApproval.requestedCapabilities);
          }
          await this.broadcastStateToOrigin(pendingApproval.origin);
        }
      }
      this.pendingApprovalDecisions.set(approvalId, decision);
      secureLogger.debug('[KeetaWallet] Current pending decisions after set:', Array.from(this.pendingApprovalDecisions.entries()));
    }

    await this.removePendingOriginApproval(approvalId);
  }

  private async notifyPendingApprovalsUpdated(): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.runtime?.id) {
      return;
    }

    try {
      await sendRuntimeMessage({ type: PENDING_APPROVALS_UPDATE_MESSAGE });
    } catch {
      // Ignore cases where no listeners are registered.
    }
  }

  private async notifyPendingRequestsUpdated(): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.runtime?.id) {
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

    // Log dApp request for network detection
    secureLogger.debug('[KeetaWallet] dApp request:', { method, origin, pageUrl });

    try {
    switch (method) {
      case 'keeta_requestAccounts': {
        const capabilityParam = isObject(params[0]) ? (params[0] as { capabilities?: unknown }).capabilities : undefined;
        const requestedCapabilities = this.parseRequestedCapabilities(capabilityParam);
        await this.ensureOriginApproval(origin, pageUrl, requestedCapabilities);
        return { id: message.id, result: await this.getAccounts() };
      }

      case 'keeta_getAccounts': {
        const approved = await this.isOriginApproved(origin);
        if (!approved) {
          return { id: message.id, result: [] };
        }
        await this.touchOrigin(origin);
        return { id: message.id, result: await this.getAccounts() };
      }

      case 'keeta_isLocked': {
        const lockedState = await this.getWalletLockedState();
        return { id: message.id, result: lockedState ?? true };
      }


      case 'keeta_sendTransaction': {
        await this.assertOriginApproved(origin);
        const transaction = ensureTransaction(params[0]);
        await this.ensureCapabilities(origin, pageUrl, ['transact']);
        const capabilityToken = this.extractCapabilityToken(params[1]);
        await this.requireCapabilityToken(origin, 'transact', capabilityToken);
        return { id: message.id, result: await this.sendTransaction(transaction, origin, pageUrl) };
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
        return { id: message.id, result: await this.signMessage(messageToSign, origin, pageUrl) };
      }

      case 'keeta_requestCapabilities': {
        secureLogger.debug('[KeetaWallet] keeta_requestCapabilities called with params:', params);
        await this.assertOriginApproved(origin);
        const requested = this.parseRequestedCapabilities(params[0]);
        secureLogger.debug('[KeetaWallet] Parsed requested capabilities:', requested);
        await this.ensureCapabilities(origin, pageUrl, requested);
        const tokens = await this.getCapabilityTokensForOrigin(origin, requested);
        return { id: message.id, result: tokens };
      }

      case 'keeta_refreshCapabilities': {
        await this.assertOriginApproved(origin);
        await this.touchOrigin(origin);
        const requested = this.parseRequestedCapabilities(params[0]);
        const tokens = await this.refreshCapabilitiesForOrigin(origin, pageUrl, requested);
        return { id: message.id, result: tokens };
      }


      case 'keeta_getNetwork': {
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['read']);
        const capabilityToken = this.extractCapabilityToken(params[0]);
        await this.requireCapabilityToken(origin, 'read', capabilityToken);
        await this.touchOrigin(origin);
        const network = await this.getNetwork();

        // Log network request for debugging
        secureLogger.debug('[KeetaWallet] Network requested by dApp:', { method, origin, network: network.name });

        return { id: message.id, result: network };
      }

      case 'keeta_switchNetwork': {
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['network']);
        const capabilityToken = this.extractCapabilityToken(params[1]);
        await this.requireCapabilityToken(origin, 'network', capabilityToken);
        const networkName = parseNetworkName(params[0]);
        await this.queueNetworkSwitchRequest(origin, pageUrl, networkName);
        await this.broadcastChainChange();
        return { id: message.id, result: null };
      }

      // Native Keeta SDK APIs
      case 'keeta_getAccount': {
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['read']);
        const capabilityToken = this.extractCapabilityToken(params[0]);
        await this.requireCapabilityToken(origin, 'read', capabilityToken);
        await this.touchOrigin(origin);
        return { id: message.id, result: await this.getKeetaAccount() };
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
        return { id: message.id, result: balance };
      }

      case 'keeta_getNormalizedBalances': {
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['read']);
        const capabilityToken = this.extractCapabilityToken(params[0]);
        await this.requireCapabilityToken(origin, 'read', capabilityToken);
        await this.touchOrigin(origin);

        try {
          const normalized = await this.getNormalizedTokenBalances();
          return { id: message.id, result: normalized };
        } catch (error) {
          secureLogger.error('Failed to get normalized balances:', error);
          throw makeSerializedError(KETA_ERROR_CODES.BALANCE_UNAVAILABLE, 'Unable to fetch normalized balances');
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
        return { id: message.id, result: balances };
      }

      case 'keeta_getUserClient': {
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['transact']);
        await this.touchOrigin(origin);
        
        // Check if wallet is locked and prompt for unlock if needed
        const lockedState = await this.getWalletLockedState();
        if (lockedState === true) {
          throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Wallet is locked. Please unlock to access user client.');
        }

        // Just verify the client exists and return success
        await this.getUserClient();
        
        secureLogger.debug('getUserClient verified, returning success');
        
        // Return only plain JSON
        const safeResponse = { success: true };
        const serializedResponse = safeSerialize(safeResponse, 'getUserClient response');
        return { id: message.id, result: serializedResponse ?? { success: true } };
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

        const generatedRecord =
          (generated as { account?: unknown } | null | undefined)?.account ?? generated;

        const publicKeyCandidate =
          (generatedRecord as { publicKeyString?: unknown } | null | undefined)?.publicKeyString;

        const publicKeyString =
          typeof publicKeyCandidate === 'string'
            ? publicKeyCandidate
            : typeof (generatedRecord as { toString?: () => string } | null | undefined)?.toString === 'function'
              ? (generatedRecord as { toString: () => string }).toString()
              : undefined;
        
        // Create a serializable account reference that matches the expected structure
        const serialized = {
          account: {
            publicKeyString: publicKeyString,
            _serialized: true,
          },
          publicKeyString: publicKeyString,
        };
        
        return { id: message.id, result: serialized };
      }

      case 'keeta_builder_computeBlocks': {
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['transact']);
        await this.touchOrigin(origin);

        const operations = Array.isArray(params[0]) ? (params[0] as Array<Record<string, unknown>>) : null;
        if (!operations) {
          throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Operations must be an array');
        }

        globalThis.console.log('[TOKEN_DEBUG] keeta_builder_computeBlocks: Starting', {
          operationCount: operations.length,
          operations: operations.map((op) => ({
            type: (op as { type?: unknown }).type,
            algorithm: (op as { algorithm?: unknown }).algorithm,
          })),
        });

        try {
          globalThis.console.log('[TOKEN_DEBUG] keeta_builder_computeBlocks: Preparing builder execution');
          const { client, builder } = await this.prepareBuilderExecution(operations, { computeBlocksAfterGenerateIdentifier: true });
          
          globalThis.console.log('[TOKEN_DEBUG] keeta_builder_computeBlocks: Builder prepared, checking builder state', {
            hasBuilder: !!builder,
            builderType: typeof builder,
            hasClient: !!client,
            operationCount: operations.length,
          });
          
          // Validate that we have operations to compute blocks for
          if (operations.length === 0) {
            globalThis.console.warn('[TOKEN_DEBUG] keeta_builder_computeBlocks: No operations to compute blocks for');
            throw makeSerializedError(
              KETA_ERROR_CODES.UNKNOWN_ERROR,
              'Cannot compute blocks: no operations provided',
            );
          }
          
          // Check if builder has required methods
          if (!builder || typeof (builder as { generateIdentifier?: unknown }).generateIdentifier !== 'function') {
            globalThis.console.error('[TOKEN_DEBUG] keeta_builder_computeBlocks: Builder is invalid or missing methods');
            throw makeSerializedError(
              KETA_ERROR_CODES.UNKNOWN_ERROR,
              'Builder is invalid or not properly initialized',
            );
          }
          
          globalThis.console.log('[TOKEN_DEBUG] keeta_builder_computeBlocks: Calling client.computeBuilderBlocks');
          try {
            const result = await client.computeBuilderBlocks(builder);
            
            // Note: Blocks were already computed in prepareBuilderExecution if generateIdentifier was present
            // The account should have been extracted there
            
            if (!result || !result.blocks || !Array.isArray(result.blocks)) {
              globalThis.console.error('[TOKEN_DEBUG] keeta_builder_computeBlocks: Invalid result from computeBuilderBlocks', {
                result,
                hasBlocks: !!result?.blocks,
                blocksIsArray: Array.isArray(result?.blocks),
              });
              throw makeSerializedError(
                KETA_ERROR_CODES.UNKNOWN_ERROR,
                'computeBuilderBlocks returned invalid result: missing blocks array',
              );
            }
            
            globalThis.console.log('[TOKEN_DEBUG] keeta_builder_computeBlocks: ✅ Success', {
              blockCount: result.blocks.length,
              hasBlocks: true,
            });
            
            const serializedBlocks = result.blocks.map((block, index) => {
              try {
                const bytes = block.toBytes();
                const byteArray = Array.from(new Uint8Array(bytes));
                const hashValue =
                  typeof block.hash?.toString === 'function'
                    ? block.hash.toString()
                    : typeof block.hash === 'string'
                      ? block.hash
                      : null;

                globalThis.console.log(`[TOKEN_DEBUG] keeta_builder_computeBlocks: Serializing block ${index + 1}/${result.blocks.length}`, {
                  hash: hashValue,
                  bytesLength: byteArray.length,
                });

                return {
                  bytes: byteArray,
                  bytesHex: byteArray.map((byte) => byte.toString(16).padStart(2, '0')).join(''),
                  hash: hashValue,
                };
              } catch (blockError) {
                globalThis.console.error(`[TOKEN_DEBUG] keeta_builder_computeBlocks: Error serializing block ${index}`, {
                  error: blockError,
                  block,
                });
                return {
                  bytes: [],
                  bytesHex: '',
                  hash: null,
                };
              }
            });

            return {
              id: message.id,
              result: {
                blocks: serializedBlocks,
                success: true,
              },
            };
          } catch (computeError) {
            globalThis.console.error('[TOKEN_DEBUG] keeta_builder_computeBlocks: ❌ Error in client.computeBuilderBlocks', {
              error: computeError,
              errorMessage: computeError instanceof Error ? computeError.message : String(computeError),
              errorStack: computeError instanceof Error ? computeError.stack : undefined,
              errorName: computeError instanceof Error ? computeError.name : undefined,
              // Log the full error object for debugging
              errorString: String(computeError),
              errorJSON: JSON.stringify(computeError, Object.getOwnPropertyNames(computeError)),
            });
            
            // Check for common validation errors and provide clearer messages
            const errorMessage = computeError instanceof Error ? computeError.message : String(computeError);
            if (errorMessage.includes('name does not fit proper format')) {
              throw makeSerializedError(
                KETA_ERROR_CODES.UNKNOWN_ERROR,
                'Token name must contain only uppercase letters (A-Z) and underscores (_). Example: MY_TOKEN_NAME',
              );
            }
            
            throw computeError;
          }
        } catch (error) {
          globalThis.console.error('[TOKEN_DEBUG] keeta_builder_computeBlocks: ❌ Error computing blocks', {
            error,
            errorMessage: error instanceof Error ? error.message : String(error),
            errorStack: error instanceof Error ? error.stack : undefined,
            errorName: error instanceof Error ? error.name : undefined,
            operations,
          });
          
          secureLogger.error('[BUILDER_COMPUTE_BLOCKS] Error computing blocks:', error);
          
          // Check if it's already a serialized error
          if (isSerializedError(error)) {
            throw error;
          }
          
          throw makeSerializedError(
            KETA_ERROR_CODES.UNKNOWN_ERROR,
            error instanceof Error ? `Failed to compute blocks: ${error.message}` : 'Failed to compute blocks',
          );
        }
      }

      case 'keeta_builder_publish': {
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['transact']);
        await this.touchOrigin(origin);

        const operations = Array.isArray(params[0]) ? (params[0] as Array<Record<string, unknown>>) : null;
        if (!operations) {
          throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Operations must be an array');
        }

        const storageRequest = this.extractStorageCreationRequestFromBuilder(operations);
        if (storageRequest) {
          if (storageRequest.hasUnsupportedOperations) {
            throw makeSerializedError(
              KETA_ERROR_CODES.UNKNOWN_ERROR,
              'Storage account creation via builder must be requested separately.',
            );
          }

          secureLogger.info('[BUILDER_PUBLISH] Intercepted storage creation via builder for approval flow');
          return {
            id: message.id,
            result: await this.createKeetaStorageAccount(
              storageRequest.name,
              storageRequest.description,
              storageRequest.metadata,
              storageRequest.permissions,
              origin,
              pageUrl,
            ),
          };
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

        try {
          // For token creation flows, we need to compute blocks first to extract the account
          // Check if this is a token creation flow (has generateIdentifier with TOKEN algorithm)
          const hasTokenGeneration = operations.some(
            (op) =>
              isObject(op) &&
              typeof op.type === 'string' &&
              op.type === 'generateIdentifier' &&
              typeof op.algorithm === 'string' &&
              op.algorithm.toUpperCase() === 'TOKEN',
          );
          
          // If this is a token creation flow, compute blocks first to make the account available
          // This is safe because publishBuilder will call computeBuilderBlocks internally anyway
          const { client, builder: initialBuilder, generatedAccount: initialGeneratedAccount } = await this.prepareBuilderExecution(
            operations,
            hasTokenGeneration ? { computeBlocksAfterGenerateIdentifier: true } : undefined,
          );
          
          // If we computed blocks, extract the account from the builder's pending accounts
          // This matches the pattern in token-creation.ts where pendingToken.account is used after computeBlocks()
          let finalGeneratedAccount = initialGeneratedAccount;
          if (hasTokenGeneration && initialGeneratedAccount?.publicKeyString === '_PENDING_TOKEN_') {
            globalThis.console.log('[TOKEN_DEBUG] keeta_builder_publish: Account still pending, extracting from builder after computeBlocks');
            try {
              // After computeBlocks(), the pending account should be available
              // We need to extract it from the builder's internal state
              // The builder should have the pending account stored internally
              await client.computeBuilderBlocks(initialBuilder);
              
              // Try to extract account from builder's pending accounts
              // The builder might store pending accounts in an internal structure
              // We'll need to look for the token account in the builder's state
              const builderState = (initialBuilder as { state?: unknown; pendingAccounts?: unknown[]; accounts?: unknown[] });
              if (builderState?.pendingAccounts && Array.isArray(builderState.pendingAccounts) && builderState.pendingAccounts.length > 0) {
                const pendingAccount = builderState.pendingAccounts[0];
                const extractedAccount = toAccountString(pendingAccount);
                if (extractedAccount) {
                  finalGeneratedAccount = { publicKeyString: extractedAccount, _serialized: true };
                  globalThis.console.log('[TOKEN_DEBUG] keeta_builder_publish: ✅ Extracted account from builder pendingAccounts', {
                    account: extractedAccount,
                  });
                }
              }
              
              // If that didn't work, try to re-process operations to extract the account
              if (!finalGeneratedAccount || finalGeneratedAccount.publicKeyString === '_PENDING_TOKEN_') {
                globalThis.console.log('[TOKEN_DEBUG] keeta_builder_publish: Re-processing operations to extract account');
                const { generatedAccount: reprocessedAccount } = await this.prepareBuilderExecution(
                  operations,
                  { computeBlocksAfterGenerateIdentifier: true },
                );
                if (reprocessedAccount && reprocessedAccount.publicKeyString !== '_PENDING_TOKEN_') {
                  finalGeneratedAccount = reprocessedAccount;
                  globalThis.console.log('[TOKEN_DEBUG] keeta_builder_publish: ✅ Extracted account from re-processing', {
                    account: reprocessedAccount.publicKeyString,
                  });
                }
              }
            } catch (extractError) {
              globalThis.console.error('[TOKEN_DEBUG] keeta_builder_publish: Failed to extract account from builder', {
                error: extractError,
              });
            }
          }
          
          // Use the builder with extracted account
          const builder = initialBuilder;
          const generatedAccount = finalGeneratedAccount;
          
          // If we computed blocks, we need to call computeBuilderBlocks again before publishing
          // because publishBuilder expects blocks to already be computed
          if (hasTokenGeneration) {
            globalThis.console.log('[TOKEN_DEBUG] keeta_builder_publish: Computing blocks before publishing (token creation flow)', {
              hasGeneratedAccount: !!generatedAccount,
              generatedAccountValue: generatedAccount?.publicKeyString,
            });
            await client.computeBuilderBlocks(builder);
            globalThis.console.log('[TOKEN_DEBUG] keeta_builder_publish: ✅ Blocks computed, ready to publish');
          }
          
          const publishResult = await client.publishBuilder(builder);

          const generatedAddress = generatedAccount ? toAccountString(generatedAccount) : null;
          const accountsField = (publishResult as { accounts?: unknown[] }).accounts;
          const firstAccount = Array.isArray(accountsField) ? accountsField[0] : null;
          const accountCandidate =
            generatedAddress ??
            toAccountString((publishResult as { account?: unknown }).account) ??
            toAccountString(firstAccount);

          let serializedBlocks: Array<{ hash: string | null }> | null = null;
          if (publishResult && typeof publishResult === 'object' && 'blocks' in publishResult) {
            const blocksCandidate = (publishResult as { blocks?: unknown }).blocks;
            if (Array.isArray(blocksCandidate)) {
              serializedBlocks = blocksCandidate.map((block) => {
                if (!block || typeof block !== 'object') {
                  return { hash: null };
                }
                const hashCandidate = (block as { hash?: unknown }).hash;
                if (typeof hashCandidate === 'string') {
                  return { hash: hashCandidate };
                }
                if (
                  hashCandidate &&
                  typeof hashCandidate === 'object' &&
                  'toString' in hashCandidate &&
                  typeof (hashCandidate as { toString: unknown }).toString === 'function'
                ) {
                  try {
                    const value = (hashCandidate as { toString: () => string }).toString();
                    return { hash: typeof value === 'string' ? value : null };
                  } catch {
                    return { hash: null };
                  }
                }
                return { hash: null };
              });
            }
          }

          try {
            const txHash = serializedBlocks && serializedBlocks.length > 0 ? serializedBlocks[0]?.hash ?? null : null;
            const timestamp = Date.now();

            await chrome.storage.local.set({
              lastTransaction: { kind: 'transaction-submitted', transactionHash: txHash, timestamp },
              lastActivityEvent: { kind: 'builder-published', transactionHash: txHash, timestamp },
            });

            try {
              const tabs = await chrome.tabs.query({});
              for (const tab of tabs) {
                if (typeof tab.id === 'number') {
                  try {
                    await chrome.tabs.sendMessage(tab.id, {
                      type: 'DEBUG_LOG',
                      data: {
                        source: 'WALLET_PROVIDER',
                        message: 'Builder published; activity event stored',
                        debugData: { txHash, timestamp },
                      },
                    });
                  } catch (error) {
                    secureLogger.debug('wallet-provider debug broadcast failed', error);
                  }
                }
              }
            } catch (error) {
              secureLogger.debug('wallet-provider tabs query failed', error);
            }
          } catch (error) {
            secureLogger.debug('wallet-provider store activity event failed', error);
          }

          return {
            id: message.id,
            result: {
              account: accountCandidate ? { publicKeyString: accountCandidate } : null,
              accounts: null,
              blocks: serializedBlocks,
              success: true,
            },
          };
        } catch (error) {
          secureLogger.error('[BUILDER_PUBLISH] Failed to publish builder:', error);
          if (isSerializedError(error)) {
            throw error;
          }
          throw makeSerializedError(
            KETA_ERROR_CODES.UNKNOWN_ERROR,
            error instanceof Error ? error.message : 'Failed to publish builder',
          );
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
        return { id: message.id, result: await this.sendKeetaTokens(recipient, amount, token, origin, pageUrl) };
      }

      case 'keeta_receive': {
        await this.assertOriginApproved(origin);
        const sender = ensureString(params[0], 'Sender parameter is required');
        const amount = ensureString(params[1], 'Amount parameter is required');
        const token = ensureString(params[2], 'Token parameter is required');
        await this.ensureCapabilities(origin, pageUrl, ['transact']);
        const capabilityToken = this.extractCapabilityToken(params[3]);
        await this.requireCapabilityToken(origin, 'transact', capabilityToken);
        return { id: message.id, result: await this.receiveKeetaTokens(sender, amount, token, origin, pageUrl) };
      }

      case 'keeta_createToken': {
        await this.assertOriginApproved(origin);
        const name = ensureString(params[0], 'Token name is required');
        const symbol = ensureString(params[1], 'Token symbol is required');
        const decimals = ensureInteger(params[2], 'Token decimals must be an integer');
        const initialSupply = ensureString(params[3], 'Initial supply parameter is required');
        const accessMode = ensureString(params[4], 'Access mode parameter is required');
        await this.ensureCapabilities(origin, pageUrl, ['transact']);
        const capabilityToken = this.extractCapabilityToken(params[5]);
        await this.requireCapabilityToken(origin, 'transact', capabilityToken);
        return { id: message.id, result: await this.createKeetaToken(name, symbol, decimals, initialSupply, accessMode, origin, pageUrl) };
      }

      case 'keeta_modifyTokenSupply': {
        await this.assertOriginApproved(origin);
        const tokenAddress = ensureString(params[0], 'Token address parameter is required');
        const amount = ensureString(params[1], 'Amount parameter is required');
        const operation = ensureString(params[2], 'Operation parameter is required');
        await this.ensureCapabilities(origin, pageUrl, ['transact']);
        const capabilityToken = this.extractCapabilityToken(params[3]);
        await this.requireCapabilityToken(origin, 'transact', capabilityToken);
        return { id: message.id, result: await this.modifyKeetaTokenSupply(tokenAddress, amount, operation, origin, pageUrl) };
      }

      case 'keeta_modifyTokenBalance': {
        await this.assertOriginApproved(origin);
        const account = ensureString(params[0], 'Account parameter is required');
        const amount = ensureString(params[1], 'Amount parameter is required');
        const tokenAddress = ensureString(params[2], 'Token address parameter is required');
        await this.ensureCapabilities(origin, pageUrl, ['transact']);
        const capabilityToken = this.extractCapabilityToken(params[3]);
        await this.requireCapabilityToken(origin, 'transact', capabilityToken);
        return { id: message.id, result: await this.modifyKeetaTokenBalance(account, amount, tokenAddress, origin, pageUrl) };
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
        return { id: message.id, result: await this.updateKeetaPermissions(account, permissions, target, origin, pageUrl) };
      }

      case 'keeta_setInfo': {
        await this.assertOriginApproved(origin);
        const info = ensureRecord(params[0], 'Info parameter must be an object');
        const account = ensureString(params[1], 'Account parameter is required');
        await this.ensureCapabilities(origin, pageUrl, ['transact']);
        const capabilityToken = this.extractCapabilityToken(params[2]);
        await this.requireCapabilityToken(origin, 'transact', capabilityToken);
        return { id: message.id, result: await this.setKeetaInfo(info, account, origin, pageUrl) };
      }

      case 'keeta_getAccountInfo': {
        await this.assertOriginApproved(origin);
        const accountAddress = ensureString(params[0], 'Account address parameter is required');
        return { id: message.id, result: await this.getKeetaAccountInfo(accountAddress) };
      }

      case 'keeta_listStorageAccountsByOwner': {
        await this.assertOriginApproved(origin);
        const owner = ensureString(params[0], 'Owner address parameter is required');
        return { id: message.id, result: await this.listKeetaStorageAccountsByOwner(owner) };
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
        return { id: message.id, result: await this.createKeetaStorageAccount(name, description, metadata, permissions, origin, pageUrl) };
      }

      case 'keeta_getNetworkInfo': {
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['read']);
        await this.touchOrigin(origin);
        return { id: message.id, result: await this.getKeetaNetworkInfo() };
      }

      case 'keeta_getBaseToken': {
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['read']);
        await this.touchOrigin(origin);
        return { id: message.id, result: await this.getKeetaBaseToken() };
      }

      case 'keeta_getAccountState': {
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['read']);
        const accountParam = ensureString(params[0], 'Account address parameter is required');
        const accountAddress = normalizeAccountPublicKey(accountParam);
        if (!accountAddress) {
          throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid account address provided');
        }

        try {
          const { client } = await this.getUserClient();
          const accountRef = KeetaNet.lib.Account.fromPublicKeyString(accountAddress);
          const state = await client.state({ account: accountRef });

          await this.touchOrigin(origin);

          const balances = Array.isArray(state?.balances)
            ? state.balances.map((entry) => {
                const record = entry as Record<string, unknown>;
                const tokenRef = record.token ?? record.account ?? record.address ?? null;
                return {
                  token: toTokenAddressString(tokenRef),
                  balance: normaliseBigIntString(record.balance ?? record.amount ?? 0n),
                  decimals: typeof record.decimals === 'number' ? record.decimals : null,
                  metadata: typeof record.metadata === 'string' ? record.metadata : null,
                };
              })
            : [];

          return {
            id: message.id,
            result: {
              account: accountAddress,
              info: state?.info ?? null,
              metadata: state?.info?.metadata ?? null,
              balances,
              raw: state,
            },
          };
        } catch (error) {
          secureLogger.error('Failed to get account state:', error);
          throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to fetch account state');
        }
      }

      case 'keeta_getHistory': {
        // Deprecated: Route to keeta_getActivity with default depth=20
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['read']);
        const capabilityToken = this.extractCapabilityToken(params[0]);
        await this.requireCapabilityToken(origin, 'read', typeof capabilityToken === 'string' ? capabilityToken : null);
        await this.touchOrigin(origin);
        // Route to keeta_getActivity with bounded depth - handle inline
        const forwardParams = [{ depth: 20 }, capabilityToken ? { capabilityToken } : undefined].filter(Boolean);
        // Process as keeta_getActivity case
        const activityParams = Array.isArray(forwardParams) ? forwardParams : [];
        const activityOptsCandidate = activityParams[0];
        let activityOptions: { depth?: number; cursor?: string } = {};
        let activityCapabilityToken: unknown = undefined;

        if (activityOptsCandidate && typeof activityOptsCandidate === 'object' && !Array.isArray(activityOptsCandidate)) {
          const HistoryOptionsSchema = z.object({
            depth: z.number().int().min(1).max(100).optional(),
            cursor: z.string().min(1).optional(),
          });
          const parsed = HistoryOptionsSchema.safeParse(activityOptsCandidate);
          if (parsed.success) {
            activityOptions = parsed.data;
          }
          activityCapabilityToken = this.extractCapabilityToken(activityParams[1]);
        } else {
          activityCapabilityToken = this.extractCapabilityToken(activityParams[0]);
        }

        await this.requireCapabilityToken(origin, 'read', typeof activityCapabilityToken === 'string' ? activityCapabilityToken : null);
        await this.touchOrigin(origin);

        try {
          const { client } = await this.getUserClient();
          const depth = Math.max(1, Math.min(activityOptions.depth ?? 20, 100));
          const query: { depth: number; startBlocksHash?: string } = { depth };
          if (typeof activityOptions.cursor === 'string' && activityOptions.cursor) {
            query.startBlocksHash = activityOptions.cursor;
          }

          const response = await client.history(query);
          const items: unknown[] = Array.isArray(response) ? response : [];
          return { id: message.id, result: { records: items, cursor: null, hasMore: false, total: items.length } };
        } catch (error) {
          secureLogger.error('Failed to fetch activity:', error);
          throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to fetch activity');
        }
      }

      case 'keeta_getActivity': {
        await this.assertOriginApproved(origin);
        await this.ensureCapabilities(origin, pageUrl, ['read']);

        // Zod schema for history options
        const HistoryOptionsSchema = z.object({
          depth: z.number().int().min(1).max(100).optional(),
          cursor: z.string().min(1).optional(),
        });

        const optsCandidate = params[0];
        let options: { depth?: number; cursor?: string } = {};
        let capabilityToken: unknown = undefined;

        if (optsCandidate && typeof optsCandidate === 'object' && !Array.isArray(optsCandidate)) {
          const parsed = HistoryOptionsSchema.safeParse(optsCandidate);
          if (parsed.success) {
            options = parsed.data;
          }
          capabilityToken = this.extractCapabilityToken(params[1]);
        } else {
          capabilityToken = this.extractCapabilityToken(params[0]);
        }

        await this.requireCapabilityToken(origin, 'read', typeof capabilityToken === 'string' ? capabilityToken : null);
        await this.touchOrigin(origin);

        try {
          const { client } = await this.getUserClient();
          // Enforce default depth=20, max depth=100
          const depth = Math.max(1, Math.min(options.depth ?? 20, 100));
          const query: { depth: number; startBlocksHash?: string } = { depth };
          if (typeof options.cursor === 'string' && options.cursor) {
            query.startBlocksHash = options.cursor;
          }

          const response = await client.history(query);
          const items: unknown[] = Array.isArray(response) ? response : [];

          const toStringSafe = (val: unknown): string | null => {
            if (typeof val === 'string') return val;
            if (val && typeof (val as { toString?: () => string }).toString === 'function') {
              try {
                const result = (val as { toString: () => string }).toString();
                if (typeof result === 'string' && result !== '[object Object]') {
                  return result;
                }
              } catch {
                /* ignore string conversion errors */
              }
            }
            return null;
          };
          const looksLikeAddress = (s: unknown): string | null => {
            if (typeof s !== 'string') return null;
            const str = s.trim();
            if (str.length === 0) return null;
            if (str.startsWith('keeta_')) return str;
            if (/^[A-Fa-f0-9]{64}$/.test(str)) return str;
            return null;
          };

          const accountToString = (candidate: unknown): string | null => {
            const extractFromGet = (value: unknown): unknown => {
              if (!value || typeof value !== 'object') {
                return null;
              }
              const getter = (value as { get?: () => unknown }).get;
              if (typeof getter !== 'function') {
                return null;
              }
              try {
                return getter.call(value);
              } catch {
                /* ignore getter errors */
                return null;
              }
            };

            if (typeof candidate === 'string') return candidate;
            if (candidate && typeof candidate === 'object') {
              const obj = candidate as Record<string, unknown>;
              // Direct known fields
              const directKeys = ['publicKeyString', 'publicKey', 'address', 'account', 'to', 'from', 'target'];
              for (const key of directKeys) {
                if (key in obj) {
                  const v = (obj as Record<string, unknown>)[key];
                  const match = looksLikeAddress(v);
                  if (match) return match;
                  if (v && typeof v === 'object') {
                    const innerValue = extractFromGet(v);
                    const innerAddress = looksLikeAddress(innerValue);
                    if (innerAddress) return innerAddress;
                    const innerString = innerValue ? toStringSafe(innerValue) : null;
                    const innerStringAddress = looksLikeAddress(innerString);
                    if (innerStringAddress) return innerStringAddress;
                  }
                }
              }

              const pk = obj.publicKeyString;
              if (typeof pk === 'string' && pk.trim().length > 0) return pk;
              // Handle publicKeyString.get()
              if (pk && typeof (pk as { get?: () => unknown }).get === 'function') {
                try {
                  const got = (pk as { get: () => unknown }).get();
                  const addr = looksLikeAddress(got) ?? (typeof got === 'string' ? got : null);
                  if (addr) return addr;
                  if (got && typeof (got as { toString?: () => string }).toString === 'function') {
                    const s = (got as { toString: () => string }).toString();
                    const addr2 = looksLikeAddress(s);
                    if (addr2) return addr2;
                    if (typeof s === 'string' && s !== '[object Object]') return s;
                  }
                } catch {
                  /* ignore getter errors */
                }
              }
              if (pk && typeof (pk as { toString?: () => string }).toString === 'function') {
                try {
                  const s = (pk as { toString: () => string }).toString();
                  const addr = looksLikeAddress(s);
                  if (addr) return addr;
                  if (typeof s === 'string' && s !== '[object Object]') return s;
                } catch {
                  /* ignore string conversion errors */
                }
              }

              // Fallback: shallow scan for any address-like string
              for (const v of Object.values(obj)) {
                const match = looksLikeAddress(v);
                if (match) return match;
                if (v && typeof v === 'object') {
                  const innerVals = Object.values(v as Record<string, unknown>);
                  for (const iv of innerVals) {
                    const m2 = looksLikeAddress(iv);
                    if (m2) return m2;
                  }
                }
              }
            }
            return toStringSafe(candidate);
          };

          const normalizeOpType = (value: unknown): string => {
            const map: Record<number, string> = {
              0: 'SEND',
              1: 'RECEIVE',
              2: 'SWAP',
              3: 'SWAP_FORWARD',
              4: 'TOKEN_ADMIN_SUPPLY',
              5: 'TOKEN_ADMIN_MODIFY_BALANCE',
            };
            if (typeof value === 'number' && value in map) return map[value];
            if (typeof value === 'string') {
              const n = Number(value);
              if (Number.isInteger(n) && n in map) return map[n];
              return value.toUpperCase();
            }
            return 'UNKNOWN';
          };

          const records = items.map((entry) => {
            const vs = (entry && typeof entry === 'object' && 'voteStaple' in (entry as Record<string, unknown>))
              ? (entry as Record<string, unknown>)['voteStaple']
              : entry;

            const dateVal = (vs && typeof vs === 'object' && 'date' in (vs as Record<string, unknown>))
              ? (vs as Record<string, unknown>)['date']
              : null;
            const timestamp = (dateVal instanceof Date) ? dateVal.getTime()
              : (typeof dateVal === 'string' ? (Number.isNaN(Date.parse(dateVal)) ? null : Date.parse(dateVal))
              : null);

            const blocks = (vs && typeof vs === 'object' && 'blocks' in (vs as Record<string, unknown>))
              ? (vs as Record<string, unknown>)['blocks']
              : [];

            const safeBlocks: Array<{ hash: string | null; operationCount: number; operations?: Array<{ type: string; from: string | null; to: string | null; token: string | null; amount: string | null }> }> = Array.isArray(blocks)
              ? blocks.map((b: unknown) => {
                  const hashVal = (b && typeof b === 'object' && 'hash' in (b as Record<string, unknown>))
                    ? (b as Record<string, unknown>)['hash']
                    : null;
                  const hash = toStringSafe(hashVal);
                  const opsRaw = (b && typeof b === 'object' && 'operations' in (b as Record<string, unknown>))
                    ? (b as Record<string, unknown>)['operations']
                    : (b && typeof b === 'object' && 'transactions' in (b as Record<string, unknown>))
                      ? (b as Record<string, unknown>)['transactions']
                      : [];
                  const operationCount = Array.isArray(opsRaw) ? opsRaw.length : 0;
                  const operations: Array<{ type: string; from: string | null; to: string | null; token: string | null; tokenAddress?: string | null; amount: string | null }> = Array.isArray(opsRaw)
                    ? opsRaw.map((op: unknown) => {
                        const rec = (op && typeof op === 'object') ? (op as Record<string, unknown>) : {};
                        const type = normalizeOpType(rec.type);
                        const from = accountToString(rec.from ?? rec.sender ?? null);
                        const to = accountToString(rec.to ?? rec.receiver ?? null);
                        const token = accountToString(rec.token ?? rec.tokenAddress ?? rec.account ?? rec.target ?? rec.asset ?? rec.currency ?? null);
                        const tokenAddress = token;
                        const amt = rec.amount as unknown;
                        let amount: string | null = null;
                        if (typeof amt === 'bigint') amount = amt.toString();
                        else if (typeof amt === 'number') amount = Math.trunc(amt).toString();
                        else if (typeof amt === 'string') amount = amt;
                        return { type, from, to, token, tokenAddress, amount };
                      })
                    : [];
                  return { hash, operationCount, operations };
                })
              : [];

            return {
              date: timestamp,
              blocks: safeBlocks,
            } as { date: number | null; blocks: Array<{ hash: string | null; operationCount: number }> };
          });

          return { id: message.id, result: { records, cursor: null, hasMore: false } };
        } catch (error) {
          secureLogger.error('keeta_getActivity failed:', error);
          throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to fetch activity');
        }
      }

      case 'keeta_getKtaPrice': {
        await this.assertOriginApproved(origin);
        return { id: message.id, result: await this.getKeetaKtaPrice() };
      }

      default:
        throw makeSerializedError(KETA_ERROR_CODES.UNSUPPORTED_METHOD, `Unsupported method: ${method}`);
      }
    } catch (error) {
      secureLogger.error('RPC request failed for method:', method, error);
      throw error;
    }
  }

  private normalizeError(error: unknown): SerializedKeetaError {
    if (isSerializedError(error)) {
      return error;
    }

    if (error instanceof Error) {
      return makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);
    }

    return makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unknown error');
  }

  private async ensureOriginApproval(
    origin: string,
    pageUrl: string | null,
    requestedCapabilities: KeetaCapability[] = ['read', 'transact'],
  ): Promise<void> {
    this.ensureOriginIsAllowlisted(origin);
    secureLogger.debug('[KeetaWallet] ensureOriginApproval called for origin:', origin, 'pageUrl:', pageUrl);
    const normalizedCapabilities = Array.from(new Set(['read', ...requestedCapabilities])) as KeetaCapability[];
    
    // Check if origin is already approved with a small retry mechanism to handle race conditions
    let isApproved = await this.isOriginApproved(origin);
    secureLogger.debug('[KeetaWallet] Initial approval check for origin:', origin, 'approved:', isApproved);
    
    if (!isApproved) {
      // Small delay to allow for any pending approval operations to complete
      await new Promise(resolve => setTimeout(resolve, 100));
      isApproved = await this.isOriginApproved(origin);
      secureLogger.debug('[KeetaWallet] Retry approval check for origin:', origin, 'approved:', isApproved);
    }
    
    if (isApproved) {
      secureLogger.debug('[KeetaWallet] Origin already approved, skipping approval flow:', origin);
      await this.touchOrigin(origin);
      await this.ensureCapabilities(origin, pageUrl, normalizedCapabilities);
      return;
    }

    secureLogger.debug('[KeetaWallet] Origin not approved, starting approval flow:', origin);
    // Wait for the approval flow to complete before proceeding
    await this.promptForApproval(origin, pageUrl, {
      requestedCapabilities: normalizedCapabilities,
      reason: 'connect',
    });

    // Only proceed if the origin is actually approved after the flow
    if (await this.isOriginApproved(origin)) {
      secureLogger.debug('[KeetaWallet] Origin approved after flow, touching origin:', origin);
      await this.touchOrigin(origin);
      await this.broadcastStateToOrigin(origin);
    } else {
      secureLogger.debug('[KeetaWallet] Origin not approved after flow, rejecting request');
      throw makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'User rejected the request');
    }
  }

  private async assertOriginApproved(origin: string): Promise<void> {
    this.ensureOriginIsAllowlisted(origin);
    if (!(await this.isOriginApproved(origin))) {
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Origin is not authorized');
    }
    await this.touchOrigin(origin);
  }

  private async promptForApproval(
    origin: string,
    pageUrl: string | null,
    options?: { requestedCapabilities?: KeetaCapability[]; reason?: PendingOriginApprovalReason },
  ): Promise<void> {
    secureLogger.debug('[KeetaWallet] promptForApproval invoked for origin:', origin, 'pageUrl:', pageUrl, 'options:', options);
    
    // Double-check if origin is already approved before starting approval flow
    // BUT only skip for connection approvals, not capability approvals
    const isAlreadyApproved = await this.isOriginApproved(origin);
    secureLogger.debug('[KeetaWallet] Origin already approved check in promptForApproval:', isAlreadyApproved);
    if (isAlreadyApproved && options?.reason !== 'capability') {
      secureLogger.debug('[KeetaWallet] Origin already approved during promptForApproval, skipping flow:', origin);
      return;
    }
    
    const existingFlow = this.approvalsInFlight.get(origin);
    if (existingFlow) {
      secureLogger.debug('[KeetaWallet] Existing approval flow in progress for origin:', origin, 'waiting for completion');
      await existingFlow;
      return;
    }

    secureLogger.debug('[KeetaWallet] Starting new approval flow for origin:', origin);
    const flow = this.runApprovalFlow(origin, pageUrl, options);
    this.approvalsInFlight.set(origin, flow);

    try {
      await flow;
      secureLogger.debug('[KeetaWallet] Approval flow completed for origin:', origin);
    } finally {
      this.approvalsInFlight.delete(origin);
    }
  }

  private async runApprovalFlow(
    origin: string,
    pageUrl: string | null,
    options?: { requestedCapabilities?: KeetaCapability[]; reason?: PendingOriginApprovalReason },
  ): Promise<void> {
    secureLogger.debug('[KeetaWallet] Starting approval flow', { origin, pageUrl });
    const lockedState = await this.getWalletLockedState();
    secureLogger.debug('[KeetaWallet] Current wallet lock state for origin', origin, ':', lockedState);

    const requestedCapabilities = Array.from(
      new Set(options?.requestedCapabilities ?? ['read', 'transact']),
    ) as KeetaCapability[];
    const reason: PendingOriginApprovalReason = options?.reason ?? 'connect';

    secureLogger.debug('[KeetaWallet] About to create approval with capabilities:', requestedCapabilities, 'reason:', reason);
    const approval = await this.addPendingOriginApproval(origin, pageUrl, requestedCapabilities, reason);
    secureLogger.debug('[KeetaWallet] Created approval with ID:', approval.id);
    secureLogger.debug('[KeetaWallet] Current pending decisions at start of flow:', Array.from(this.pendingApprovalDecisions.entries()));

    try {
      await this.openWalletWindow(lockedState === true);

      if (lockedState === true) {
        secureLogger.debug('[KeetaWallet] Wallet is locked; waiting for unlock before approving origin', origin);
      } else {
        secureLogger.debug('[KeetaWallet] Wallet is unlocked or lock state unknown; verifying state before approval for origin', origin);
      }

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
        return raw.isLocked;
      }
    } catch (error) {
      secureLogger.warn('[KeetaWallet] Failed to read wallet session state:', error);
    }
    return null;
  }

  private async waitForWalletUnlock(): Promise<void> {
    const deadline = Date.now() + APPROVAL_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const locked = await this.getWalletLockedState();
      if (locked === false || locked === null) {
        secureLogger.debug('[KeetaWallet] Detected unlocked wallet state; continuing approval flow.');
        return;
      }
      await this.delay(UNLOCK_CHECK_INTERVAL_MS);
    }

    secureLogger.warn('[KeetaWallet] Timed out waiting for wallet unlock.');
    throw makeSerializedError(KETA_ERROR_CODES.USER_REJECTED_REQUEST, 'Wallet unlock timed out');
  }

  private async openWalletWindow(forUnlock: boolean): Promise<void> {
    const reason = forUnlock ? 'unlock prompt' : 'connection approval';
    secureLogger.debug('[KeetaWallet] Opening wallet window for', reason);

    const popupUrl = chrome.runtime.getURL('src/popup/index.html');

    const popupAlreadyOpen = await this.hasActiveWalletPopup();
    if (popupAlreadyOpen) {
      secureLogger.debug('[KeetaWallet] Wallet popup already open; attempting to focus existing popup for', reason);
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
        secureLogger.debug('[WALLET_WINDOW] ✅ chrome.action.openPopup succeeded');
        secureLogger.debug('[KeetaWallet] chrome.action.openPopup succeeded.');
        return;
      } catch (error) {
        secureLogger.warn('[WALLET_WINDOW] ❌ chrome.action.openPopup failed:', error);
        secureLogger.warn('[KeetaWallet] chrome.action.openPopup failed; checking for existing popup:', error);
        
        const hasPopup = await this.hasActiveWalletPopup();
        secureLogger.debug('[WALLET_WINDOW] Has active popup check result:', hasPopup);
        
        if (hasPopup) {
          secureLogger.debug('[WALLET_WINDOW] Existing wallet popup detected; skipping fallback');
          secureLogger.debug('[KeetaWallet] Existing wallet popup detected; skipping fallback.');
          return;
        }
        
        secureLogger.debug('[WALLET_WINDOW] No existing popup, continuing to fallback...');
      }
    } else {
      secureLogger.warn('[WALLET_WINDOW] chrome.action.openPopup not available');
      secureLogger.warn('[KeetaWallet] chrome.action.openPopup not available; attempting fallback strategies.');
    }

    secureLogger.debug('[WALLET_WINDOW] Attempting to focus existing wallet tab...');
    if (await this.focusExistingWalletTab(popupUrl, reason)) {
      secureLogger.debug('[WALLET_WINDOW] ✅ Focused existing wallet tab');
      return;
    }

    // DISABLED: Prevent dual window creation by not creating desktop fallback
    // This ensures only one wallet window (popup) is created
    secureLogger.warn('[WALLET_WINDOW] ⚠️ No wallet popup available and desktop fallback disabled to prevent dual windows');
    secureLogger.warn('[KeetaWallet] No wallet popup available and desktop fallback disabled to prevent dual windows');
    throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to present wallet window - popup not available');
  }

  private async hasActiveWalletPopup(): Promise<boolean> {
    const popupUrl = chrome.runtime.getURL('src/popup/index.html');

    // Check stored window reference first
    if (this.walletPopupWindowId !== null) {
      try {
        const windowInfo = await chrome.windows.get(this.walletPopupWindowId);
        if (windowInfo) {
          secureLogger.debug('[KeetaWallet] Found active wallet popup via stored window ID');
          return true;
        }
      } catch (error) {
        secureLogger.debug('[KeetaWallet] Stored wallet popup window reference is stale:', error);
        this.walletPopupWindowId = null;
        this.walletPopupTabId = null;
      }
    }

    // Enhanced detection for in-browser popups
    const runtimeWithContexts = chrome.runtime as ChromeRuntimeWithContexts;
    if (typeof runtimeWithContexts.getContexts === 'function') {
      try {
        const contexts = await runtimeWithContexts.getContexts({ contextTypes: ['POPUP'] });
        if (contexts.some((context) => context.documentUrl?.startsWith(popupUrl))) {
          secureLogger.debug('[KeetaWallet] Found active wallet popup via runtime contexts');
          return true;
        }
      } catch (error) {
        secureLogger.debug('[KeetaWallet] chrome.runtime.getContexts check failed:', error);
      }
    }

    // Check extension views (legacy method)
    if (typeof chrome.extension?.getViews === 'function') {
      try {
        const views = chrome.extension.getViews({ type: 'popup' });
        if (views.some((view) => view?.location?.href?.startsWith(popupUrl))) {
          secureLogger.debug('[KeetaWallet] Found active wallet popup via extension views');
          return true;
        }
      } catch (error) {
        secureLogger.debug('[KeetaWallet] chrome.extension.getViews check failed:', error);
      }
    }

    // Additional check: Look for any open windows with the popup URL
    try {
      const windows = await chrome.windows.getAll({ populate: true });
      const popupWindows = windows.filter(window => 
        window.tabs?.some(tab => tab.url?.startsWith(popupUrl))
      );
      if (popupWindows.length > 0) {
        secureLogger.debug('[KeetaWallet] Found active wallet popup via window search');
        return true;
      }
    } catch (error) {
      secureLogger.debug('[KeetaWallet] Window search check failed:', error);
    }

    secureLogger.debug('[KeetaWallet] No active wallet popup found');
    return false;
  }

  private async focusExistingWalletTab(popupUrl: string, reason: string): Promise<boolean> {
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
        secureLogger.debug('[KeetaWallet] Focused existing wallet tab for', reason);
        return true;
      }
    } catch (error) {
      secureLogger.warn('[KeetaWallet] Unable to query existing wallet tabs:', error);
    }

    return false;
  }

  private async openStandalonePopupWindow(popupUrl: string, reason: string): Promise<void> {
    try {
      const createdWindow = await chrome.windows.create({
        url: popupUrl,
        focused: true,
        type: 'popup',
        width: 360,
        height: 600,
      });
      this.walletPopupWindowId = typeof createdWindow?.id === 'number' ? createdWindow.id : null;
      const createdTab = createdWindow?.tabs?.[0];
      this.walletPopupTabId = typeof createdTab?.id === 'number' ? createdTab.id : null;
      secureLogger.debug('[KeetaWallet] Created standalone wallet popup window for', reason);
    } catch (error) {
      secureLogger.error('[KeetaWallet] Failed to create wallet popup window:', error);
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to present wallet window');
    }
  }

  private async focusStandaloneWalletPopup(reason: string): Promise<boolean> {
    if (this.walletPopupWindowId === null) {
      return false;
    }

    try {
      await chrome.windows.update(this.walletPopupWindowId, { focused: true });
      if (this.walletPopupTabId !== null) {
        try {
          await chrome.tabs.update(this.walletPopupTabId, { active: true });
        } catch (tabError) {
          secureLogger.debug('[KeetaWallet] Unable to focus stored popup tab:', tabError);
          this.walletPopupTabId = null;
        }
      }
      secureLogger.debug('[KeetaWallet] Focused stored wallet popup window for', reason);
      return true;
    } catch (error) {
      secureLogger.debug('[KeetaWallet] Stored wallet popup window could not be focused:', error);
      this.walletPopupWindowId = null;
      this.walletPopupTabId = null;
      return false;
    }
  }

  private async delay(ms: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async requireTrustedContentSender(
    sender: chrome.runtime.MessageSender,
    message: { origin?: string },
  ): Promise<void> {
    if (sender.id !== chrome.runtime.id) {
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Untrusted sender');
    }

    if (typeof sender.origin !== 'string') {
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Missing sender origin');
    }

    // Stricter origin validation with dev whitelist enforcement
    if (sender.origin.startsWith('https://')) {
      // Production origin - allowed
    } else if (sender.origin.startsWith('http://')) {
      // Development origin - check whitelist
      if (!DEV_ORIGINS.has(sender.origin)) {
        throw makeSerializedError(
          KETA_ERROR_CODES.UNAUTHORIZED,
          `HTTP origin not in development whitelist: ${sender.origin}`
        );
      }
    } else {
      throw makeSerializedError(
        KETA_ERROR_CODES.UNAUTHORIZED,
        'Origin protocol not allowed'
      );
    }

    if (sender.frameId !== undefined && sender.frameId !== 0) {
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Only top-level frames may access Keeta provider');
    }

    if (message.origin && message.origin !== sender.origin) {
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Origin mismatch');
    }
  }

  private async requireTrustedExtensionSender(sender: chrome.runtime.MessageSender): Promise<void> {
    if (sender.id !== chrome.runtime.id) {
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Untrusted sender');
    }
  }

  private isOriginAllowlisted(origin: string): boolean {
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      return false;
    }

    const protocol = parsed.protocol.toLowerCase();

    // Allow all HTTPS origins (secure by default)
    if (protocol === 'https:') {
      return true;
    }

    // For HTTP origins (development), check against DEV_ORIGINS and allowlist
    if (protocol === 'http:') {
      // Check DEV_ORIGINS first (localhost, 127.0.0.1)
      if (DEV_ORIGINS.has(origin)) {
        return true;
      }

      // Check environment-configured allowlist
      if (ORIGIN_ALLOWLIST_RULES.length > 0) {
        const hostname = parsed.hostname.toLowerCase();
        return ORIGIN_ALLOWLIST_RULES.some((rule) => {
          if (rule.type === 'exact') {
            return parsed.origin === rule.origin;
          }

          if (rule.protocol !== protocol) {
            return false;
          }

          return hostname === rule.hostnameSuffix || hostname.endsWith(`.${rule.hostnameSuffix}`);
        });
      }

      // Reject HTTP origins not in DEV_ORIGINS or allowlist
      return false;
    }

    // Reject other protocols (file://, chrome-extension://, etc.)
    return false;
  }

  private ensureOriginIsAllowlisted(origin: string): void {
    if (!this.isOriginAllowlisted(origin)) {
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Origin is not allowlisted');
    }
  }

  private extractSenderOrigin(sender: chrome.runtime.MessageSender, fallback?: string): string {
    if (typeof sender.origin === 'string') {
      return sender.origin;
    }
    if (typeof fallback === 'string') {
      return fallback;
    }
    if (typeof sender.url === 'string') {
      try {
        return new URL(sender.url).origin;
      } catch {
        // ignore
      }
    }
    throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Unable to determine sender origin');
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
        return normalized;
      }
    }

    if (typeof fallback === 'string' && fallback.trim().length > 0) {
      secureLogger.warn('[KeetaWallet] Ignoring untrusted pageUrl provided by dapp message:', {
        claimedPageUrl: fallback,
        origin: sender.origin,
      });
    }

    return null;
  }

  private normalizeTrustedPageUrl(candidate: string, expectedOrigin?: string): string | null {
    try {
      const parsed = new URL(candidate);
      if (expectedOrigin && parsed.origin !== expectedOrigin) {
        return null;
      }

      return `${parsed.origin}${parsed.pathname}${parsed.search}`;
    } catch {
      return null;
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
      
      return { id: 0, result: state };
    } catch (error) {
      secureLogger.error('Error getting site status:', error);
      return { 
        id: 0, 
        error: makeSerializedError(
          KETA_ERROR_CODES.UNKNOWN_ERROR, 
          error instanceof Error ? error.message : 'Failed to get site status'
        ) 
      };
    }
  }

  private async getSiteStatus(origin: string): Promise<KeetaProviderState> {
    const [network, accounts, approved, isLocked] = await Promise.all([
      this.getNetwork(),
      this.getAccounts(),
      this.isOriginApproved(origin),
      this.getWalletLockedState(),
    ]);

    const locked = isLocked !== null ? isLocked : true;
    return {
      isConnected: approved && accounts.length > 0,
      selectedAddress: approved && accounts.length > 0 ? accounts[0] : null,
      network: this.getNetworkNameFromChainId(network.chainId),
      chainId: network.chainId,
      isLocked: locked, // Default to locked for security
      isUnlocked: !locked,
    };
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
    
    const network = this.buildNetworkInfo(networkName);
    
    // Log network detection for debugging
    secureLogger.debug('[KeetaWallet] Current network:', networkName, 'ChainId:', network.chainId);
    
    return network;
  }

  private buildNetworkInfo(network: KeetaNetworkName): KeetaNetwork {
    const map: Record<KeetaNetworkName, KeetaNetwork> = {
      test: {
        chainId: NETWORK_CHAIN_IDS.test,
        name: 'Keeta Test Network',
        rpcUrl: '', // Keeta uses SDK-based connections, not RPC endpoints
        blockExplorerUrl: 'https://explorer.test.keeta.com',
      },
      main: {
        chainId: NETWORK_CHAIN_IDS.main,
        name: 'Keeta Main Network',
        rpcUrl: '', // Keeta uses SDK-based connections, not RPC endpoints
        blockExplorerUrl: 'https://explorer.keeta.com',
      },
    };
    return map[network];
  }

  private getNetworkNameFromChainId(chainId: string): KeetaNetworkName {
    for (const [name, id] of Object.entries(NETWORK_CHAIN_IDS)) {
      if (id === chainId) {
        return name as KeetaNetworkName;
      }
    }
    return 'test';
  }

  private getNetworkNameFromChainParams(params: unknown): KeetaNetworkName {
    if (!isObject(params) || typeof params.chainId !== 'string') {
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Invalid chain switch parameters');
    }
    return this.getNetworkNameFromChainId(params.chainId);
  }

  private async switchNetwork(network: KeetaNetworkName): Promise<void> {
    secureLogger.debug('[KeetaWallet] Switching network to:', network);
    
    // Validate network before switching
    if (network !== 'test' && network !== 'main') {
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unsupported network');
    }
    
    await chrome.storage.local.set({ network });
    
    // Log network switch for debugging
    secureLogger.debug('[KeetaWallet] Network switched to:', network);
  }

  private async getAccounts(): Promise<string[]> {
    const result = await chrome.storage.local.get([SESSION_STORAGE_KEY]);
    const session = result[SESSION_STORAGE_KEY];
    if (session && isObject(session)) {
      const sessionRecord = session as Record<string, unknown>;
      const isLocked =
        typeof sessionRecord.isLocked === 'boolean' ? (sessionRecord.isLocked as boolean) : false;

      if (!isLocked && isObject(sessionRecord.account)) {
        const accountRecord = sessionRecord.account as Record<string, unknown>;
        if (typeof accountRecord.publicKeyString === 'string') {
          return [accountRecord.publicKeyString];
        }
      }
    }
    return [];
  }

  private async getBalance(address: string): Promise<string> {
    try {
      const { client } = await this.getUserClient();
      const _baseTokenAddress = toTokenAddressString(client.baseToken) || '';
      const token = toTokenAddressString(address) ?? toTokenAddressString(client.baseToken);
      if (!token) {
        return '0x0';
      }
      const balance = await client.balance(token);
      return toHexString(balance);
    } catch (error) {
      if (isSerializedError(error)) {
        throw error;
      }
      secureLogger.error('Failed to get balance:', error);
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Failed to get balance');
    }
  }

  private async sendTransaction(
    transaction: KeetaTransaction,
    origin: string,
    pageUrl: string | null,
  ): Promise<string> {
    const risk = this.evaluateTransactionRisk(transaction, origin);
    const request = await this.addPendingDappRequest(origin, pageUrl, {
      requestType: 'transaction',
      transaction,
      ...(risk ? { risk } : {}),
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
          lastActivityEvent: { kind: 'transaction-submitted', transactionHash: txHash, timestamp },
        });

        try {
          const tabs = await chrome.tabs.query({});
          for (const tab of tabs) {
            if (typeof tab.id === 'number') {
              try {
                await chrome.tabs.sendMessage(tab.id, {
                  type: 'DEBUG_LOG',
                  data: {
                    source: 'WALLET_PROVIDER',
                    message: 'Transaction submitted; activity event stored',
                    debugData: { txHash, timestamp },
                  },
                });
              } catch (error) {
                secureLogger.debug('wallet-provider debug broadcast failed', error);
              }
            }
          }
        } catch (error) {
          secureLogger.debug('wallet-provider tabs query failed', error);
        }
      } catch (error) {
        secureLogger.debug('wallet-provider store activity event failed', error);
      }
      return result;
    } catch (error) {
      await this.removePendingDappRequest(request.id);
      if (isSerializedError(error)) {
        throw error;
      }
      if (error instanceof Error) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);
      }
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process transaction');
    }
  }

  private async signMessage(message: string, origin: string, pageUrl: string | null): Promise<string> {
    const request = await this.addPendingDappRequest(origin, pageUrl, {
      requestType: 'signMessage',
      message,
    });

    try {
      const lockedState = await this.getWalletLockedState();
      await this.openWalletWindow(lockedState === true);
      await this.waitForWalletUnlock();
      return await this.waitForRequestCompletion(request.id);
    } catch (error) {
      await this.removePendingDappRequest(request.id);
      if (isSerializedError(error)) {
        throw error;
      }
      if (error instanceof Error) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);
      }
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process signature request');
    }
  }

  private parseAmountToBigInt(amount: string): bigint | null {
    try {
      return parseAndValidateAmount(amount, 9); // 9 decimals for KTA
    } catch (error) {
      secureLogger.error('Amount parsing failed:', error);
      return null;
    }
  }

  private formatRawAmount(amount: bigint): string {
    const scale = 9n;
    const divisor = 10n ** scale;
    const whole = amount / divisor;
    const fraction = amount % divisor;
    if (fraction === 0n) {
      return whole.toString();
    }
    const fractionStr = fraction.toString().padStart(Number(scale), '0').replace(/0+$/, '');
    return `${whole.toString()}.${fractionStr}`;
  }

  private evaluateTransactionRisk(
    transaction: KeetaTransaction,
    origin: string,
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

    if (origin && origin.startsWith('http://')) {
      if (level === 'low') {
        level = 'medium';
      }
      factors.push('Insecure origin (http)');
    }

    if (factors.length === 0) {
      return null;
    }

    return {
      level,
      message: factors.join(' • '),
    } satisfies TransactionRiskAssessment;
  }


  private extractFeeFromBlocks(blocks: readonly BlockInstance[]): bigint | null {
    for (const block of blocks) {
      if (!block) {
        continue;
      }

      const maybeFee = (block as { fee?: unknown }).fee;
      if (typeof maybeFee === 'bigint') {
        return maybeFee;
      }
      if (typeof maybeFee === 'number') {
        return BigInt(maybeFee);
      }
      if (typeof maybeFee === 'string') {
        try {
          return BigInt(maybeFee);
        } catch {
          // Ignore parsing errors and continue searching
        }
      }
    }

    return null;
  }

  // Native Keeta SDK Methods
  private async getKeetaAccount(): Promise<unknown> {
    try {
      const result = await chrome.storage.local.get([SESSION_STORAGE_KEY]);
      const session = result[SESSION_STORAGE_KEY];

      if (!session || !isObject(session) || !session.account) {
        throw new Error('No active session or account available');
      }

      const accountValue = (session as { account?: unknown }).account;
      let publicKeyString: string | null = null;

      if (typeof accountValue === 'string') {
        publicKeyString = accountValue;
      } else if (isObject(accountValue) && typeof accountValue.publicKeyString === 'string') {
        publicKeyString = accountValue.publicKeyString;
      } else if (
        isObject(accountValue) &&
        accountValue.publicKeyString &&
        typeof (accountValue.publicKeyString as { toString?: () => string }).toString === 'function'
      ) {
        publicKeyString = (accountValue.publicKeyString as { toString: () => string }).toString();
      }

      if (!publicKeyString) {
        throw new Error('No account address available in session');
      }

      const network = typeof session.network === 'string' ? session.network : 'test';

      return {
        publicKeyString,
        network,
      };
    } catch (error) {
      secureLogger.error('Failed to get Keeta account:', error);
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Failed to get account');
    }
  }

  private getCachedBalance(origin: string, address: string): string | undefined {
    const originCache = this.balanceCache.get(origin);
    return originCache?.get(address);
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
    return this.allBalancesCache.get(origin);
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
      return error.message;
    }
    if (typeof error === 'string') {
      return error;
    }
    if (error && typeof error === 'object' && 'message' in error && typeof (error as { message: unknown }).message === 'string') {
      return (error as { message: string }).message;
    }
    return null;
  }

  private isDynamicImportError(error: unknown): boolean {
    const message = this.extractErrorMessage(error);
    if (!message) {
      return false;
    }
    return message.includes('import() is disallowed') || message.includes('ServiceWorkerGlobalScope');
  }

  private async getFallbackBaseTokenBalance(): Promise<{ token: string; raw: string } | null> {
    try {
      const { client } = await this.getUserClient();
      const baseTokenAddress = toTokenAddressString(client.baseToken);
      if (!baseTokenAddress) {
        return null;
      }
      const balance = await client.balance(baseTokenAddress);
      return { token: baseTokenAddress, raw: balance.toString() };
    } catch (error) {
      secureLogger.error('Fallback balance retrieval failed:', error);
      return null;
    }
  }

  private async withDynamicImportFallback<T>(
    context: string,
    primary: () => Promise<T>,
    fallback: () => Promise<T | null>,
  ): Promise<T> {
    try {
      return await primary();
    } catch (error) {
      if (!this.isDynamicImportError(error)) {
        throw error;
      }

      secureLogger.warn(`${context}: Dynamic import unavailable in Service Worker, attempting fallback path`);
      try {
        const fallbackResult = await fallback();
        if (fallbackResult !== null) {
          return fallbackResult;
        }
      } catch (fallbackError) {
        secureLogger.error(`${context}: Fallback balance retrieval failed`, fallbackError);
      }

      throw error;
    }
  }

  private async getKeetaBalance(address: string): Promise<string> {
    try {
      return await this.withDynamicImportFallback(
        'getKeetaBalance',
        async () => {
          const { client } = await this.getUserClient();
          const token = toTokenAddressString(address) ?? toTokenAddressString(client.baseToken);
          if (!token) {
            return '0';
          }
          const balance = await client.balance(token);
          return balance.toString();
        },
        async () => {
          const fallback = await this.getFallbackBaseTokenBalance();
          return fallback?.raw ?? null;
        },
      );
    } catch (error) {
      if (isSerializedError(error)) {
        throw error;
      }
      secureLogger.error('Failed to get Keeta balance:', error);
      throw makeSerializedError(KETA_ERROR_CODES.BALANCE_UNAVAILABLE, 'Unable to determine balance');
    }
  }

  private async getAllKeetaBalances(): Promise<unknown[]> {
    try {
      return await this.withDynamicImportFallback(
        'getAllKeetaBalances',
        async () => {
          const { client } = await this.getUserClient();
          const balances = await client.allBalances();

          return Promise.all(
            balances.map(async (entry) => {
              const tokenAddress = toTokenAddressString(entry.token);
              let metadata: string | undefined;

              try {
                const tokenState = await client.state({ account: entry.token });
                metadata = tokenState.info?.metadata;
              } catch (metadataError) {
                secureLogger.warn(`Failed to fetch metadata for token ${tokenAddress}:`, metadataError);
              }

              return {
                token: tokenAddress,
                balance: normaliseBigIntString(entry.balance),
                metadata,
              };
            }),
          );
        },
        async () => {
          const fallback = await this.getFallbackBaseTokenBalance();
          if (!fallback) {
            return null;
          }
          return [
            {
              token: fallback.token,
              balance: normaliseBigIntString(fallback.raw),
              metadata: undefined,
            },
          ];
        },
      );
    } catch (error) {
      if (isSerializedError(error)) {
        throw error;
      }
      secureLogger.error('Failed to get all Keeta balances:', error);
      throw makeSerializedError(KETA_ERROR_CODES.BALANCE_UNAVAILABLE, 'Unable to enumerate balances');
    }
  }

  private async getNormalizedTokenBalances(): Promise<unknown[]> {
    try {
      const { client } = await this.getUserClient();
      const raw = await client.allBalances();

      const baseToken = client.baseToken;
      const baseTokenAddress = toTokenAddressString(baseToken);

      const entries = await Promise.all(
        raw.map(async (entry) => {
          const tokenAddress = toTokenAddressString(entry.token) || '';
          const balanceStr = normaliseBigIntString(entry.balance);
          let metadata: string | undefined;

          try {
            const tokenState = await client.state({ account: entry.token });
            metadata = tokenState?.info?.metadata;
          } catch (e) {
            secureLogger.debug('getNormalizedTokenBalances: metadata fetch failed', e);
            metadata = undefined;
          }

          const { decimals, fieldType } = extractDecimalsAndFieldTypeFromMetadata(metadata);
          let infoName: string | undefined;
          let infoTicker: string | undefined;
          try {
            // Reuse tokenState if available in closure, otherwise query again for safety
            const state = await client.state({ account: entry.token });
        const infoUnknown = (state as { info?: unknown } | null | undefined)?.info;
            const info = (infoUnknown && typeof infoUnknown === 'object') ? (infoUnknown as Record<string, unknown>) : undefined;
            const maybeName = typeof info?.name === 'string' ? info.name : (typeof info?.displayName === 'string' ? info.displayName : undefined);
            const maybeTicker = typeof info?.symbol === 'string'
              ? info.symbol
              : (typeof info?.ticker === 'string'
                ? info.ticker
                : (typeof info?.name === 'string' ? info.name : undefined));
            if (typeof maybeName === 'string') infoName = maybeName;
            if (typeof maybeTicker === 'string') infoTicker = maybeTicker;
          } catch {
            // ignore info fallback failures
          }
          let name = getTokenDisplayName(metadata) || infoName || '';
          let ticker = getTokenTicker(metadata) || infoTicker || '';

          const isBase = baseTokenAddress && tokenAddress === baseTokenAddress;
          let finalDecimals = decimals;
          let finalField: 'decimalPlaces' | 'decimals' = fieldType;
          if (isBase) {
            finalDecimals = 9;
            finalField = 'decimalPlaces';
            if (!ticker) ticker = 'KTA';
            if (!name) name = 'Keeta Token';
          }

          if (!name) name = `Token ${tokenAddress.slice(-8)}`;
          if (!ticker) ticker = tokenAddress.slice(-4).toUpperCase();

          let formattedAmount = balanceStr;
          try {
            const amountBig = BigInt(balanceStr);
            formattedAmount = formatTokenAmountWithCommas(amountBig, finalDecimals, finalField);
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

          return {
            token: tokenAddress,
            name,
            ticker,
            decimals: finalDecimals,
            fieldType: finalField,
            balance: balanceStr,
            formattedAmount,
            metadata,
            icon,
            isBaseToken: Boolean(isBase),
          };
        })
      );

      return entries;
    } catch (error) {
      secureLogger.error('Failed to compute normalized token balances:', error);
      if (isSerializedError(error)) throw error;
      throw makeSerializedError(KETA_ERROR_CODES.BALANCE_UNAVAILABLE, 'Unable to normalize balances');
    }
  }

  

  private async getKeetaHistory(_account: string): Promise<{ records: Array<Record<string, unknown>> }> {
    try {
      const { client } = await this.getUserClient();
      const history = await client.history();
      const records = history.map((entry) => ({
        voteStaple: entry.voteStaple,
        effects: entry.effects,
      })) as Array<Record<string, unknown>>;
      return { records };
    } catch (error) {
      secureLogger.error('Failed to get Keeta history:', error);
      return { records: [] };
    }
  }

  private async getKeetaChain(): Promise<unknown[]> {
    try {
      const { client } = await this.getUserClient();
      const chain = await client.chain();
      return chain;
    } catch (error) {
      secureLogger.error('Failed to get Keeta chain:', error);
      return [];
    }
  }

  private async getKeetaTokenMetadata(tokenAddress: string): Promise<BuilderTokenMetadata | null> {
    try {
      const { client } = await this.getUserClient();

      const baseTokenAddress =
        (client.baseToken?.publicKeyString?.toString?.() as string | undefined) ??
        (client.baseToken?.publicKeyString?.get?.() as string | undefined);

      secureLogger.debug('🔐 [TOKEN_METADATA] Fetching token state for address:', tokenAddress);
      const tokenAccount = KeetaNet.lib.Account.fromPublicKeyString(tokenAddress);
      const tokenState = await client.state({ account: tokenAccount });

      const rawMetadata = typeof tokenState.info?.metadata === 'string' ? tokenState.info.metadata : undefined;
      const infoName = typeof tokenState.info?.name === 'string' ? tokenState.info.name : '';
      const infoDescription = typeof tokenState.info?.description === 'string' ? tokenState.info.description : '';

      const fetchedMetadata: TokenMetadata | null = rawMetadata
        ? null
        : infoName || infoDescription
          ? {
              decimals: 0,
              fieldType: 'decimals',
              name: infoDescription || infoName || '',
              ticker: infoName || infoDescription || '',
              fullMetadata: undefined,
            }
          : null;

      const processed = await processTokenMetadata(
        tokenAddress,
        rawMetadata,
        fetchedMetadata,
        baseTokenAddress,
      );

      return {
        decimals: processed.decimals,
        fieldType: processed.fieldType,
        name: processed.name,
        ticker: processed.ticker,
        fullMetadata: processed.metadata ?? undefined,
        metadata: processed.metadata ?? undefined,
      } satisfies BuilderTokenMetadata;
    } catch (error) {
      secureLogger.error('Failed to get token metadata:', error);
      return null;
    }
  }

  private async getKeetaKtaPrice(): Promise<unknown> {
    try {
      return await this.getKtaPriceFromCoinGecko();
    } catch (error) {
      secureLogger.error('Failed to get Keeta KTA price:', error);
      return null;
    }
  }

  private async getKtaPriceFromCoinGecko(): Promise<unknown> {
    try {
      // Fetch KTA price from CoinGecko API
      // Using the public API endpoint - replace 'keeta' with actual CoinGecko ID when available
      const coinGeckoId = 'keeta'; // TODO: Update with actual CoinGecko listing ID
      const response = await fetch(
        `https://api.coingecko.com/api/v3/simple/price?ids=${coinGeckoId}&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_market_cap=true`
      );

      if (!response.ok) {
        secureLogger.warn('Failed to fetch KTA price from CoinGecko:', response.status);
        return null;
      }

      const data = await response.json();
      const parsed = CoinGeckoSimplePriceResponseSchema.safeParse(data);
      if (!parsed.success) {
        secureLogger.warn('Invalid CoinGecko price response', parsed.error.flatten());
        return null;
      }

      const priceData = parsed.data.keeta;

      return {
        usd: priceData.usd,
        usd_24h_change: priceData.usd_24h_change ?? 0,
        usd_24h_vol: priceData.usd_24h_vol ?? 0,
        usd_market_cap: priceData.usd_market_cap ?? 0,
        lastUpdated: Date.now(),
      };
    } catch (error) {
      secureLogger.error('Failed to get KTA price from CoinGecko:', error);
      return null;
    }
  }

  private async getKeetaNetwork(): Promise<unknown> {
    try {
      const network = await this.getNetwork();
      return network;
    } catch (error) {
      secureLogger.error('Failed to get Keeta network:', error);
      return this.buildNetworkInfo('test');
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
          lastActivityEvent: { kind: 'transaction-submitted', transactionHash: txHash, timestamp },
        });

        try {
          const tabs = await chrome.tabs.query({});
          for (const tab of tabs) {
            if (typeof tab.id === 'number') {
              try {
                await chrome.tabs.sendMessage(tab.id, {
                  type: 'DEBUG_LOG',
                  data: {
                    source: 'WALLET_PROVIDER',
                    message: 'Send operation completed; activity event stored',
                    debugData: { txHash, timestamp },
                  },
                });
              } catch (error) {
                secureLogger.debug('wallet-provider debug broadcast failed', error);
              }
            }
          }
        } catch (error) {
          secureLogger.debug('wallet-provider tabs query failed', error);
        }
      } catch (error) {
        secureLogger.debug('wallet-provider store activity event failed', error);
      }
      return result;
    } catch (error) {
      await this.removePendingDappRequest(request.id);
      if (isSerializedError(error)) {
        throw error;
      }
      if (error instanceof Error) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);
      }
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process send tokens request');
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
          lastActivityEvent: { kind: 'transaction-submitted', transactionHash: txHash, timestamp },
        });

        try {
          const tabs = await chrome.tabs.query({});
          for (const tab of tabs) {
            if (typeof tab.id === 'number') {
              try {
                await chrome.tabs.sendMessage(tab.id, {
                  type: 'DEBUG_LOG',
                  data: {
                    source: 'WALLET_PROVIDER',
                    message: 'Receive operation completed; activity event stored',
                    debugData: { txHash, timestamp },
                  },
                });
              } catch (error) {
                secureLogger.debug('wallet-provider debug broadcast failed', error);
              }
            }
          }
        } catch (error) {
          secureLogger.debug('wallet-provider tabs query failed', error);
        }
      } catch (error) {
        secureLogger.debug('wallet-provider store activity event failed', error);
      }
      return result;
    } catch (error) {
      await this.removePendingDappRequest(request.id);
      if (isSerializedError(error)) {
        throw error;
      }
      if (error instanceof Error) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);
      }
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process receive tokens request');
    }
  }

  private async createKeetaToken(
    name: string,
    symbol: string,
    decimals: number,
    initialSupply: string,
    accessMode: string,
    origin: string,
    pageUrl: string | null,
  ): Promise<string> {
    const request = await this.addPendingDappRequest(origin, pageUrl, {
      requestType: 'createToken',
      name,
      symbol,
      decimals,
      initialSupply,
      accessMode,
    });

    try {
      const lockedState = await this.getWalletLockedState();
      await this.openWalletWindow(lockedState === true);
      await this.waitForWalletUnlock();
      return await this.waitForRequestCompletion(request.id);
    } catch (error) {
      await this.removePendingDappRequest(request.id);
      if (isSerializedError(error)) {
        throw error;
      }
      if (error instanceof Error) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);
      }
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process create token request');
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
      return await this.waitForRequestCompletion(request.id);
    } catch (error) {
      await this.removePendingDappRequest(request.id);
      if (isSerializedError(error)) {
        throw error;
      }
      if (error instanceof Error) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);
      }
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process modify token supply request');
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
      return await this.waitForRequestCompletion(request.id);
    } catch (error) {
      await this.removePendingDappRequest(request.id);
      if (isSerializedError(error)) {
        throw error;
      }
      if (error instanceof Error) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);
      }
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process modify token balance request');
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
      return await this.waitForRequestCompletion(request.id);
    } catch (error) {
      await this.removePendingDappRequest(request.id);
      if (isSerializedError(error)) {
        throw error;
      }
      if (error instanceof Error) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);
      }
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process update permissions request');
    }
  }

  private async setKeetaInfo(
    info: Record<string, unknown>,
    account: string,
    origin: string,
    pageUrl: string | null,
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
      return await this.waitForRequestCompletion(request.id);
    } catch (error) {
      await this.removePendingDappRequest(request.id);
      if (isSerializedError(error)) {
        throw error;
      }
      if (error instanceof Error) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);
      }
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process set info request');
    }
  }

  private async getKeetaAccountInfo(accountAddress: string): Promise<unknown> {
    try {
      const { client } = await this.getUserClient();
      const accountInfo = await client.client.getAccountInfo(accountAddress);
      
      // Serialize account info to remove SDK objects
      let type: string = 'ACCOUNT';
      let owner: string | null = null;
      let signers: string[] = [];

      try {
        const account = KeetaNet.lib.Account.fromPublicKeyString(accountAddress);
        // Token detection via supply in accountInfo
        if (accountInfo?.info?.supply) {
          type = 'TOKEN';
        }

        // Use ACLs-by-entity to detect storage and multisig roles
        try {
          const acls = await client.listACLsByEntity({ account });
          const aclEntries = Array.isArray(acls) ? acls : [];
          const isStorage = aclEntries.some((acl) => {
            try { return typeof acl.entity?.isStorage === 'function' ? acl.entity.isStorage() : false; } catch { return false; }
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
        } catch (aclErr) {
          secureLogger.debug('getKeetaAccountInfo: ACL probe failed', aclErr);
        }
      } catch {
        // ignore type detection errors
      }

      const serialized = {
        type,
        owner,
        signers,
        name: accountInfo.info?.name || null,
        description: accountInfo.info?.description || null,
        metadata: accountInfo.info?.metadata || null,
        supply: accountInfo.info?.supply ? normaliseBigIntString(accountInfo.info.supply) : null,
        representative: accountInfo.representative
          ? toTokenAddressString(accountInfo.representative)
          : null,
      };
      
      return serialized;
    } catch (error) {
      secureLogger.error('Failed to get Keeta account info:', error);
      return null;
    }
  }

  

  private async listKeetaStorageAccountsByOwner(owner: string): Promise<unknown[]> {
    try {
      const { client } = await this.getUserClient();
      const account = KeetaNet.lib.Account.fromPublicKeyString(owner);
      const entries = await client.listACLsByPrincipal([account]);
      const acls = Array.isArray(entries) ? entries : [];
      return acls
        .filter((acl) => {
          try {
            return typeof acl.entity?.isStorage === 'function' ? acl.entity.isStorage() : false;
          } catch {
            return false;
          }
        })
        .map((acl) => ({
          principal: toTokenAddressString(acl.principal),
          entity: toTokenAddressString(acl.entity),
          target: toTokenAddressString(acl.target),
          permissions: normalisePermissionsFlags(acl.permissions),
        }));
    } catch (error) {
      secureLogger.error('Failed to list Keeta storage accounts by owner:', error);
      return [];
    }
  }


  private extractStorageCreationRequestFromBuilder(
    operations: Array<Record<string, unknown>>,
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
          const info = isObject(operation.info) ? (operation.info as Record<string, unknown>) : null;
          if (info) {
            const candidateName = typeof info.name === 'string' ? info.name.trim() : '';
            if (candidateName) {
              name = candidateName;
            }

            if (typeof info.description === 'string') {
              description = info.description;
            }

            if (typeof info.metadata === 'string' && info.metadata.trim().length > 0) {
              metadata = info.metadata;
            }

            const defaultPermission = normalisePermissionsFlags(info.defaultPermission);
            if (defaultPermission && defaultPermission.length > 0) {
              permissions = defaultPermission;
            }
          }
          break;
        }

        case 'updatePermissions': {
          const permissionFlags = normalisePermissionsFlags(operation.permissions);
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
      return null;
    }

    if (storageIdentifierCount > 1 || !metadata) {
      hasUnsupportedOperations = true;
    }

    return {
      name: name ?? 'Storage account',
      description,
      metadata,
      permissions: permissions ?? [],
      hasUnsupportedOperations,
    };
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
      return await this.waitForRequestCompletion(request.id);
    } catch (error) {
      await this.removePendingDappRequest(request.id);
      if (isSerializedError(error)) {
        throw error;
      }
      if (error instanceof Error) {
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, error.message);
      }
      throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Unable to process create storage account request');
    }
  }

  private async getKeetaNetworkInfo(): Promise<unknown> {
    try {
      const network = await this.getNetwork();
      return {
        name: network.name,
        chainId: network.chainId,
        displayName: network.name,
        rpcUrl: network.rpcUrl
      };
    } catch (error) {
      secureLogger.error('Failed to get Keeta network info:', error);
      return { name: 'test', chainId: '0x1', displayName: 'Keeta Test Network' };
    }
  }

  private async getKeetaBaseToken(): Promise<unknown> {
    try {
      const { client } = await this.getUserClient();
      const baseToken = client.baseToken;
      const address = toTokenAddressString(baseToken);
      const metadata = isObject(baseToken) && typeof baseToken.metadata === 'string' ? baseToken.metadata : undefined;
      const decimals = isObject(baseToken) && typeof baseToken.decimals === 'number' ? baseToken.decimals : undefined;
      const ticker = isObject(baseToken) && typeof baseToken.ticker === 'string' ? baseToken.ticker : undefined;
      const name = isObject(baseToken) && typeof baseToken.name === 'string' ? baseToken.name : undefined;
      return {
        address,
        metadata,
        decimals,
        ticker,
        name,
      };
    } catch (error) {
      secureLogger.error('Failed to get Keeta base token:', error);
      return null;
    }
  }

  private async getKeetaRepresentatives(): Promise<unknown[]> {
    try {
      const { client } = await this.getUserClient();
      const repsRaw = (client as unknown as { representatives?: unknown }).representatives;
      const representatives = Array.isArray(repsRaw) ? repsRaw : [];

      return representatives.map((rep) => {
        const record = isObject(rep) ? rep : {};
        const representativeAddress = toTokenAddressString(
          isObject(record) ? record.representative : rep,
        );
        const endpoint = isObject(record) && typeof record.url === 'string' ? record.url : undefined;
        const weightValue = isObject(record) ? (record as { weight?: unknown }).weight : undefined;

        return {
          representative: representativeAddress,
          endpoint,
          weight: weightValue !== undefined ? normaliseBigIntString(weightValue) : undefined,
        };
      });
    } catch (error) {
      secureLogger.error('Failed to get Keeta representatives:', error);
      return [];
    }
  }

  private async isOriginApproved(origin: string): Promise<boolean> {
    const permissions = await this.getOriginPermissions();
    const isApproved = Boolean(permissions[origin]?.approved);
    secureLogger.debug('[KeetaWallet] isOriginApproved check:', { origin, isApproved, hasPermission: !!permissions[origin] });
    return isApproved;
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
      capabilities: approved ? existing?.capabilities ?? {} : {},
    };
    await chrome.storage.local.set({ [ORIGIN_PERMISSIONS_KEY]: permissions });

    if (capabilitiesToRemove.length > 0) {
      await this.removeCapabilitySecrets(origin, capabilitiesToRemove);
    }
  }

  private generateCapabilityToken(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `cap_${Date.now().toString(16)}_${this.generateEntropyHex(16)}`;
  }

  private async getCapabilitySecretKey(origin: string, capability: KeetaCapability): Promise<string> {
    const cacheKey = `${origin}::${capability}`;
    const cached = this.capabilitySecretKeyCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const digest = await crypto.subtle.digest('SHA-256', capabilityKeyEncoder.encode(origin));
    const originHash = bytesToHex(new Uint8Array(digest)).slice(0, ORIGIN_HASH_LENGTH);
    const secretKey = `${CAPABILITY_TOKEN_SECRET_PREFIX}.${capability}.${originHash}`;
    this.capabilitySecretKeyCache.set(cacheKey, secretKey);
    return secretKey;
  }

  private createCapabilityTokenSecret(token: string): StoredSecret {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const payload = capabilityTokenEncoder.encode(JSON.stringify({ token }));

    return {
      version: CAPABILITY_TOKEN_SECRET_VERSION,
      saltB64: toBase64(salt),
      ivB64: toBase64(iv),
      dataB64: toBase64(payload),
    } satisfies StoredSecret;
  }

  private parseCapabilityTokenSecret(secret: NormalisedStoredSecret): string | null {
    const payloadBytes = fromBase64(secret.dataB64);
    const decoded = capabilityTokenDecoder.decode(payloadBytes);
    const parsed = safeParseJson(
      decoded,
      CapabilityTokenSecretSchema,
      'WalletProviderHandler.parseCapabilityTokenSecret',
    );
    if (!parsed.success) {
      return null;
    }

    return parsed.data.token;
  }

  private async storeCapabilityTokenSecret(secretKey: string, token: string): Promise<void> {
    const secret = this.createCapabilityTokenSecret(token);
    await secureStoreSet(secretKey, secret);
  }

  private async readCapabilityTokenSecret(secretKey: string): Promise<string | null> {
    const stored = await secureStoreGet(secretKey);
    if (!stored) {
      return null;
    }

    const token = this.parseCapabilityTokenSecret(stored);
    if (!token) {
      await secureStoreRemove(secretKey).catch((error) => {
        secureLogger.warn('Failed to remove corrupt capability token secret', { error, secretKey });
      });
      return null;
    }

    return token;
  }

  private async deleteCapabilityTokenSecret(origin: string, capability: KeetaCapability): Promise<void> {
    try {
      const secretKey = await this.getCapabilitySecretKey(origin, capability);
      await secureStoreRemove(secretKey);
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
    return bytesToHex(new Uint8Array(digest));
  }

  private async grantCapabilities(origin: string, capabilities: KeetaCapability[]): Promise<CapabilityToken[]> {
    const unique = Array.from(new Set(capabilities));
    if (unique.length === 0) {
      return [];
    }

    const permissions = await this.getOriginPermissions();
    const record = permissions[origin];
    if (!record || !record.approved) {
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, 'Origin must be approved before granting capabilities');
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
        throw makeSerializedError(KETA_ERROR_CODES.UNKNOWN_ERROR, 'Failed to issue capability token');
      }

      const tokenHash = await this.hashCapabilityToken(token);
      record.capabilities[capability] = { tokenHash, grantedAt: now, expiresAt };
      tokens.push({ capability, token, grantedAt: now, expiresAt });
    }

    await chrome.storage.local.set({ [ORIGIN_PERMISSIONS_KEY]: permissions });
    return tokens;
  }

  private async getMissingCapabilities(origin: string, capabilities: KeetaCapability[]): Promise<KeetaCapability[]> {
    if (capabilities.length === 0) {
      return [];
    }

    const permissions = await this.getOriginPermissions();
    const record = permissions[origin];
    if (!record || !record.capabilities) {
      return Array.from(new Set(capabilities));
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
    return Array.from(missing);
  }

  private async ensureCapabilities(
    origin: string,
    pageUrl: string | null,
    capabilities: KeetaCapability[],
  ): Promise<void> {
    secureLogger.debug('[KeetaWallet] ensureCapabilities called:', { origin, capabilities });
    const required = Array.from(new Set(capabilities));
    if (required.length === 0) {
      secureLogger.debug('[KeetaWallet] No capabilities required, returning');
      return;
    }

    const missing = await this.getMissingCapabilities(origin, required);
    secureLogger.debug('[KeetaWallet] Missing capabilities:', missing);
    if (missing.length === 0) {
      secureLogger.debug('[KeetaWallet] No missing capabilities, returning');
      return;
    }

    const isApproved = await this.isOriginApproved(origin);
    secureLogger.debug('[KeetaWallet] Origin approved status:', isApproved);
    let capabilitiesNeedingApproval = missing;

    if (isApproved) {
      const autoGranted = missing.filter((capability) => capability === 'read' || capability === 'transact');
      capabilitiesNeedingApproval = missing.filter((capability) => capability !== 'read' && capability !== 'transact');
      secureLogger.debug('[KeetaWallet] Auto-granted capabilities:', autoGranted);
      secureLogger.debug('[KeetaWallet] Capabilities needing approval:', capabilitiesNeedingApproval);

      if (autoGranted.length > 0) {
        secureLogger.debug(
          '[KeetaWallet] Origin already approved, auto-granting read and transact capabilities:',
          autoGranted,
        );
        await this.grantCapabilities(origin, autoGranted);
      }
    }

    if (capabilitiesNeedingApproval.length > 0) {
      secureLogger.debug('[KeetaWallet] Prompting for approval for capabilities:', capabilitiesNeedingApproval);
      await this.promptForApproval(origin, pageUrl, {
        requestedCapabilities: capabilitiesNeedingApproval,
        reason: 'capability',
      });
    } else {
      secureLogger.debug('[KeetaWallet] No capabilities need approval, skipping prompt');
    }

    const remaining = await this.getMissingCapabilities(origin, required);
    secureLogger.debug('[KeetaWallet] Remaining missing capabilities after approval:', remaining);
    if (remaining.length > 0) {
      throw makeSerializedError(
        KETA_ERROR_CODES.USER_REJECTED_REQUEST,
        `Missing capabilities: ${remaining.join(', ')}`,
      );
    }
  }

  private async getCapabilityTokensForOrigin(
    origin: string,
    capabilities: KeetaCapability[],
  ): Promise<CapabilityToken[]> {
    if (capabilities.length === 0) {
      return [];
    }

    const permissions = await this.getOriginPermissions();
    const record = permissions[origin];
    const grants = record?.capabilities;
    if (!grants) {
      return [];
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
        delete grants[capability];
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
          delete grants[capability];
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
          delete grants[capability];
          mutated = true;
          await this.deleteCapabilityTokenSecret(origin, capability);
          missingSecrets.add(capability);
          continue;
        }
        const storedHash = await this.hashCapabilityToken(storedToken);
        if (storedHash !== grant.tokenHash) {
          secureLogger.warn('Capability token hash mismatch; regenerating token', { origin, capability });
          delete grants[capability];
          mutated = true;
          await this.deleteCapabilityTokenSecret(origin, capability);
          missingSecrets.add(capability);
          continue;
        }
        resolvedToken = storedToken;
      } else {
        delete grants[capability];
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
        expiresAt: grant.expiresAt,
      });
    }
    if (mutated) {
      await chrome.storage.local.set({ [ORIGIN_PERMISSIONS_KEY]: permissions });
    }

    if (missingSecrets.size > 0) {
      const replenished = await this.grantCapabilities(origin, Array.from(missingSecrets));
      tokens.push(...replenished);
    }
    return tokens;
  }

  private async getGrantedCapabilitiesForOrigin(origin: string): Promise<KeetaCapability[]> {
    const permissions = await this.getOriginPermissions();
    const record = permissions[origin];
    if (!record?.capabilities) {
      return [];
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
      capabilities.push(key as KeetaCapability);
    }
    return capabilities;
  }

  private async refreshCapabilitiesForOrigin(
    origin: string,
    pageUrl: string | null,
    requested: KeetaCapability[],
  ): Promise<CapabilityToken[]> {
    const unique = Array.from(new Set(requested));
    const targets = unique.length > 0 ? unique : await this.getGrantedCapabilitiesForOrigin(origin);
    if (targets.length === 0) {
      return [];
    }

    const permissions = await this.getOriginPermissions();
    const record = permissions[origin];
    if (!record?.capabilities) {
      await this.ensureCapabilities(origin, pageUrl, targets);
      return this.getCapabilityTokensForOrigin(origin, targets);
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

    return this.getCapabilityTokensForOrigin(origin, targets);
  }

  private async requireCapabilityToken(
    origin: string,
    capability: KeetaCapability,
    providedToken: string | null,
  ): Promise<void> {
    const permissions = await this.getOriginPermissions();
    const record = permissions[origin];
    const grant = record?.capabilities?.[capability];
    if (!grant) {
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `Missing ${capability} capability`);
    }
    if (grant.expiresAt !== null && grant.expiresAt <= Date.now()) {
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `${capability} capability expired`);
    }
    if (!providedToken || providedToken.trim().length === 0) {
      throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `${capability} capability token is required`);
    }

    if (typeof grant.tokenHash === 'string' && grant.tokenHash.trim().length > 0) {
      const providedHash = await this.hashCapabilityToken(providedToken);
      if (providedHash !== grant.tokenHash) {
        throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `${capability} capability token is invalid`);
      }
      return;
    }

    if (typeof grant.token === 'string' && grant.token.trim().length > 0) {
      if (providedToken !== grant.token) {
        throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `${capability} capability token is invalid`);
      }

      try {
        const secretKey = await this.getCapabilitySecretKey(origin, capability);
        await this.storeCapabilityTokenSecret(secretKey, providedToken);
        const tokenHash = await this.hashCapabilityToken(providedToken);
        grant.tokenHash = tokenHash;
        delete grant.token;
        await chrome.storage.local.set({ [ORIGIN_PERMISSIONS_KEY]: permissions });
      } catch (error) {
        secureLogger.warn('Failed to migrate capability token after validation', { origin, capability, error });
      }
      return;
    }

    throw makeSerializedError(KETA_ERROR_CODES.UNAUTHORIZED, `${capability} capability token is invalid`);
  }

  private extractCapabilityToken(candidate: unknown): string | null {
    if (!isObject(candidate)) {
      return null;
    }
    const token = (candidate as { capabilityToken?: unknown }).capabilityToken;
    return typeof token === 'string' && token.trim().length > 0 ? token : null;
  }

  private parseRequestedCapabilities(value: unknown): KeetaCapability[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.filter((entry): entry is KeetaCapability => isCapability(entry));
  }

  private async touchOrigin(origin: string): Promise<void> {
    const permissions = await this.getOriginPermissions();
    const existing = permissions[origin];
    if (!existing) {
      return;
    }
    existing.lastUsed = Date.now();
    await chrome.storage.local.set({ [ORIGIN_PERMISSIONS_KEY]: permissions });
  }

  private async getOriginPermissions(): Promise<Record<string, OriginPermission>> {
    const result = await chrome.storage.local.get([ORIGIN_PERMISSIONS_KEY]);
    const permissions = result[ORIGIN_PERMISSIONS_KEY];
    const now = Date.now();
    let mutated = false;
    const map: Record<string, OriginPermission> = {};
    const capabilityRevocations: Array<{ origin: string; capabilities: KeetaCapability[] }> = [];
    const disallowedOrigins: Array<{ origin: string; capabilities: KeetaCapability[] }> = [];

    if (!isObject(permissions)) {
      return map;
    }

    for (const [origin, value] of Object.entries(permissions as Record<string, unknown>)) {
      if (!this.isOriginAllowlisted(origin)) {
        mutated = true;
        if (isObject(value)) {
          const disallowedCapabilities = extractCapabilityKeys((value as { capabilities?: unknown }).capabilities);
          if (disallowedCapabilities.length > 0) {
            disallowedOrigins.push({ origin, capabilities: disallowedCapabilities });
          }
        }
        continue;
      }

      if (!isObject(value)) {
        mutated = true;
        continue;
      }

      const record = value as Record<string, unknown>;
      const approvedAtRaw = record.approvedAt;
      const lastUsedRaw = record.lastUsed;
      const approvedRaw = record.approved;

      const approvedAt =
        typeof approvedAtRaw === 'number' && Number.isFinite(approvedAtRaw) ? approvedAtRaw : now;
      let lastUsed =
        typeof lastUsedRaw === 'number' && Number.isFinite(lastUsedRaw) ? lastUsedRaw : approvedAt;

      if (lastUsed < approvedAt) {
        lastUsed = approvedAt;
      }

      let isApproved = Boolean(approvedRaw);

      const { grants: capabilities, mutated: capabilitiesMutated, revoked } = this.sanitizeCapabilityGrants(
        (record as { capabilities?: unknown }).capabilities,
        now,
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
        capabilities: isApproved ? capabilities : undefined,
      };
    }

    if (mutated) {
      await chrome.storage.local.set({ [ORIGIN_PERMISSIONS_KEY]: map });
    }

    if (capabilityRevocations.length > 0) {
      for (const { origin, capabilities } of capabilityRevocations) {
        await this.removeCapabilitySecrets(origin, capabilities);
      }
    }

    if (disallowedOrigins.length > 0) {
      for (const { origin, capabilities } of disallowedOrigins) {
        await this.removeCapabilitySecrets(origin, capabilities);
      }
    }

    return map;
  }

  private sanitizeCapabilityGrants(
    value: unknown,
    now: number,
  ): {
    grants: Partial<Record<KeetaCapability, OriginCapabilityGrant>> | undefined;
    mutated: boolean;
    revoked: KeetaCapability[];
  } {
    if (!isObject(value)) {
      return { grants: undefined, mutated: Boolean(value), revoked: [] };
    }

    const grants: Partial<Record<KeetaCapability, OriginCapabilityGrant>> = {};
    const revoked: KeetaCapability[] = [];
    let mutated = false;

    for (const [key, grantValue] of Object.entries(value as Record<string, unknown>)) {
      if (!isCapability(key) || !isObject(grantValue)) {
        mutated = true;
        revoked.push(key as KeetaCapability);
        continue;
      }

      const tokenCandidate = (grantValue as { token?: unknown }).token;
      const tokenHashCandidate = (grantValue as { tokenHash?: unknown }).tokenHash;
      const grantedAtCandidate = (grantValue as { grantedAt?: unknown }).grantedAt;
      const expiresCandidate = (grantValue as { expiresAt?: unknown }).expiresAt;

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
        revoked.push(key as KeetaCapability);
        continue;
      }

      if (expiresAt !== null && expiresAt <= now) {
        mutated = true;
        revoked.push(key as KeetaCapability);
        continue;
      }

      grants[key as KeetaCapability] = {
        ...(tokenHash ? { tokenHash } : {}),
        ...(token && !tokenHash ? { token } : {}),
        grantedAt,
        expiresAt,
      };
    }

    const hasGrants = Object.keys(grants).length > 0;
    return {
      grants: hasGrants ? grants : undefined,
      mutated,
      revoked,
    };
  }

  private async broadcastStateToOrigin(origin: string): Promise<void> {
    const state = await this.getSiteStatus(origin);
    const message: BackgroundStateMessage = {
      target: KEYTHINGS_CONTENT_BRIDGE_TARGET,
      type: 'state',
      state,
    };
    await this.broadcastToOrigin(origin, message);
  }

  private async broadcastChainChange(): Promise<void> {
    const network = await this.getNetwork();
    const message: BackgroundEventMessage = {
      target: KEYTHINGS_CONTENT_BRIDGE_TARGET,
      type: 'event',
      event: 'chainChanged',
      payload: network.chainId,
    };
    await this.broadcastToApprovedOrigins(message);
    await this.broadcastStateToApprovedOrigins();
  }

  async broadcastLockChange(isLocked: boolean): Promise<void> {
    const message: BackgroundEventMessage = {
      target: KEYTHINGS_CONTENT_BRIDGE_TARGET,
      type: 'event',
      event: 'lockChanged',
      payload: isLocked,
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
      .filter(([, info]) => Boolean(info?.approved))
      .map(([origin]) => origin);

    await Promise.all(origins.map((origin) => this.broadcastStateToOrigin(origin)));
  }

  private extractOriginFromTab(tab: chrome.tabs.Tab): string | null {
    const url = tab.url ?? tab.pendingUrl;
    if (!url) {
      return null;
    }
    try {
      return new URL(url).origin;
      } catch {
        return null;
      }
  }

  private async safeSendMessage(
    tabId: number | undefined,
    message: BackgroundStateMessage | BackgroundEventMessage,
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
