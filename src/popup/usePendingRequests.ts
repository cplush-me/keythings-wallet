import { useCallback, useEffect, useState } from 'react';
import { RuntimeMessagingUnavailableError, sendRuntimeMessage } from '~/lib/runtime-messaging';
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
  PendingUpdatePermissionsRequest,
} from '~/types/dapp-requests';
import type {
  KeetaTransaction,
  KeetaTransactionOperation,
  TransactionRiskAssessment,
} from '~/lib/wallet-provider';
import type { SerializedKeetaError } from '~/lib/wallet-provider';
import type { ApprovalDecision } from '~/types/approvals';
import { secureLogger } from '~/lib/secure-logger';

const PENDING_REQUESTS_UPDATE_MESSAGE = 'keeta:pending-requests-updated';

type PendingRequestsResponse = {
  type: 'keeta:pending-requests';
  requests: PendingDappRequest[];
};

type RequestProcessedResponse = {
  type: 'keeta:request-processed';
  requestId: string;
};

type ExtensionErrorResponse = {
  type: 'keeta:error';
  error: SerializedKeetaError;
};

type RuntimeMessageListener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
) => void;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isPendingRequestsResponse = (value: unknown): value is PendingRequestsResponse => {
  if (!isObject(value) || value.type !== 'keeta:pending-requests') {
    return false;
  }

  return Array.isArray(value.requests);
};

const isRequestProcessedResponse = (value: unknown): value is RequestProcessedResponse =>
  isObject(value) && value.type === 'keeta:request-processed' && typeof value.requestId === 'string';

const isErrorResponse = (value: unknown): value is ExtensionErrorResponse =>
  isObject(value) && value.type === 'keeta:error' && isObject(value.error) && typeof value.error.message === 'string';

const isUpdateMessage = (value: unknown): boolean =>
  isObject(value) && value.type === PENDING_REQUESTS_UPDATE_MESSAGE;

const BUILDER_WARNING_CODES: BuilderSummaryWarning['code'][] = [
  'TOKEN_METADATA_MISSING',
  'TOKEN_METADATA_MALFORMED',
  'UNSUPPORTED_OPERATION',
  'FEE_ESTIMATION_FAILED',
];

const parseBuilderTransfer = (value: unknown): BuilderTransferSummary | null => {
  if (!isObject(value)) {
    return null;
  }

  const id = typeof value.id === 'number' ? value.id : null;
  const type = value.type === 'send' || value.type === 'receive' ? value.type : null;
  const amount = typeof value.amount === 'string' ? value.amount : null;

  if (id === null || type === null || !amount) {
    return null;
  }

  const transfer: BuilderTransferSummary = {
    id,
    type,
    amount,
  };

  if (typeof value.token === 'string') {
    transfer.token = value.token;
  }
  if (typeof value.from === 'string') {
    transfer.from = value.from;
  } else if (value.from === null) {
    transfer.from = null;
  }
  if (typeof value.to === 'string') {
    transfer.to = value.to;
  } else if (value.to === null) {
    transfer.to = null;
  }
  if (isObject((value as { tokenMetadata?: unknown }).tokenMetadata)) {
    transfer.tokenMetadata = (value as { tokenMetadata: BuilderTokenMetadata }).tokenMetadata;
  } else if ((value as { tokenMetadata?: unknown }).tokenMetadata === null) {
    transfer.tokenMetadata = null;
  }

  return transfer;
};

const parseBuilderTransfers = (value: unknown): BuilderTransferSummary[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map(parseBuilderTransfer)
    .filter((entry): entry is BuilderTransferSummary => entry !== null)
    .sort((a, b) => a.id - b.id);
};

const parseBuilderNetworkFee = (value: unknown): BuilderNetworkFeeSummary | null => {
  if (!isObject(value)) {
    return null;
  }

  const amount = typeof value.amount === 'string' ? value.amount : null;
  if (!amount) {
    return null;
  }

  const formatted = typeof value.formatted === 'string' ? value.formatted : amount;
  const token = typeof value.token === 'string' ? value.token : null;
  const decimals = typeof value.decimals === 'number' ? value.decimals : 0;
  const fieldType = value.fieldType === 'decimalPlaces' || value.fieldType === 'decimals' ? value.fieldType : 'decimals';
  const ticker = typeof value.ticker === 'string' ? value.ticker : '';

  return {
    amount,
    formatted,
    token,
    decimals,
    fieldType,
    ticker,
  } satisfies BuilderNetworkFeeSummary;
};

const parseBuilderWarnings = (value: unknown): BuilderSummaryWarning[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((entry) => {
      if (!isObject(entry)) {
        return null;
      }

      const code = typeof entry.code === 'string' && BUILDER_WARNING_CODES.includes(entry.code as BuilderSummaryWarning['code'])
        ? (entry.code as BuilderSummaryWarning['code'])
        : null;
      const message = typeof entry.message === 'string' ? entry.message : null;

      if (!code || !message) {
        return null;
      }

      const warning: BuilderSummaryWarning = { code, message };
      if (typeof entry.token === 'string') {
        warning.token = entry.token;
      }
      return warning;
    })
    .filter((entry): entry is BuilderSummaryWarning => entry !== null);
};

const parseTransactionOperation = (value: unknown): KeetaTransactionOperation | null => {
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
};

const parseTransactionRisk = (value: unknown): TransactionRiskAssessment | null => {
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
};

const parseTransaction = (value: unknown): KeetaTransaction | null => {
  if (!isObject(value)) {
    return null;
  }

  const to = typeof value.to === 'string' ? value.to : null;
  const amount = typeof value.amount === 'string' ? value.amount : null;

  if (!to || !amount) {
    return null;
  }

  const transaction: KeetaTransaction = { to, amount };

  if (typeof value.from === 'string') {
    transaction.from = value.from;
  }
  if (typeof value.token === 'string') {
    transaction.token = value.token;
  }
  if (typeof value.data === 'string') {
    transaction.data = value.data;
  }
  if (typeof value.gasLimit === 'string') {
    transaction.gasLimit = value.gasLimit;
  }
  if (typeof value.nonce === 'string') {
    transaction.nonce = value.nonce;
  }

  const rawOperations = (value as { operations?: unknown }).operations;
  if (Array.isArray(rawOperations)) {
    const operations = rawOperations
      .map(parseTransactionOperation)
      .filter((operation): operation is KeetaTransactionOperation => operation !== null);

    if (operations.length > 0) {
      transaction.operations = operations;
    }
  }

  return transaction;
};

const parseCreateTokenRequest = (
  value: Record<string, unknown>,
  common: {
    id: string;
    origin: string;
    createdAt: number;
    pageUrl: string | null;
  },
): PendingCreateTokenRequest | null => {
  const name = typeof value.name === 'string' && value.name.trim().length > 0 ? value.name : null;
  const symbol = typeof value.symbol === 'string' ? value.symbol : '';

  const decimalsValue = value.decimals;
  const decimals = typeof decimalsValue === 'number' && Number.isFinite(decimalsValue)
    ? Math.trunc(decimalsValue)
    : Number.isFinite(Number(decimalsValue))
      ? Math.trunc(Number(decimalsValue))
      : null;

  const initialSupply = typeof value.initialSupply === 'string'
    ? value.initialSupply
    : typeof value.initialSupply === 'number'
      ? value.initialSupply.toString()
      : null;

  const accessMode = typeof value.accessMode === 'string' ? value.accessMode : 'public';

  if (!name || decimals === null || !initialSupply) {
    return null;
  }

  return {
    ...common,
    requestType: 'createToken',
    name,
    symbol,
    decimals,
    initialSupply,
    accessMode,
  } satisfies PendingCreateTokenRequest;
};

const parseSendTokensRequest = (
  value: Record<string, unknown>,
  common: {
    id: string;
    origin: string;
    createdAt: number;
    pageUrl: string | null;
  },
): PendingSendTokensRequest | null => {
  const recipient = typeof value.recipient === 'string' && value.recipient.trim().length > 0
    ? value.recipient
    : null;
  const amount = typeof value.amount === 'string' && value.amount.trim().length > 0
    ? value.amount
    : null;
  const token = typeof value.token === 'string' && value.token.trim().length > 0
    ? value.token
    : null;

  if (!recipient || !amount || !token) {
    return null;
  }

  return {
    ...common,
    requestType: 'sendTokens',
    recipient,
    amount,
    token,
  } satisfies PendingSendTokensRequest;
};

const parseReceiveTokensRequest = (
  value: Record<string, unknown>,
  common: {
    id: string;
    origin: string;
    createdAt: number;
    pageUrl: string | null;
  },
): PendingReceiveTokensRequest | null => {
  const sender = typeof value.sender === 'string' && value.sender.trim().length > 0
    ? value.sender
    : null;
  const amount = typeof value.amount === 'string' && value.amount.trim().length > 0
    ? value.amount
    : null;
  const token = typeof value.token === 'string' && value.token.trim().length > 0
    ? value.token
    : null;

  if (!sender || !amount || !token) {
    return null;
  }

  return {
    ...common,
    requestType: 'receiveTokens',
    sender,
    amount,
    token,
  } satisfies PendingReceiveTokensRequest;
};

const parseModifyTokenSupplyRequest = (
  value: Record<string, unknown>,
  common: {
    id: string;
    origin: string;
    createdAt: number;
    pageUrl: string | null;
  },
): PendingModifyTokenSupplyRequest | null => {
  const tokenAddress = typeof value.tokenAddress === 'string' && value.tokenAddress.trim().length > 0
    ? value.tokenAddress
    : null;
  const amount = typeof value.amount === 'string' && value.amount.trim().length > 0
    ? value.amount
    : null;
  const operation = typeof value.operation === 'string' && value.operation.trim().length > 0
    ? value.operation
    : null;

  if (!tokenAddress || !amount || !operation) {
    return null;
  }

  return {
    ...common,
    requestType: 'modifyTokenSupply',
    tokenAddress,
    amount,
    operation,
  } satisfies PendingModifyTokenSupplyRequest;
};

const parseModifyTokenBalanceRequest = (
  value: Record<string, unknown>,
  common: {
    id: string;
    origin: string;
    createdAt: number;
    pageUrl: string | null;
  },
): PendingModifyTokenBalanceRequest | null => {
  const account = typeof value.account === 'string' && value.account.trim().length > 0
    ? value.account
    : null;
  const amount = typeof value.amount === 'string' && value.amount.trim().length > 0
    ? value.amount
    : null;
  const tokenAddress = typeof value.tokenAddress === 'string' && value.tokenAddress.trim().length > 0
    ? value.tokenAddress
    : null;

  if (!account || !amount || !tokenAddress) {
    return null;
  }

  return {
    ...common,
    requestType: 'modifyTokenBalance',
    account,
    amount,
    tokenAddress,
  } satisfies PendingModifyTokenBalanceRequest;
};

const parseUpdatePermissionsRequest = (
  value: Record<string, unknown>,
  common: {
    id: string;
    origin: string;
    createdAt: number;
    pageUrl: string | null;
  },
): PendingUpdatePermissionsRequest | null => {
  const account = typeof value.account === 'string' && value.account.trim().length > 0
    ? value.account
    : null;
  const permissions = Array.isArray(value.permissions)
    ? value.permissions.filter((entry): entry is string => typeof entry === 'string')
    : null;
  const target = typeof value.target === 'string' && value.target.trim().length > 0
    ? value.target
    : undefined;

  if (!account || !permissions) {
    return null;
  }

  return {
    ...common,
    requestType: 'updatePermissions',
    account,
    permissions,
    ...(target ? { target } : {}),
  } satisfies PendingUpdatePermissionsRequest;
};

const parseSetInfoRequest = (
  value: Record<string, unknown>,
  common: {
    id: string;
    origin: string;
    createdAt: number;
    pageUrl: string | null;
  },
): PendingSetInfoRequest | null => {
  const infoValue = value.info;
  const account = typeof value.account === 'string' && value.account.trim().length > 0
    ? value.account
    : null;

  if (!account || !isObject(infoValue)) {
    return null;
  }

  return {
    ...common,
    requestType: 'setInfo',
    info: infoValue as Record<string, unknown>,
    account,
  } satisfies PendingSetInfoRequest;
};

const parseCreateStorageAccountRequest = (
  value: Record<string, unknown>,
  common: {
    id: string;
    origin: string;
    createdAt: number;
    pageUrl: string | null;
  },
): PendingCreateStorageAccountRequest | null => {
  const name = typeof value.name === 'string' && value.name.trim().length > 0
    ? value.name
    : null;
  const description = typeof value.description === 'string'
    ? value.description
    : '';
  const metadata = typeof value.metadata === 'string'
    ? value.metadata
    : '';
  const permissions = Array.isArray(value.permissions)
    ? value.permissions.filter((entry): entry is string => typeof entry === 'string')
    : null;

  if (!name || !permissions) {
    return null;
  }

  return {
    ...common,
    requestType: 'createStorageAccount',
    name,
    description,
    metadata,
    permissions,
  } satisfies PendingCreateStorageAccountRequest;
};

const parseSwitchNetworkRequest = (
  value: Record<string, unknown>,
  common: {
    id: string;
    origin: string;
    createdAt: number;
    pageUrl: string | null;
  },
): PendingSwitchNetworkRequest | null => {
  const network = value.network;
  const chainId = typeof value.chainId === 'string' ? value.chainId : null;

  if ((network === 'test' || network === 'main') && chainId) {
    return {
      ...common,
      requestType: 'switchNetwork',
      network,
      chainId,
    } satisfies PendingSwitchNetworkRequest;
  }

  return null;
};

const parseBuilderPublishRequest = (
  value: Record<string, unknown>,
  common: {
    id: string;
    origin: string;
    createdAt: number;
    pageUrl: string | null;
  },
): PendingBuilderPublishRequest | null => {
  const operations = Array.isArray(value.operations) ? value.operations : [];
  const summary = isObject(value.summary) ? value.summary : null;
  
  if (!summary) {
    return null;
  }

  return {
    ...common,
    requestType: 'builderPublish',
    operations: operations as Array<{
      type: string;
      to?: string;
      amount?: string;
      token?: string;
      [key: string]: unknown;
    }>,
    summary: {
      hasSendOperations: Boolean(summary.hasSendOperations),
      hasReceiveOperations: Boolean(summary.hasReceiveOperations),
      totalOperations: typeof summary.totalOperations === 'number' ? summary.totalOperations : 0,
      sendOperations: Array.isArray(summary.sendOperations) ? summary.sendOperations as Array<{
        to: string;
        amount: string;
        token?: string;
        tokenMetadata?: BuilderTokenMetadata | null;
      }> : [],
      receiveOperations: Array.isArray(summary.receiveOperations) ? summary.receiveOperations as Array<{
        from: string;
        amount: string;
        token?: string;
        tokenMetadata?: BuilderTokenMetadata | null;
        to?: string;
      }> : [],
      otherOperations: Array.isArray(summary.otherOperations) ? summary.otherOperations as Array<{
        type: string;
        description: string;
        [key: string]: unknown;
      }> : [],
      transfers: parseBuilderTransfers(summary.transfers),
      networkFee: parseBuilderNetworkFee(summary.networkFee),
      warnings: parseBuilderWarnings(summary.warnings),
    },
  } satisfies PendingBuilderPublishRequest;
};

const parsePendingRequest = (value: unknown): PendingDappRequest | null => {
  if (!isObject(value)) {
    return null;
  }

  const id = typeof value.id === 'string' ? value.id : null;
  const origin = typeof value.origin === 'string' ? value.origin : null;
  const createdAt = typeof value.createdAt === 'number' ? value.createdAt : null;
  const pageUrl = typeof value.pageUrl === 'string' ? value.pageUrl : null;
  const type = value.requestType;

  if (!id || !origin || createdAt === null) {
    return null;
  }

  const common = { id, origin, createdAt, pageUrl } as const;

  if (type === 'transaction') {
    const transaction = parseTransaction((value as Record<string, unknown>).transaction);
    if (!transaction) {
      return null;
    }
    const risk = parseTransactionRisk((value as Record<string, unknown>).risk);
    return {
      ...common,
      requestType: 'transaction',
      transaction,
      ...(risk ? { risk } : {}),
    };
  }

  if (type === 'signMessage') {
    const message = typeof value.message === 'string' ? value.message : null;
    if (!message) {
      return null;
    }

    return {
      ...common,
      requestType: 'signMessage',
      message,
    };
  }

  if (type === 'createToken') {
    return parseCreateTokenRequest(value as Record<string, unknown>, common);
  }

  if (type === 'sendTokens') {
    return parseSendTokensRequest(value as Record<string, unknown>, common);
  }

  if (type === 'receiveTokens') {
    return parseReceiveTokensRequest(value as Record<string, unknown>, common);
  }

  if (type === 'modifyTokenSupply') {
    return parseModifyTokenSupplyRequest(value as Record<string, unknown>, common);
  }

  if (type === 'modifyTokenBalance') {
    return parseModifyTokenBalanceRequest(value as Record<string, unknown>, common);
  }

  if (type === 'updatePermissions') {
    return parseUpdatePermissionsRequest(value as Record<string, unknown>, common);
  }

  if (type === 'setInfo') {
    return parseSetInfoRequest(value as Record<string, unknown>, common);
  }

  if (type === 'createStorageAccount') {
    return parseCreateStorageAccountRequest(value as Record<string, unknown>, common);
  }

  if (type === 'switchNetwork') {
    return parseSwitchNetworkRequest(value as Record<string, unknown>, common);
  }

  if (type === 'builderPublish') {
    secureLogger.debug('[PARSE_REQUEST] Parsing builderPublish request:', value);
    secureLogger.debug('[PARSE_REQUEST] Raw summary from storage:', (value as Record<string, unknown>)?.summary);
    const summaryRaw = (value as Record<string, unknown>)?.summary;
    const summary = summaryRaw && typeof summaryRaw === 'object' ? summaryRaw as Record<string, unknown> : null;
    secureLogger.debug('[PARSE_REQUEST] Raw sendOperations from storage:', summary && Array.isArray(summary.sendOperations) ? summary.sendOperations : null);
    secureLogger.debug('[PARSE_REQUEST] Raw receiveOperations from storage:', summary && Array.isArray(summary.receiveOperations) ? summary.receiveOperations : null);
    secureLogger.debug('[PARSE_REQUEST] Raw otherOperations from storage:', summary && Array.isArray(summary.otherOperations) ? summary.otherOperations : null);
    const result = parseBuilderPublishRequest(value as Record<string, unknown>, common);
    secureLogger.debug('[PARSE_REQUEST] builderPublish parse result:', result);
    secureLogger.debug('[PARSE_REQUEST] Parsed summary:', result?.summary);
    secureLogger.debug('[PARSE_REQUEST] Parsed sendOperations:', result?.summary?.sendOperations);
    secureLogger.debug('[PARSE_REQUEST] Parsed receiveOperations:', result?.summary?.receiveOperations);
    secureLogger.debug('[PARSE_REQUEST] Parsed otherOperations:', result?.summary?.otherOperations);
    return result;
  }

  secureLogger.debug('[PARSE_REQUEST] Unknown request type:', type);
  return null;
};

const normaliseRequests = (requests: unknown[]): PendingDappRequest[] =>
  requests
    .map((entry) => parsePendingRequest(entry))
    .filter((entry): entry is PendingDappRequest => entry !== null)
    .sort((a, b) => a.createdAt - b.createdAt);

export const usePendingRequests = () => {
  const [requests, setRequests] = useState<PendingDappRequest[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const refresh = useCallback(async () => {
    secureLogger.debug('[PENDING_REQUESTS] Refreshing pending requests...');
    setIsLoading(true);
    try {
      const response = await sendRuntimeMessage<
        PendingRequestsResponse | ExtensionErrorResponse | undefined
      >({ type: 'keeta:getPendingRequests' });

      secureLogger.debug('[PENDING_REQUESTS] Received response:', response);

      if (isErrorResponse(response)) {
        secureLogger.error('[PENDING_REQUESTS] Error response:', response.error);
        secureLogger.warn('Failed to fetch pending dapp requests:', response.error);
        setRequests([]);
        return;
      }

      if (isPendingRequestsResponse(response)) {
        secureLogger.debug('[PENDING_REQUESTS] Valid response with', response.requests.length, 'raw requests');
        const normalized = normaliseRequests(response.requests);
        secureLogger.debug('[PENDING_REQUESTS] Normalized to', normalized.length, 'requests');
        setRequests(normalized);
        return;
      }

      secureLogger.warn('[PENDING_REQUESTS] Invalid response format');
      setRequests([]);
    } catch (error) {
      if (error instanceof RuntimeMessagingUnavailableError) {
        secureLogger.error('[PENDING_REQUESTS] Runtime messaging unavailable');
        setRequests([]);
        return;
      }
      secureLogger.error('[PENDING_REQUESTS] Error fetching requests:', error);
      secureLogger.warn('Unable to fetch pending dapp requests:', error);
      setRequests([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const respond = useCallback(
    async (requestId: string, decision: ApprovalDecision, payload?: unknown): Promise<void> => {
      if (!requestId) {
        throw new Error('Invalid request identifier');
      }

      try {
        const response = await sendRuntimeMessage<
          RequestProcessedResponse | ExtensionErrorResponse | undefined
        >({
          type: 'keeta:respondPendingRequest',
          requestId,
          decision,
          payload,
        });

        if (isErrorResponse(response)) {
          throw new Error(response.error.message);
        }

        if (response !== undefined && !isRequestProcessedResponse(response)) {
          secureLogger.warn('Unexpected request response payload:', response);
        }
      } catch (error) {
        if (error instanceof RuntimeMessagingUnavailableError) {
          throw new Error('Wallet runtime is unavailable');
        }
        if (error instanceof Error) {
          throw error;
        }
        throw new Error('Failed to update request');
      } finally {
        void refresh();
      }
    },
    [refresh],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage?.addListener) {
      return;
    }

    const listener: RuntimeMessageListener = (message) => {
      if (isUpdateMessage(message)) {
        void refresh();
      }
    };

    chrome.runtime.onMessage.addListener(listener);

    return () => {
      chrome.runtime.onMessage.removeListener(listener);
    };
  }, [refresh]);

  return { requests, isLoading, refresh, respond };
};
