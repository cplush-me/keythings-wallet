import { Schema } from 'effect';

const TransactionRiskAssessmentSchema = Schema.Struct({
	level: Schema.Union(Schema.Literal('low'), Schema.Literal('medium'), Schema.Literal('high')),
	message: Schema.String
});

const KeetaTransactionOperationSchema = Schema.Struct({
	type: Schema.String.pipe(Schema.minLength(1)),
	tokenAddress: Schema.optional(Schema.String),
	amount: Schema.optional(Schema.String),
	info: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown }))
});

const KeetaTransactionSchema = Schema.Struct({
	to: Schema.String.pipe(Schema.minLength(1)),
	from: Schema.optional(Schema.String),
	amount: Schema.String.pipe(Schema.minLength(1)),
	token: Schema.optional(Schema.String),
	data: Schema.optional(Schema.String),
	gasLimit: Schema.optional(Schema.String),
	nonce: Schema.optional(Schema.String),
	operations: Schema.optional(Schema.Array(KeetaTransactionOperationSchema))
});

const TokenMetadataSchema = Schema.Struct({
	decimalPlaces: Schema.Number,
	fieldType: Schema.optional(Schema.Literal('decimalPlaces')),
	name: Schema.String,
	ticker: Schema.String,
	fullMetadata: Schema.optional(Schema.String),
	metadata: Schema.optional(Schema.NullOr(Schema.String))
});

const BuilderTransferSummarySchema = Schema.Struct({
	id: Schema.Number,
	type: Schema.Union(Schema.Literal('send'), Schema.Literal('receive')),
	amount: Schema.String,
	token: Schema.optional(Schema.String),
	from: Schema.optional(Schema.NullOr(Schema.String)),
	to: Schema.optional(Schema.NullOr(Schema.String)),
	tokenMetadata: Schema.optional(Schema.NullOr(TokenMetadataSchema))
});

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

const BuilderNetworkFeeSummarySchema = Schema.Struct({
	amount: Schema.String,
	formatted: Schema.String,
	token: Schema.NullOr(Schema.String),
	decimalPlaces: Schema.Number,
	fieldType: Schema.optional(Schema.Literal('decimalPlaces')),
	ticker: Schema.String
});

const BuilderWarningCodeSchema = Schema.Union(
	Schema.Literal('TOKEN_METADATA_MISSING'),
	Schema.Literal('TOKEN_METADATA_MALFORMED'),
	Schema.Literal('UNSUPPORTED_OPERATION'),
	Schema.Literal('FEE_ESTIMATION_FAILED')
);

const BuilderSummaryWarningSchema = Schema.Struct({
	code: BuilderWarningCodeSchema,
	message: Schema.String,
	token: Schema.optional(Schema.String)
});

const BuilderOperationSchema = Schema.Struct({
	type: Schema.String.pipe(Schema.minLength(1)),
	to: Schema.optional(Schema.String),
	amount: Schema.optional(Schema.String),
	token: Schema.optional(Schema.String)
});

const BuilderSendOperationSchema = Schema.Struct({
	to: Schema.String,
	amount: Schema.String,
	token: Schema.optional(Schema.String),
	tokenMetadata: Schema.optional(Schema.NullOr(TokenMetadataSchema))
});

const BuilderReceiveOperationSchema = Schema.Struct({
	from: Schema.String,
	amount: Schema.String,
	token: Schema.optional(Schema.String),
	tokenMetadata: Schema.optional(Schema.NullOr(TokenMetadataSchema)),
	to: Schema.optional(Schema.String)
});

const BuilderOtherOperationSchema = Schema.Struct({
	type: Schema.String,
	description: Schema.String
});

const BuilderPublishSummarySchema = Schema.Struct({
	hasSendOperations: Schema.optional(Schema.Boolean),
	hasReceiveOperations: Schema.optional(Schema.Boolean),
	totalOperations: Schema.optional(Schema.Number),
	sendOperations: Schema.optional(Schema.Array(BuilderSendOperationSchema)),
	receiveOperations: Schema.optional(Schema.Array(BuilderReceiveOperationSchema)),
	otherOperations: Schema.optional(Schema.Array(BuilderOtherOperationSchema)),
	transfers: Schema.optional(Schema.Array(BuilderTransferSummarySchema)),
	networkFee: Schema.optional(Schema.NullOr(BuilderNetworkFeeSummarySchema)),
	warnings: Schema.optional(Schema.Array(BuilderSummaryWarningSchema))
});

export const PendingRequestBaseSchema = Schema.Struct({
	id: Schema.String.pipe(Schema.minLength(1)),
	origin: Schema.String.pipe(Schema.minLength(1)),
	pageUrl: Schema.optional(Schema.NullOr(Schema.String)),
	createdAt: Schema.Number,
	requestType: Schema.String
});

const PendingTransactionRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('transaction'),
		transaction: KeetaTransactionSchema,
		risk: Schema.optional(Schema.NullOr(TransactionRiskAssessmentSchema))
	})
);

const PendingSignMessageRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('signMessage'),
		message: Schema.String
	})
);

const PendingSendTokensRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('sendTokens'),
		recipient: Schema.String,
		amount: Schema.String,
		token: Schema.String
	})
);

const PendingReceiveTokensRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('receiveTokens'),
		sender: Schema.String,
		amount: Schema.String,
		token: Schema.String
	})
);

const PendingCreateTokenRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('createToken'),
		name: Schema.String,
		ticker: Schema.String,
		decimalPlaces: Schema.Number,
		initialSupply: Schema.String,
		accessMode: Schema.String
	})
);

const PendingModifyTokenSupplyRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('modifyTokenSupply'),
		tokenAddress: Schema.String,
		amount: Schema.String,
		operation: Schema.String
	})
);

const PendingModifyTokenBalanceRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('modifyTokenBalance'),
		account: Schema.String,
		amount: Schema.String,
		tokenAddress: Schema.String
	})
);

const PendingUpdatePermissionsRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('updatePermissions'),
		account: Schema.String,
		permissions: Schema.Array(Schema.String),
		target: Schema.optional(Schema.String)
	})
);

const PendingSetInfoRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('setInfo'),
		info: Schema.Record({ key: Schema.String, value: Schema.Unknown }),
		account: Schema.String
	})
);

const PendingCreateStorageAccountRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('createStorageAccount'),
		name: Schema.String,
		description: Schema.String,
		metadata: Schema.String,
		permissions: Schema.Array(Schema.String)
	})
);

const PendingSwitchNetworkRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('switchNetwork'),
		network: Schema.Union(Schema.Literal('test'), Schema.Literal('main')),
		chainId: Schema.String
	})
);

const PendingBuilderPublishRequestSchema = Schema.extend(
	PendingRequestBaseSchema,
	Schema.Struct({
		requestType: Schema.Literal('builderPublish'),
		operations: Schema.Array(BuilderOperationSchema),
		summary: BuilderPublishSummarySchema
	})
);

export const PendingDappRequestSchema = Schema.Union(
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
);

export type PendingDappRequest = Schema.Schema.Type<typeof PendingDappRequestSchema>;
