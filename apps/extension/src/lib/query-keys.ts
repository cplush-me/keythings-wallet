export type QueryNetwork = 'test' | 'main';

type OptionalNetwork = QueryNetwork | null | undefined;
type OptionalString = string | null | undefined;

const rootKey = ['keythings'] as const;

const normalizeStringPart = (value: OptionalString): string => {
	if (typeof value !== 'string') {
		return('unknown');
	}

	const trimmed = value.trim();
	return(trimmed ? trimmed.toLowerCase() : 'unknown');
};

const normalizeNetworkPart = (value: OptionalNetwork): QueryNetwork | 'unknown' =>
	value === 'test' || value === 'main' ? value : 'unknown';

export const queryKeyScopes = {
	root: rootKey,
	network: (network: OptionalNetwork) =>
		([ ...rootKey, 'network', normalizeNetworkPart(network) ] as const),
	account: (accountAddress: OptionalString) =>
		([ ...rootKey, 'account', normalizeStringPart(accountAddress) ] as const),
	origin: (origin: OptionalString) =>
		([ ...rootKey, 'origin', normalizeStringPart(origin) ] as const),
	accountNetwork: (params: { network: OptionalNetwork; accountAddress: OptionalString }) =>
		([
			...rootKey,
			'accountNetwork',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		] as const),
	accountNetworkOrigin: (params: { network: OptionalNetwork; accountAddress: OptionalString; origin: OptionalString }) =>
		([
			...rootKey,
			'accountNetworkOrigin',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress),
			normalizeStringPart(params.origin)
		] as const)
};

export const queryKeys = {
	root: rootKey,
	userSession: () =>
		([ ...rootKey, 'userSession' ] as const),
	networkFeeSummary: (network: OptionalNetwork) =>
		([ ...rootKey, 'networkFeeSummary', normalizeNetworkPart(network) ] as const),
	tokenBalances: (params: { network: OptionalNetwork; accountAddress: OptionalString }) =>
		([
			...rootKey,
			'tokenBalances',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		] as const),
	tokenBalance: (params: { network: OptionalNetwork; accountAddress: OptionalString; tokenAddress: OptionalString }) =>
		([
			...rootKey,
			'tokenBalance',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress),
			normalizeStringPart(params.tokenAddress)
		] as const),
	tokenMetadata: (params: { network: OptionalNetwork; accountAddress: OptionalString }) =>
		([
			...rootKey,
			'tokenMetadata',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		] as const),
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
	}) =>
		([
			...rootKey,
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
		] as const),
	storageAccounts: (params: { network: OptionalNetwork; accountAddress: OptionalString }) =>
		([
			...rootKey,
			'storageAccounts',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		] as const),
	historyTimeline: (params: {
		network: OptionalNetwork;
		accountAddress: OptionalString;
		tokenAddress?: OptionalString;
		limit?: number;
	}) =>
		([
			...rootKey,
			'historyTimeline',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress),
			normalizeStringPart(params.tokenAddress ?? null),
			...(typeof params.limit === 'number' ? [params.limit] : [])
		] as const),
	historyUnseen: (params: { network: OptionalNetwork; accountAddress: OptionalString }) =>
		([
			...rootKey,
			'historyUnseen',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress)
		] as const),
	storageHistory: (params: { network: OptionalNetwork; storageAddress: OptionalString; limit?: number }) =>
		([
			...rootKey,
			'storageHistory',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.storageAddress),
			...(typeof params.limit === 'number' ? [params.limit] : [])
		] as const),
	contactProfile: (params: { network: OptionalString; address: OptionalString }) =>
		([
			...rootKey,
			'contactProfile',
			normalizeStringPart(params.network),
			normalizeStringPart(params.address)
		] as const),
	dappSession: (params: { origin: OptionalString; network: OptionalNetwork; accountAddress: OptionalString }) =>
		([
			...rootKey,
			'dappSession',
			normalizeNetworkPart(params.network),
			normalizeStringPart(params.accountAddress),
			normalizeStringPart(params.origin)
		] as const)
};
