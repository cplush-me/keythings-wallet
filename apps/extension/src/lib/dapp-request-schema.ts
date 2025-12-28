import { z } from '~/lib/zod-config';

const TransactionRiskAssessmentSchema = z.object({
	level: z.enum(['low', 'medium', 'high']),
	message: z.string()
}).loose();

const KeetaTransactionOperationSchema = z.object({
	type: z.string().min(1),
	tokenAddress: z.string().optional(),
	amount: z.string().optional(),
	info: z.record(z.string(), z.unknown()).optional()
}).loose();

const KeetaTransactionSchema = z.object({
	to: z.string().min(1),
	from: z.string().optional(),
	amount: z.string().min(1),
	token: z.string().optional(),
	data: z.string().optional(),
	gasLimit: z.string().optional(),
	nonce: z.string().optional(),
	operations: z.array(KeetaTransactionOperationSchema).optional()
}).loose();

const TokenMetadataSchema = z.object({
	decimalPlaces: z.number(),
	fieldType: z.literal('decimalPlaces').default('decimalPlaces'),
	name: z.string(),
	ticker: z.string(),
	fullMetadata: z.string().optional(),
	metadata: z.string().nullable().optional()
}).loose();

const BuilderTransferSummarySchema = z.object({
	id: z.number(),
	type: z.enum(['send', 'receive']),
	amount: z.string(),
	token: z.string().optional(),
	from: z.string().nullable().optional(),
	to: z.string().nullable().optional(),
	tokenMetadata: TokenMetadataSchema.nullable().optional()
}).loose();

const BuilderNetworkFeeSummarySchema = z.object({
	amount: z.string(),
	formatted: z.string(),
	token: z.string().nullable(),
	decimalPlaces: z.number(),
	fieldType: z.literal('decimalPlaces').default('decimalPlaces'),
	ticker: z.string()
}).loose();

const BuilderWarningCodeSchema = z.enum([
	'TOKEN_METADATA_MISSING',
	'TOKEN_METADATA_MALFORMED',
	'UNSUPPORTED_OPERATION',
	'FEE_ESTIMATION_FAILED'
]);

const BuilderSummaryWarningSchema = z.object({
	code: BuilderWarningCodeSchema,
	message: z.string(),
	token: z.string().optional()
}).loose();

const BuilderOperationSchema = z.object({
	type: z.string().min(1),
	to: z.string().optional(),
	amount: z.string().optional(),
	token: z.string().optional()
}).loose();

const BuilderSendOperationSchema = z.object({
	to: z.string(),
	amount: z.string(),
	token: z.string().optional(),
	tokenMetadata: TokenMetadataSchema.nullable().optional()
}).loose();

const BuilderReceiveOperationSchema = z.object({
	from: z.string(),
	amount: z.string(),
	token: z.string().optional(),
	tokenMetadata: TokenMetadataSchema.nullable().optional(),
	to: z.string().optional()
}).loose();

const BuilderOtherOperationSchema = z.object({
	type: z.string(),
	description: z.string()
}).loose();

const BuilderPublishSummarySchema = z.object({
	hasSendOperations: z.boolean().default(false),
	hasReceiveOperations: z.boolean().default(false),
	totalOperations: z.number().default(0),
	sendOperations: z.array(BuilderSendOperationSchema).default([]),
	receiveOperations: z.array(BuilderReceiveOperationSchema).default([]),
	otherOperations: z.array(BuilderOtherOperationSchema).default([]),
	transfers: z.array(BuilderTransferSummarySchema).default([]),
	networkFee: BuilderNetworkFeeSummarySchema.nullable().default(null),
	warnings: z.array(BuilderSummaryWarningSchema).default([])
}).loose();

const PendingRequestBaseSchema = z.object({
	id: z.string().min(1),
	origin: z.string().min(1),
	pageUrl: z.string().nullable().default(null),
	createdAt: z.number(),
	requestType: z.string()
}).loose();

const PendingTransactionRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('transaction'),
	transaction: KeetaTransactionSchema,
	risk: TransactionRiskAssessmentSchema.nullable().optional()
});

const PendingSignMessageRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('signMessage'),
	message: z.string()
});

const PendingSendTokensRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('sendTokens'),
	recipient: z.string(),
	amount: z.string(),
	token: z.string()
});

const PendingReceiveTokensRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('receiveTokens'),
	sender: z.string(),
	amount: z.string(),
	token: z.string()
});

const PendingCreateTokenRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('createToken'),
	name: z.string(),
	ticker: z.string(),
	decimalPlaces: z.number(),
	initialSupply: z.string(),
	accessMode: z.string()
});

const PendingModifyTokenSupplyRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('modifyTokenSupply'),
	tokenAddress: z.string(),
	amount: z.string(),
	operation: z.string()
});

const PendingModifyTokenBalanceRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('modifyTokenBalance'),
	account: z.string(),
	amount: z.string(),
	tokenAddress: z.string()
});

const PendingUpdatePermissionsRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('updatePermissions'),
	account: z.string(),
	permissions: z.array(z.string()),
	target: z.string().optional()
});

const PendingSetInfoRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('setInfo'),
	info: z.record(z.string(), z.unknown()),
	account: z.string()
});

const PendingCreateStorageAccountRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('createStorageAccount'),
	name: z.string(),
	description: z.string(),
	metadata: z.string(),
	permissions: z.array(z.string())
});

const PendingSwitchNetworkRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('switchNetwork'),
	network: z.enum(['test', 'main']),
	chainId: z.string()
});

const PendingBuilderPublishRequestSchema = PendingRequestBaseSchema.extend({
	requestType: z.literal('builderPublish'),
	operations: z.array(BuilderOperationSchema),
	summary: BuilderPublishSummarySchema
});

export const PendingDappRequestSchema = z.union([
	PendingTransactionRequestSchema,
	PendingSignMessageRequestSchema,
	PendingSendTokensRequestSchema,
	PendingReceiveTokensRequestSchema,
	PendingCreateTokenRequestSchema,
	PendingModifyTokenSupplyRequestSchema,
	PendingModifyTokenBalanceRequestSchema,
	PendingUpdatePermissionsRequestSchema,
	PendingSetInfoRequestSchema,
	PendingCreateStorageAccountRequestSchema,
	PendingSwitchNetworkRequestSchema,
	PendingBuilderPublishRequestSchema
]);
