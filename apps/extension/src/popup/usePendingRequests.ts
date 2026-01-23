import { useCallback, useEffect, useState } from 'react';
import { Schema, Either } from 'effect';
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
	PendingSignBlockRequest,
	PendingUpdatePermissionsRequest
} from '~/types/dapp-requests';
import type {
	KeetaTransaction,
	KeetaTransactionOperation,
	TransactionRiskAssessment
} from '~/lib/wallet-provider';
import type { SerializedKeetaError } from '~/lib/wallet-provider';
import type { ApprovalDecision } from '~/types/approvals';
import { secureLogger } from '~/lib/secure-logger';
import { PendingRequestBaseSchema } from '~/lib/dapp-request-schema';

const PENDING_REQUESTS_UPDATE_MESSAGE = 'keeta:pending-requests-updated';
const DEFAULT_DECIMAL_PLACES = 9;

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

const PendingRequestsResponseSchema = Schema.Struct({
	type: Schema.Literal('keeta:pending-requests'),
	requests: Schema.Array(Schema.Unknown)
});

const RequestProcessedResponseSchema = Schema.Struct({
	type: Schema.Literal('keeta:request-processed'),
	requestId: Schema.String
});

const ExtensionErrorResponseSchema = Schema.Struct({
	type: Schema.Literal('keeta:error'),
	error: Schema.Struct({
		message: Schema.String
	})
});

const PendingRequestsUpdateMessageSchema = Schema.Struct({
	type: Schema.Literal(PENDING_REQUESTS_UPDATE_MESSAGE)
});

const isObject = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null;

const isPendingRequestsResponse = (value: unknown): value is PendingRequestsResponse =>
	Either.isRight(Schema.decodeUnknownEither(PendingRequestsResponseSchema)(value));

const isRequestProcessedResponse = (value: unknown): value is RequestProcessedResponse =>
	Either.isRight(Schema.decodeUnknownEither(RequestProcessedResponseSchema)(value));

const isErrorResponse = (value: unknown): value is ExtensionErrorResponse =>
	Either.isRight(Schema.decodeUnknownEither(ExtensionErrorResponseSchema)(value));

const isUpdateMessage = (value: unknown): boolean =>
	Either.isRight(Schema.decodeUnknownEither(PendingRequestsUpdateMessageSchema)(value));

const BUILDER_WARNING_CODES: BuilderSummaryWarning['code'][] = [
	'TOKEN_METADATA_MISSING',
	'TOKEN_METADATA_MALFORMED',
	'UNSUPPORTED_OPERATION',
	'FEE_ESTIMATION_FAILED'
];

const isBuilderTokenMetadata = (value: unknown): value is BuilderTokenMetadata => {
	if (!isObject(value)) {
		return (false);
	}
	// Basic structure check - strict validation happens via Zod elsewhere if needed
	const isValid = (typeof value.decimalPlaces === 'number' || typeof value.decimalPlaces === 'undefined') &&
		(typeof value.name === 'string' || typeof value.name === 'undefined') &&
		(typeof value.ticker === 'string' || typeof value.ticker === 'undefined');
	return (isValid);
};

const parseBuilderTransfer = (value: unknown): BuilderTransferSummary | null => {
	if (!isObject(value)) {
		return (null);
	}

	const id = typeof value.id === 'number' ? value.id : null;
	const type = value.type === 'send' || value.type === 'receive' ? value.type : null;
	const amount = typeof value.amount === 'string' ? value.amount : null;

	if (id === null || type === null || !amount) {
		return (null);
	}

	const transfer: BuilderTransferSummary = {
		id,
		type,
		amount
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

	if (isBuilderTokenMetadata(value.tokenMetadata)) {
		transfer.tokenMetadata = value.tokenMetadata;
	} else if (typeof value.tokenMetadata === 'undefined' || value.tokenMetadata === null) {
		transfer.tokenMetadata = null;
	}

	return (transfer);
};
const parseBuilderTransfers = (value: unknown): BuilderTransferSummary[] => {
	if (!Array.isArray(value)) {
		return ([]);
	}

	return (value
		.map(parseBuilderTransfer)
		.filter((entry): entry is BuilderTransferSummary => entry !== null)
		.sort((a, b) => a.id - b.id));
};

const parseBuilderNetworkFee = (value: unknown): BuilderNetworkFeeSummary | null => {
	if (!isObject(value)) {
		return (null);
	}

	const amount = typeof value.amount === 'string' ? value.amount : null;
	if (!amount) {
		return (null);
	}

	const formatted = typeof value.formatted === 'string' ? value.formatted : amount;
	const token = typeof value.token === 'string' ? value.token : null;
	const decimalPlaces = typeof value.decimalPlaces === 'number' ? value.decimalPlaces : 0;
	const fieldType = 'decimalPlaces';

	const ticker = typeof value.ticker === 'string' ? value.ticker : '';

	return ({
		amount,
		formatted,
		token,
		decimalPlaces,
		fieldType,
		ticker
	});
};

const isBuilderWarningCode = (value: unknown): value is BuilderSummaryWarning['code'] =>
	typeof value === 'string' && BUILDER_WARNING_CODES.some((c) => c === value);

const parseBuilderWarnings = (value: unknown): BuilderSummaryWarning[] => {
	if (!Array.isArray(value)) {
		return ([]);
	}

	return (value
		.map((entry) => {
			if (!isObject(entry)) {
				return (null);
			}

			const code = isBuilderWarningCode(entry.code) ? entry.code : null;
			const message = typeof entry.message === 'string' ? entry.message : null;

			if (!code || !message) {
				return (null);
			}

			const warning: BuilderSummaryWarning = { code, message };
			if (typeof entry.token === 'string') {
				warning.token = entry.token;
			}
			return (warning);
		})
		.filter((entry): entry is BuilderSummaryWarning => entry !== null));
};

const parseTransactionOperation = (value: unknown): KeetaTransactionOperation | null => {
	if (!isObject(value) || typeof value.type !== 'string') {
		return (null);
	}

	const operation: KeetaTransactionOperation = { type: value.type };

	if (typeof value.tokenAccount === 'string') {
		operation.tokenAddress = value.tokenAccount;
	}

	if (typeof value.amount === 'string') {
		operation.amount = value.amount;
	}

	if (isObject(value.info) && !Array.isArray(value.info)) {
		operation.info = value.info;
	}

	return (operation);
};

const parseTransactionRisk = (value: unknown): TransactionRiskAssessment | null => {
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
		return ({ level, message });
	}

	return (null);
};

const parseTransaction = (value: unknown): KeetaTransaction | null => {
	if (!isObject(value)) {
		return (null);
	}

	const to = typeof value.to === 'string' ? value.to : null;
	const amount = typeof value.amount === 'string' ? value.amount : null;

	if (!to || !amount) {
		return (null);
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

	const rawOperations = value.operations;
	if (Array.isArray(rawOperations)) {
		const operations = rawOperations
			.map(parseTransactionOperation)
			.filter((operation): operation is KeetaTransactionOperation => operation !== null);

		if (operations.length > 0) {
			transaction.operations = operations;
		}
	}

	return (transaction);
};

const parseCreateTokenRequest = (
	value: { [key: string]: unknown },
	common: {
		id: string;
		origin: string;
		createdAt: number;
		pageUrl: string | null;
	}
): PendingCreateTokenRequest | null => {
	const name = typeof value.name === 'string' && value.name.trim().length > 0 ? value.name : null;
	const ticker = typeof value.ticker === 'string' ? value.ticker : '';
	const decimalsValue = value.decimalPlaces;
	const decimalPlacesResult = Schema.decodeUnknownEither(DecimalPlacesSchema)(decimalsValue);
	const hasDecimalPlaces = Object.prototype.hasOwnProperty.call(value, 'decimalPlaces');
	const decimalPlaces = Either.isRight(decimalPlacesResult) ? decimalPlacesResult.right : DEFAULT_DECIMAL_PLACES;

	const initialSupply = typeof value.initialSupply === 'string'
		? value.initialSupply
		: typeof value.initialSupply === 'number'
			? value.initialSupply.toString()
			: null;

	const accessMode = typeof value.accessMode === 'string' ? value.accessMode : 'public';

	if (!name || !initialSupply || (Either.isLeft(decimalPlacesResult) && hasDecimalPlaces)) {
		return (null);
	}

	return ({
		...common,
		requestType: 'createToken',
		name,
		ticker,
		decimalPlaces,
		initialSupply,
		accessMode
	});
};

const parseSendTokensRequest = (
	value: { [key: string]: unknown },
	common: {
		id: string;
		origin: string;
		createdAt: number;
		pageUrl: string | null;
	}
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
		return (null);
	}

	return ({
		...common,
		requestType: 'sendTokens',
		recipient,
		amount,
		token
	});
};

const parseReceiveTokensRequest = (
	value: { [key: string]: unknown },
	common: {
		id: string;
		origin: string;
		createdAt: number;
		pageUrl: string | null;
	}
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
		return (null);
	}

	return ({
		...common,
		requestType: 'receiveTokens',
		sender,
		amount,
		token
	});
};

const parseModifyTokenSupplyRequest = (
	value: { [key: string]: unknown },
	common: {
		id: string;
		origin: string;
		createdAt: number;
		pageUrl: string | null;
	}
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
		return (null);
	}

	return ({
		...common,
		requestType: 'modifyTokenSupply',
		tokenAddress,
		amount,
		operation
	});
};

const parseModifyTokenBalanceRequest = (
	value: { [key: string]: unknown },
	common: {
		id: string;
		origin: string;
		createdAt: number;
		pageUrl: string | null;
	}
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
		return (null);
	}

	return ({
		...common,
		requestType: 'modifyTokenBalance',
		account,
		amount,
		tokenAddress
	});
};

const parseUpdatePermissionsRequest = (
	value: { [key: string]: unknown },
	common: {
		id: string;
		origin: string;
		createdAt: number;
		pageUrl: string | null;
	}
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
		return (null);
	}

	return ({
		...common,
		requestType: 'updatePermissions',
		account,
		permissions,
		...(target ? { target } : {})
	});
};

const parseSetInfoRequest = (
	value: { [key: string]: unknown },
	common: {
		id: string;
		origin: string;
		createdAt: number;
		pageUrl: string | null;
	}
): PendingSetInfoRequest | null => {
	const infoValue = value.info;
	const account = typeof value.account === 'string' && value.account.trim().length > 0
		? value.account
		: null;

	if (!account || !isObject(infoValue)) {
		return (null);
	}

	return ({
		...common,
		requestType: 'setInfo',
		info: infoValue,
		account
	});
};

const parseCreateStorageAccountRequest = (
	value: { [key: string]: unknown },
	common: {
		id: string;
		origin: string;
		createdAt: number;
		pageUrl: string | null;
	}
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
		return (null);
	}

	return ({
		...common,
		requestType: 'createStorageAccount',
		name,
		description,
		metadata,
		permissions
	});
};

const parseSwitchNetworkRequest = (
	value: { [key: string]: unknown },
	common: {
		id: string;
		origin: string;
		createdAt: number;
		pageUrl: string | null;
	}
): PendingSwitchNetworkRequest | null => {
	const network = value.network;
	const chainId = typeof value.chainId === 'string' ? value.chainId : null;

	if ((network === 'test' || network === 'main') && chainId) {
		return ({
			...common,
			requestType: 'switchNetwork',
			network,
			chainId
		});
	}

	return (null);
};

interface BuilderPublishSummary {
	hasSendOperations?: unknown;
	hasReceiveOperations?: unknown;
	totalOperations?: unknown;
	sendOperations?: unknown;
	receiveOperations?: unknown;
	otherOperations?: unknown;
	transfers?: unknown;
	networkFee?: unknown;
	warnings?: unknown;
}

interface OperationRecord {
	[key: string]: unknown;
	type: string;
	to?: string;
	amount?: string;
	token?: string;
}

const isBuilderPublishSummary = (v: unknown): v is BuilderPublishSummary =>
	isObject(v);

const parseBuilderPublishRequest = (
	value: { [key: string]: unknown },
	common: {
		id: string;
		origin: string;
		createdAt: number;
		pageUrl: string | null;
	}
): PendingBuilderPublishRequest | null => {
	const operations = Array.isArray(value.operations) ? value.operations : [];
	const summarySource = isBuilderPublishSummary(value.summary) ? value.summary : null;

	if (!summarySource) {
		return (null);
	}

	return ({
		...common,
		requestType: 'builderPublish',
		operations: operations.map((op: unknown) => {
			if (!isObject(op)) { return (null); }
			const result: OperationRecord = {
				type: typeof op.type === 'string' ? op.type : ''
			};
			if (typeof op.tokenAddress === 'string') {
				result.tokenAddress = op.tokenAddress;
			}
			if (typeof op.amount === 'string') {
				result.amount = op.amount;
			}
			if ('info' in op) {
				result.info = op.info;
			}
			return (result);
		}).filter((item): item is OperationRecord => item !== null),
		summary: {
			hasSendOperations: Boolean(summarySource.hasSendOperations),
			hasReceiveOperations: Boolean(summarySource.hasReceiveOperations),
			totalOperations: typeof summarySource.totalOperations === 'number' ? summarySource.totalOperations : 0,
			sendOperations: Array.isArray(summarySource.sendOperations) ? summarySource.sendOperations.map((op: unknown) => {
				if (!isObject(op)) { return (null); }
				const result: { to: string; amount: string; token?: string; tokenMetadata?: BuilderTokenMetadata | null } = {
					to: typeof op.to === 'string' ? op.to : '',
					amount: typeof op.amount === 'string' ? op.amount : ''
				};
				if (typeof op.token === 'string') {
					result.token = op.token;
				}
				if (isBuilderTokenMetadata(op.tokenMetadata)) {
					result.tokenMetadata = op.tokenMetadata;
				} else if (op.tokenMetadata === null) {
					result.tokenMetadata = null;
				}
				return (result);
			}).filter((item): item is { to: string; amount: string; token?: string; tokenMetadata?: BuilderTokenMetadata | null } => item !== null) : [],
			receiveOperations: Array.isArray(summarySource.receiveOperations) ? summarySource.receiveOperations.map((op: unknown) => {
				if (!isObject(op)) { return (null); }
				const result: { from: string; amount: string; token?: string; tokenMetadata?: BuilderTokenMetadata | null; to?: string } = {
					from: typeof op.from === 'string' ? op.from : '',
					amount: typeof op.amount === 'string' ? op.amount : ''
				};
				if (typeof op.token === 'string') {
					result.token = op.token;
				}
				if (isBuilderTokenMetadata(op.tokenMetadata)) {
					result.tokenMetadata = op.tokenMetadata;
				} else if (op.tokenMetadata === null) {
					result.tokenMetadata = null;
				}
				if (typeof op.to === 'string') {
					result.to = op.to;
				}
				return (result);
			}).filter((item): item is { from: string; amount: string; token?: string; tokenMetadata?: BuilderTokenMetadata | null; to?: string } => item !== null) : [],
			otherOperations: Array.isArray(summarySource.otherOperations) ? summarySource.otherOperations.map((op: unknown) => {
				if (!isObject(op)) { return (null); }
				const result: { [key: string]: unknown; type: string; description: string } = {
					type: typeof op.type === 'string' ? op.type : '',
					description: typeof op.description === 'string' ? op.description : ''
				};
				return (result);
			}).filter((item): item is { [key: string]: unknown; type: string; description: string } => item !== null) : [],
			transfers: parseBuilderTransfers(summarySource.transfers),
			networkFee: parseBuilderNetworkFee(summarySource.networkFee),
			warnings: parseBuilderWarnings(summarySource.warnings)
		}
	});
};

const parsePendingRequest = (value: unknown): PendingDappRequest | null => {
	const baseResult = Schema.decodeUnknownEither(PendingRequestBaseSchema)(value);
	if (Either.isLeft(baseResult)) {
		secureLogger.warn('[PENDING_REQUESTS] Invalid pending request payload');
		return (null);
	}

	const base = baseResult.right;
	const baseRecord: { [key: string]: unknown } = isObject(value) ? value : {};

	const common = {
		id: base.id,
		origin: base.origin,
		createdAt: base.createdAt,
		pageUrl: typeof base.pageUrl === 'string' ? base.pageUrl : null
	};

	const type = base.requestType;

	if (type === 'transaction') {
		const transaction = parseTransaction(baseRecord.transaction);
		if (!transaction) {
			return (null);
		}
		const risk = parseTransactionRisk(baseRecord.risk);
		return ({
			...common,
			requestType: 'transaction',
			transaction,
			...(risk ? { risk } : {})
		});
	}

	if (type === 'signMessage') {
		const message = typeof baseRecord.message === 'string' ? baseRecord.message : null;
		if (!message) {
			return (null);
		}

		return ({
			...common,
			requestType: 'signMessage',
			message
		});
	}

	if (type === 'signBlock') {
		const message = typeof baseRecord.message === 'string' ? baseRecord.message : null;
		if (!message) {
			return (null);
		}

		const blockData = 'blockData' in baseRecord ? baseRecord.blockData : null;
		if (!blockData) {
			return (null);
		}

		return ({
			...common,
			requestType: 'signBlock',
			message,
			blockData
		} satisfies PendingSignBlockRequest);
	}

	if (type === 'createToken') {
		return (parseCreateTokenRequest(baseRecord, common));
	}

	if (type === 'sendTokens') {
		return (parseSendTokensRequest(baseRecord, common));
	}

	if (type === 'receiveTokens') {
		return (parseReceiveTokensRequest(baseRecord, common));
	}

	if (type === 'modifyTokenSupply') {
		return (parseModifyTokenSupplyRequest(baseRecord, common));
	}

	if (type === 'modifyTokenBalance') {
		return (parseModifyTokenBalanceRequest(baseRecord, common));
	}

	if (type === 'updatePermissions') {
		return (parseUpdatePermissionsRequest(baseRecord, common));
	}

	if (type === 'setInfo') {
		return (parseSetInfoRequest(baseRecord, common));
	}

	if (type === 'createStorageAccount') {
		return (parseCreateStorageAccountRequest(baseRecord, common));
	}

	if (type === 'switchNetwork') {
		return (parseSwitchNetworkRequest(baseRecord, common));
	}

	if (type === 'builderPublish') {
		const result = parseBuilderPublishRequest(baseRecord, common);
		return (result);
	}

	return (null);
}

const normaliseRequests = (requests: unknown[]): PendingDappRequest[] =>
	requests
		.map((entry) => parsePendingRequest(entry))
		.filter((entry): entry is PendingDappRequest => entry !== null)
		.sort((a, b) => a.createdAt - b.createdAt);

export const usePendingRequests = () => {
	const [requests, setRequests] = useState<PendingDappRequest[]>([]);
	const [isLoading, setIsLoading] = useState(false);

	const refresh = useCallback(async () => {
		setIsLoading(true);
		try {
			const response = await sendRuntimeMessage<
				PendingRequestsResponse | ExtensionErrorResponse | undefined
			>({ type: 'keeta:getPendingRequests' });

			if (isErrorResponse(response)) {
				secureLogger.warn('Failed to fetch pending dapp requests');
				setRequests([]);
				return;
			}

			if (isPendingRequestsResponse(response)) {
				const normalized = normaliseRequests(response.requests);
				setRequests(normalized);
				return;
			}

			secureLogger.warn('[PENDING_REQUESTS] Invalid response format');
			setRequests([]);
		} catch (error) {
			if (error instanceof RuntimeMessagingUnavailableError) {
				setRequests([]);
				return;
			}
			secureLogger.warn('Unable to fetch pending dapp requests');
			setRequests([]);
		} finally {
			setIsLoading(false);
		}
	}, []);

	const respond = useCallback(
		async (requestId: string, decision: ApprovalDecision, payload?: unknown): Promise<void> => {
			if (!requestId) {
				throw (new Error('Invalid request identifier'));
			}

			try {
				const response = await sendRuntimeMessage<
					RequestProcessedResponse | ExtensionErrorResponse | undefined
				>({
					type: 'keeta:respondPendingRequest',
					requestId,
					decision,
					payload
				});

				if (isErrorResponse(response)) {
					throw (new Error(response.error.message));
				}

				if (response !== undefined && !isRequestProcessedResponse(response)) {
					secureLogger.warn('Unexpected request response payload');
				}
			} catch (error) {
				if (error instanceof RuntimeMessagingUnavailableError) {
					throw (new Error('Wallet runtime is unavailable'));
				}
				if (error instanceof Error) {
					throw (error);
				}
				throw (new Error('Failed to update request'));
			} finally {
				void refresh();
			}
		},
		[refresh]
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

		return (() => {
			chrome.runtime.onMessage.removeListener(listener);
		});
	}, [refresh]);

	return ({ requests, isLoading, refresh, respond });
};
