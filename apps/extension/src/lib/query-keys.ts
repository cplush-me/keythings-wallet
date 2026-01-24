export type QueryNetwork = 'test' | 'main';

type OptionalNetwork = QueryNetwork | null | undefined;
type OptionalString = string | null | undefined;
type NetworkPart = QueryNetwork | 'unknown';

// Explicit readonly tuple types for query keys
type RootKey = readonly ['keythings'];
type NetworkKey = readonly ['keythings', 'network', NetworkPart];
type AccountKey = readonly ['keythings', 'account', string];
type OriginKey = readonly ['keythings', 'origin', string];
type AccountNetworkKey = readonly ['keythings', 'accountNetwork', NetworkPart, string];
type AccountNetworkOriginKey = readonly ['keythings', 'accountNetworkOrigin', NetworkPart, string, string];
type UserSessionKey = readonly ['keythings', 'userSession'];
type NetworkFeeSummaryKey = readonly ['keythings', 'networkFeeSummary', NetworkPart];
type TokenBalancesKey = readonly ['keythings', 'tokenBalances', NetworkPart, string];
type TokenBalanceKey = readonly ['keythings', 'tokenBalance', NetworkPart, string, string];
type TokenMetadataKey = readonly ['keythings', 'tokenMetadata', NetworkPart, string];
type OperationFeeQuoteKey = readonly ['keythings', 'operationFeeQuote', NetworkPart, string, string, string, string, string, string, string, string, string];
type StorageAccountsKey = readonly ['keythings', 'storageAccounts', NetworkPart, string];
type HistoryTimelineKey = readonly ['keythings', 'historyTimeline', NetworkPart, string, string, ...number[]];
type HistoryUnseenKey = readonly ['keythings', 'historyUnseen', NetworkPart, string];
type StorageHistoryKey = readonly ['keythings', 'storageHistory', NetworkPart, string, ...number[]];
type ContactProfileKey = readonly ['keythings', 'contactProfile', string, string];
type DappSessionKey = readonly ['keythings', 'dappSession', NetworkPart, string, string];

const rootKey: RootKey = ['keythings'];

const normalizeStringPart = (value: OptionalString): string => {
	if (typeof value !== 'string') {
		return ('unknown');
	}

	const trimmed = value.trim();
	return (trimmed ? trimmed.toLowerCase() : 'unknown');
};

const normalizeNetworkPart = (value: OptionalNetwork): NetworkPart =>
	value === 'test' || value === 'main' ? value : 'unknown';

export const queryKeyScopes = {
	root: rootKey,
	network: (network: OptionalNetwork): NetworkKey =>
		(['keythings', 'network', normalizeNetworkPart(network)]),
	account: (accountAddress: OptionalString): AccountKey =>
		(['keythings', 'account', normalizeStringPart(accountAddress)]),
	origin: (origin: OptionalString): OriginKey =>
		(['keythings', 'origin', normalizeStringPart(origin)]),
	accountNetwork: (params: { network: OptionalNetwork; accountAddress: OptionalString }): AccountNetworkKey =>
		([
			'keythings',
			'accountNetwork',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		]),
	accountNetworkOrigin: (params: { network: OptionalNetwork; accountAddress: OptionalString; origin: OptionalString }): AccountNetworkOriginKey =>
		([
			'keythings',
			'accountNetworkOrigin',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress),
			normalizeStringPart(params.origin)
		])
};

export const queryKeys = {
	root: rootKey,
	userSession: (): UserSessionKey =>
		(['keythings', 'userSession']),
	networkFeeSummary: (network: OptionalNetwork): NetworkFeeSummaryKey =>
		(['keythings', 'networkFeeSummary', normalizeNetworkPart(network)]),
	tokenBalances: (params: { network: OptionalNetwork; accountAddress: OptionalString }): TokenBalancesKey =>
		([
			'keythings',
			'tokenBalances',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		]),
	tokenBalance: (params: { network: OptionalNetwork; accountAddress: OptionalString; tokenAddress: OptionalString }): TokenBalanceKey =>
		([
			'keythings',
			'tokenBalance',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress),
			normalizeStringPart(params.tokenAddress)
		]),
	tokenMetadata: (params: { network: OptionalNetwork; accountAddress: OptionalString }): TokenMetadataKey =>
		([
			'keythings',
			'tokenMetadata',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		]),
	operationFeeQuote: (params: {
		network: OptionalNetwork;
		accountAddress: OptionalString;
		operation: OptionalString;
		tokenAddress?: OptionalString;
		amount?: OptionalString;
		recipient?: OptionalString;
		accessMode?: OptionalString;
		targetAccount?: OptionalString;
		permissionsKey?: OptionalString;
		adjustMethod?: OptionalString;
	}): OperationFeeQuoteKey =>
		([
			'keythings',
			'operationFeeQuote',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress),
			normalizeStringPart(params.operation),
			normalizeStringPart(params.tokenAddress ?? null),
			normalizeStringPart(params.amount ?? null),
			normalizeStringPart(params.recipient ?? null),
			normalizeStringPart(params.accessMode ?? null),
			normalizeStringPart(params.targetAccount ?? null),
			normalizeStringPart(params.permissionsKey ?? null),
			normalizeStringPart(params.adjustMethod ?? null)
		]),
	storageAccounts: (params: { network: OptionalNetwork; accountAddress: OptionalString }): StorageAccountsKey =>
		([
			'keythings',
			'storageAccounts',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		]),
	historyTimeline: (params: {
		network: OptionalNetwork;
		accountAddress: OptionalString;
		tokenAddress?: OptionalString;
		limit?: number;
	}): HistoryTimelineKey =>
		([
			'keythings',
			'historyTimeline',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress),
			normalizeStringPart(params.tokenAddress ?? null),
			...(typeof params.limit === 'number' ? [params.limit] : [])
		]),
	historyUnseen: (params: { network: OptionalNetwork; accountAddress: OptionalString }): HistoryUnseenKey =>
		([
			'keythings',
			'historyUnseen',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		]),
	storageHistory: (params: { network: OptionalNetwork; storageAddress: OptionalString; limit?: number }): StorageHistoryKey =>
		([
			'keythings',
			'storageHistory',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.storageAddress),
			...(typeof params.limit === 'number' ? [params.limit] : [])
		]),
	contactProfile: (params: { network: OptionalString; address: OptionalString }): ContactProfileKey =>
		([
			'keythings',
			'contactProfile',
			normalizeStringPart(params.network),
			normalizeStringPart(params.address)
		]),
	dappSession: (params: { origin: OptionalString; network: OptionalNetwork; accountAddress: OptionalString }): DappSessionKey =>
		([
			'keythings',
			'dappSession',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress),
			normalizeStringPart(params.origin)
		]),
	swapTradeableTokens: (params: { network: OptionalNetwork; resolverAddress: OptionalString; fromTokens: string[] }): readonly ['keythings', 'swapTradeableTokens', NetworkPart, string, string] =>
		([
			'keythings',
			'swapTradeableTokens',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.resolverAddress),
			params.fromTokens.sort().join(',')
		]),
	resolverTokens: (params: { network: OptionalNetwork }): readonly ['keythings', 'resolverTokens', NetworkPart] =>
		(['keythings', 'resolverTokens', normalizeNetworkPart(params.network)]),
	resolvers: (params: { network: OptionalNetwork }): readonly ['keythings', 'resolvers', NetworkPart] =>
		(['keythings', 'resolvers', normalizeNetworkPart(params.network)]),
	walletSettings: (): readonly ['keythings', 'walletSettings'] =>
		(['keythings', 'walletSettings']),
	possibleConversions: (params: { network: OptionalNetwork; resolverAddress: OptionalString; fromToken: OptionalString }): readonly ['keythings', 'possibleConversions', NetworkPart, string, string] =>
		([
			'keythings',
			'possibleConversions',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.resolverAddress),
			normalizeStringPart(params.fromToken)
		]),
	swapEstimate: (params: { network: OptionalNetwork; resolverAddress: OptionalString; fromToken: OptionalString; toToken: OptionalString; amount: OptionalString }): readonly ['keythings', 'swapEstimate', NetworkPart, string, string, string, string] =>
		([
			'keythings',
			'swapEstimate',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.resolverAddress),
			normalizeStringPart(params.fromToken),
			normalizeStringPart(params.toToken),
			normalizeStringPart(params.amount)
		]),
	createdTokens: (params: { network: OptionalNetwork; accountAddress: OptionalString }): readonly ['keythings', 'createdTokens', NetworkPart, string] =>
		([
			'keythings',
			'createdTokens',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		]),
	profile: (params: { accountAddress: OptionalString; network: OptionalNetwork }): readonly ['keythings', 'profile', NetworkPart, string] =>
		([
			'keythings',
			'profile',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		])
};
