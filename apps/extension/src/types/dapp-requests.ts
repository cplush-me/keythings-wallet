import type { KeetaNetworkName, KeetaTransaction, TransactionRiskAssessment } from '~/lib/wallet-provider';
import type { TokenMetadata } from '~/lib/keeta-provider';

export type BuilderTokenMetadata = TokenMetadata & { metadata?: string | null };

export type BuilderTransferSummary = {
	id: number;
	type: 'send' | 'receive';
	amount: string;
	token?: string;
	from?: string | null;
	to?: string | null;
	tokenMetadata?: BuilderTokenMetadata | null;
};

export type BuilderNetworkFeeSummary = {
	amount: string;
	formatted: string;
	token: string | null;
	decimalPlaces: number;
	fieldType: 'decimalPlaces';
	ticker: string;
};

export type BuilderSummaryWarning = {
	code:
    | 'TOKEN_METADATA_MISSING'
    | 'TOKEN_METADATA_MALFORMED'
    | 'UNSUPPORTED_OPERATION'
    | 'FEE_ESTIMATION_FAILED';
	message: string;
	token?: string;
};

export type DappRequestType =
  | 'transaction'
  | 'signMessage'
  | 'signBlock'
  | 'sendTokens'
  | 'receiveTokens'
  | 'createToken'
  | 'modifyTokenSupply'
  | 'modifyTokenBalance'
  | 'updatePermissions'
  | 'setInfo'
  | 'createStorageAccount'
  | 'switchNetwork'
  | 'builderPublish';

export type PendingTransactionRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'transaction';
	transaction: KeetaTransaction;
	risk?: TransactionRiskAssessment | null;
};

export type PendingSignMessageRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'signMessage';
	message: string;
};

export type PendingSignBlockRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'signBlock';
	message: string;
	blockData: unknown;
	/**
	 * True when `message` is only the leading portion of the block payload. The
	 * approval UI must say so: a user shown a truncated payload with no marker
	 * is being asked to vouch for bytes they were never shown.
	 */
	truncated?: boolean;
};

export type PendingSendTokensRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'sendTokens';
	recipient: string;
	amount: string;
	token: string;
};

export type PendingReceiveTokensRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'receiveTokens';
	sender: string;
	amount: string;
	token: string;
};

export type PendingCreateTokenRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'createToken';
	name: string;
	/** Token ticker - aligned with SDK naming */
	ticker: string;
	decimalPlaces: number;
	initialSupply: string;
	accessMode: string;
};

export type PendingModifyTokenSupplyRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'modifyTokenSupply';
	tokenAddress: string;
	amount: string;
	operation: string;
};

export type PendingModifyTokenBalanceRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'modifyTokenBalance';
	account: string;
	amount: string;
	tokenAddress: string;
};

export type PendingUpdatePermissionsRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'updatePermissions';
	account: string;
	permissions: string[];
	target?: string;
};

export type PendingSetInfoRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'setInfo';
	info: { [key: string]: unknown };
	account: string;
};

export type PendingCreateStorageAccountRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'createStorageAccount';
	name: string;
	description: string;
	metadata: string;
	permissions: string[];
};

export type PendingSwitchNetworkRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'switchNetwork';
	network: KeetaNetworkName;
	chainId: string;
};

export type PendingBuilderPublishRequest = {
	id: string;
	origin: string;
	pageUrl: string | null;
	createdAt: number;
	requestType: 'builderPublish';
	operations: {
		type: string;
		to?: string;
		amount?: string;
		token?: string;
		[key: string]: unknown;
	}[];
	summary: {
		hasSendOperations: boolean;
		hasReceiveOperations: boolean;
		totalOperations: number;
		sendOperations: {
			to: string;
			amount: string;
			token?: string;
			tokenMetadata?: BuilderTokenMetadata | null;
		}[];
		receiveOperations: {
			from: string;
			amount: string;
			token?: string;
			tokenMetadata?: BuilderTokenMetadata | null;
			to?: string; // For deposits to storage accounts
		}[];
		otherOperations: {
			type: string;
			description: string;
			[key: string]: unknown;
		}[];
		transfers: BuilderTransferSummary[];
		networkFee: BuilderNetworkFeeSummary | null;
		warnings: BuilderSummaryWarning[];
	};
};

export type PendingDappRequest =
  | PendingTransactionRequest
  | PendingSignMessageRequest
  | PendingSignBlockRequest
  | PendingSendTokensRequest
  | PendingReceiveTokensRequest
  | PendingCreateTokenRequest
  | PendingModifyTokenSupplyRequest
  | PendingModifyTokenBalanceRequest
  | PendingUpdatePermissionsRequest
  | PendingSetInfoRequest
  | PendingCreateStorageAccountRequest
  | PendingSwitchNetworkRequest
  | PendingBuilderPublishRequest;

// Activity API Types
export type ActivityOperationType =
  | 'SEND'
  | 'RECEIVE'
  | 'CREATE_IDENTIFIER'
  | 'SET_REP'
  | 'TOKEN_ADMIN_MODIFY_BALANCE'
  | 'TOKEN_ADMIN_SUPPLY'
  | 'SET_INFO'
  | 'UPDATE_PERMISSIONS'
  | 'UNKNOWN';

export interface ActivityTokenMetadata {
	name?: string;
	ticker?: string;
	decimalPlaces?: number;
}

export interface ActivityRecord {
	id: string;
	block?: string;
	timestamp?: number;
	operationType?: ActivityOperationType;
	type?: unknown;
	from?: string;
	to?: string;
	amount?: string;
	token?: string;
	tokenMetadata?: ActivityTokenMetadata | null;
	voteStaple?: unknown;
	effects?: unknown;
}

export interface ActivityQueryOptions {
	cursor?: string | null;
	depth?: number;
	operationType?: ActivityOperationType;
	startDate?: number;
	endDate?: number;
	includeTokenMetadata?: boolean;
}

export interface ActivityResponse {
	records: ActivityRecord[];
	cursor: string | null;
	hasMore: boolean;
	total: number;
}

