import { Effect, Data } from 'effect';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { UserClient } from '~/lib/platform/keetanet-client';
import type { SessionControllerService } from '../../session-controller-effect';
import { getSessionStateEffect, sessionControllerLayer } from '../../session-controller-effect';
import { runBackgroundEffect } from '../../effect-runtime';
import { userClientRegistry } from '../../user-client-registry';

export class QueryExpandedError extends Data.TaggedError('QueryExpandedError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

interface NormalizedBalance {
	token: string | null;
	balance: string;
	decimalPlaces: number;
	metadata: string | null;
	name?: string;
	ticker?: string;
}

interface TokenBalance {
	token: string | null;
	balance: string;
	metadata?: string;
}

interface AccountStateResult {
	account: string;
	info: unknown;
	metadata: unknown;
	balances: Array<{
		token: string | null;
		balance: string;
		decimalPlaces: number | null;
		metadata: string | null;
	}>;
	raw: unknown;
}

interface AccountInfoResult {
	type: string;
	owner: string | null;
	signers: string[];
	name: string | null;
	description: string | null;
	metadata: string | null;
	supply: string | null;
	representative: string | null;
}

interface NetworkInfoResult {
	name: string;
	chainId: string;
	displayName: string;
	rpcUrl: string;
}

interface BaseTokenResult {
	address: string | null;
	metadata?: string;
	decimalPlaces?: number;
	ticker?: string;
	name?: string;
}

interface StorageAccountEntry {
	principal: string | null;
	entity: string | null;
	target: string | null;
	permissions: string[];
}

interface HistoryResult {
	error: string;
}

const isObject = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const normalizeAccountPublicKey = (value: { publicKeyString?: string }): string | null => {
	const pk = value.publicKeyString?.trim();
	if (pk && /^[a-z2-7]+$/.test(pk)) {
		return (pk);
	}
	return (null);
};

const toTokenAddressString = (value: unknown): string | null => {
	if (!value) {
		return (null);
	}

	if (typeof value === 'string') {
		const trimmed = value.trim();
		if (/^[a-z2-7]+$/.test(trimmed)) {
			return (trimmed);
		}
		return (null);
	}

	if (isObject(value)) {
		const pk = Reflect.get(value, 'publicKeyString');
		if (typeof pk === 'string') {
			const trimmed = pk.trim();
			if (/^[a-z2-7]+$/.test(trimmed)) {
				return (trimmed);
			}
		}

		const toStringFn = Reflect.get(value, 'toString');
		if (typeof toStringFn === 'function') {
			try {
				const result = toStringFn.call(value);
				if (typeof result === 'string' && result.trim() && result !== '[object Object]') {
					const trimmed = result.trim();
					if (/^[a-z2-7]+$/.test(trimmed)) {
						return (trimmed);
					}
				}
			} catch {
				return (null);
			}
		}
	}

	return (null);
};

const normaliseBigIntString = (value: unknown): string => {
	if (typeof value === 'bigint') {
		return (value.toString());
	}
	if (typeof value === 'string') {
		return (value);
	}
	if (typeof value === 'number') {
		return (String(value));
	}
	return ('0');
};

const extractDecimalsAndFieldTypeFromMetadata = (metadata: string | undefined): { decimalPlaces: number; fieldType: 'decimalPlaces' } => {
	if (typeof metadata === 'string' && metadata.length > 0) {
		try {
			const parsed = JSON.parse(metadata);
			if (parsed && typeof parsed === 'object') {
				const decimalPlacesRaw = (parsed as Record<string, unknown>).decimalPlaces;
				if (typeof decimalPlacesRaw === 'number' && decimalPlacesRaw > 0) {
					return ({ decimalPlaces: decimalPlacesRaw, fieldType: 'decimalPlaces' });
				}
			}
		} catch {
			return ({ decimalPlaces: 9, fieldType: 'decimalPlaces' });
		}
	}
	return ({ decimalPlaces: 9, fieldType: 'decimalPlaces' });
};

const normalizePermissionsFlags = (permissions: unknown): string[] => {
	const result: string[] = [];
	if (isObject(permissions)) {
		const flags = Reflect.get(permissions, 'base');
		const flagsObj = isObject(flags) ? Reflect.get(flags, 'flags') : undefined;
		if (Array.isArray(flagsObj)) {
			for (const flag of flagsObj) {
				if (typeof flag === 'string') {
					result.push(flag);
				}
			}
		}
	}
	return (result);
};

const getErrorMessage = (error: unknown): string => {
	if (error instanceof Error) {
		return (error.message);
	}
	if (typeof error === 'string') {
		return (error);
	}
	return ('Unknown error');
};

// ============================================================================
// Query Handler Effects - Pure Effect definitions
// ============================================================================

const getUserClientEffect = (): Effect.Effect<{
	client: UserClient;
	account: UserClient['account'];
	accountAddress: string;
}, QueryExpandedError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();

		if (!state.session || state.session.isLocked) {
			return (yield* Effect.fail(new QueryExpandedError({
				operation: 'getUserClient',
				message: 'Wallet is locked'
			})));
		}

		const context = yield* Effect.tryPromise({
			try: () => userClientRegistry.getActiveClient(),
			catch: (error) => new QueryExpandedError({
				operation: 'getUserClient',
				message: getErrorMessage(error),
				cause: error
			})
		});

		return ({
			client: context.client,
			account: context.account,
			accountAddress: context.accountAddress
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof QueryExpandedError
				? error
				: new QueryExpandedError({
					operation: 'getUserClient',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

// 4.4.1 Balance Queries

const getBalanceEffect = (address: string): Effect.Effect<string, QueryExpandedError, SessionControllerService> =>
	Effect.gen(function* () {
		const { client } = yield* getUserClientEffect();

		const token = toTokenAddressString(address) ?? toTokenAddressString(client.baseToken);
		if (!token) {
			return ('0');
		}

		const balance = yield* Effect.tryPromise({
			try: () => client.balance(token),
			catch: (error) => new QueryExpandedError({
				operation: 'getBalance',
				message: getErrorMessage(error),
				cause: error
			})
		});

		return (balance.toString());
	}).pipe(
		Effect.mapError((error) =>
			error instanceof QueryExpandedError
				? error
				: new QueryExpandedError({
					operation: 'getBalance',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

const getNormalizedBalancesEffect = (): Effect.Effect<NormalizedBalance[], QueryExpandedError, SessionControllerService> =>
	Effect.gen(function* () {
		const { client } = yield* getUserClientEffect();

		const raw = yield* Effect.tryPromise({
			try: () => client.allBalances(),
			catch: (error) => new QueryExpandedError({
				operation: 'getNormalizedBalances',
				message: getErrorMessage(error),
				cause: error
			})
		});

		const results: NormalizedBalance[] = [];

		for (const entry of raw) {
			if (!isObject(entry)) {
				continue;
			}

			const token = Reflect.get(entry, 'token');
			const balance = Reflect.get(entry, 'balance');
			const tokenAddress = toTokenAddressString(token) ?? '';
			const balanceStr = normaliseBigIntString(balance);
			let metadata: string | undefined;

			if (tokenAddress) {
				try {
					const tokenAccountRef = KeetaNet.lib.Account.fromPublicKeyString(tokenAddress);
					const tokenState = yield* Effect.tryPromise({
						try: () => client.state({ account: tokenAccountRef }),
						catch: () => null
					});
					metadata = tokenState?.info?.metadata;
				} catch {
					metadata = undefined;
				}
			}

			const { decimalPlaces } = extractDecimalsAndFieldTypeFromMetadata(metadata);
			let infoName: string | undefined;
			let infoTicker: string | undefined;

			if (tokenAddress) {
				try {
					const tokenAccountRef = KeetaNet.lib.Account.fromPublicKeyString(tokenAddress);
					const tokenState = yield* Effect.tryPromise({
						try: () => client.state({ account: tokenAccountRef }),
						catch: () => null
					});
					if (tokenState) {
						infoName = tokenState.info?.name;
						const infoRecord = tokenState.info as unknown as Record<string, unknown>;
						infoTicker = typeof infoRecord.ticker === 'string' ? infoRecord.ticker : undefined;
					}
				} catch {
					infoName = undefined;
					infoTicker = undefined;
				}
			}

			results.push({
				token: tokenAddress,
				balance: balanceStr,
				decimalPlaces,
				metadata: metadata ?? null,
				name: infoName,
				ticker: infoTicker
			});
		}

		return (results);
	}).pipe(
		Effect.mapError((error) =>
			new QueryExpandedError({
				operation: 'getNormalizedBalances',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

const getAllBalancesEffect = (): Effect.Effect<TokenBalance[], QueryExpandedError, SessionControllerService> =>
	Effect.gen(function* () {
		const { client } = yield* getUserClientEffect();

		const balances = yield* Effect.tryPromise({
			try: () => client.allBalances(),
			catch: (error) => new QueryExpandedError({
				operation: 'getAllBalances',
				message: getErrorMessage(error),
				cause: error
			})
		});

		const results: TokenBalance[] = [];

		for (const entry of balances) {
			if (!isObject(entry)) {
				continue;
			}

			const token = Reflect.get(entry, 'token');
			const tokenAddress = toTokenAddressString(token);
			let metadata: string | undefined;

			if (tokenAddress) {
				try {
					const tokenAccountRef = KeetaNet.lib.Account.fromPublicKeyString(tokenAddress);
					const tokenState = yield* Effect.tryPromise({
						try: () => client.state({ account: tokenAccountRef }),
						catch: () => null
					});
					metadata = tokenState?.info?.metadata;
				} catch {
					metadata = undefined;
				}
			}

			const balance = Reflect.get(entry, 'balance');
			results.push({
				token: tokenAddress,
				balance: normaliseBigIntString(balance),
				metadata
			});
		}

		return (results);
	}).pipe(
		Effect.mapError((error) =>
			new QueryExpandedError({
				operation: 'getAllBalances',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

// 4.4.2 Account State Queries

const getAccountStateEffect = (accountAddress: string): Effect.Effect<AccountStateResult, QueryExpandedError, SessionControllerService> =>
	Effect.gen(function* () {
		const normalizedAddress = normalizeAccountPublicKey({ publicKeyString: accountAddress });
		if (!normalizedAddress) {
			return (yield* Effect.fail(new QueryExpandedError({
				operation: 'getAccountState',
				message: 'Invalid account address provided'
			})));
		}

		const { client } = yield* getUserClientEffect();
		const accountRef = KeetaNet.lib.Account.fromPublicKeyString(normalizedAddress);

		const state = yield* Effect.tryPromise({
			try: () => client.state({ account: accountRef }),
			catch: (error) => new QueryExpandedError({
				operation: 'getAccountState',
				message: getErrorMessage(error),
				cause: error
			})
		});

		const balances = Array.isArray(state?.balances)
			? state.balances.map((entry: unknown) => {
				const record = entry;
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
			account: normalizedAddress,
			info: state?.info ?? null,
			metadata: state?.info?.metadata ?? null,
			balances,
			raw: state
		});
	}).pipe(
		Effect.mapError((error) =>
			error instanceof QueryExpandedError
				? error
				: new QueryExpandedError({
					operation: 'getAccountState',
					message: getErrorMessage(error),
					cause: error
				})
		)
	);

const getAccountInfoEffect = (accountAddress: string): Effect.Effect<AccountInfoResult, QueryExpandedError, SessionControllerService> =>
	Effect.gen(function* () {
		const normalizedAddress = normalizeAccountPublicKey({ publicKeyString: accountAddress });
		if (!normalizedAddress) {
			return (yield* Effect.fail(new QueryExpandedError({
				operation: 'getAccountInfo',
				message: 'Invalid account address provided'
			})));
		}

		const { client } = yield* getUserClientEffect();

		const accountInfo = yield* Effect.tryPromise({
			try: () => client.client.getAccountInfo(normalizedAddress),
			catch: (error) => new QueryExpandedError({
				operation: 'getAccountInfo',
				message: getErrorMessage(error),
				cause: error
			})
		});

		let accountType = 'ACCOUNT';
		let owner: string | null = null;
		const signers: string[] = [];

		try {
			const account = KeetaNet.lib.Account.fromPublicKeyString(normalizedAddress);

			if (accountInfo?.info?.supply) {
				accountType = 'TOKEN';
			}

			try {
				const acls = yield* Effect.tryPromise({
					try: () => client.listACLsByEntity({ account }),
					catch: () => []
				});
				const aclEntries = Array.isArray(acls) ? acls : [];

				const isStorage = aclEntries.some((acl) => {
					try {
						return (typeof acl.entity?.isStorage === 'function' ? acl.entity.isStorage() : false);
					} catch {
						return (false);
					}
				});

				if (isStorage) {
					accountType = 'STORAGE';
					const ownerAcl = aclEntries.find((acl) =>
						Array.isArray(acl.permissions?.base?.flags) && acl.permissions.base.flags.includes('OWNER')
					);
					owner = ownerAcl ? toTokenAddressString(ownerAcl.principal) : null;
				}

				const signerAcls = aclEntries.filter((acl) =>
					Array.isArray(acl.permissions?.base?.flags) && acl.permissions.base.flags.includes('MULTISIG_SIGNER')
				);
				if (signerAcls.length > 0) {
					accountType = accountType === 'STORAGE' ? 'STORAGE' : 'MULTISIG';
					signers.push(...signerAcls.map((acl) => toTokenAddressString(acl.principal)).filter((v): v is string => typeof v === 'string'));
				}
			} catch {
				void 0;
			}
		} catch {
			void 0;
		}

		return ({
			type: accountType,
			owner,
			signers,
			name: accountInfo.info?.name || null,
			description: accountInfo.info?.description || null,
			metadata: accountInfo.info?.metadata || null,
			supply: accountInfo.info?.supply ? normaliseBigIntString(accountInfo.info.supply) : null,
			representative: accountInfo.representative
				? toTokenAddressString(accountInfo.representative)
				: null
		});
	}).pipe(
		Effect.mapError((error) =>
			new QueryExpandedError({
				operation: 'getAccountInfo',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

// 4.4.3 Network & Token Info Queries

const getNetworkInfoEffect = (): Effect.Effect<NetworkInfoResult, QueryExpandedError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect();
		const network = state.session?.network;

		return ({
			name: network ?? 'test',
			chainId: '0x1',
			displayName: network ?? 'Keeta Test Network',
			rpcUrl: ''
		});
	}).pipe(
		Effect.mapError((error) =>
			new QueryExpandedError({
				operation: 'getNetworkInfo',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

const getBaseTokenEffect = (): Effect.Effect<BaseTokenResult, QueryExpandedError, SessionControllerService> =>
	Effect.gen(function* () {
		const { client } = yield* getUserClientEffect();

		const baseToken = client.baseToken;
		const address = toTokenAddressString(baseToken);

		return ({
			address,
			metadata: isObject(baseToken) && typeof baseToken.metadata === 'string' ? baseToken.metadata : undefined,
			decimalPlaces: isObject(baseToken) && typeof baseToken.decimalPlaces === 'number' ? baseToken.decimalPlaces : undefined,
			ticker: isObject(baseToken) && typeof baseToken.ticker === 'string' ? baseToken.ticker : undefined,
			name: isObject(baseToken) && typeof baseToken.name === 'string' ? baseToken.name : undefined
		});
	}).pipe(
		Effect.mapError((error) =>
			new QueryExpandedError({
				operation: 'getBaseToken',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

const listStorageAccountsByOwnerEffect = (owner: string): Effect.Effect<StorageAccountEntry[], QueryExpandedError, SessionControllerService> =>
	Effect.gen(function* () {
		const normalizedOwner = normalizeAccountPublicKey({ publicKeyString: owner });
		if (!normalizedOwner) {
			return ([]);
		}

		const { client } = yield* getUserClientEffect();

		const account = KeetaNet.lib.Account.fromPublicKeyString(normalizedOwner);

		const entries = yield* Effect.tryPromise({
			try: () => client.listACLsByPrincipal([account]),
			catch: (error) => new QueryExpandedError({
				operation: 'listStorageAccountsByOwner',
				message: getErrorMessage(error),
				cause: error
			})
		});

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
				permissions: normalizePermissionsFlags(acl.permissions)
			})));
	}).pipe(
		Effect.mapError((error) =>
			new QueryExpandedError({
				operation: 'listStorageAccountsByOwner',
				message: getErrorMessage(error),
				cause: error
			})
		)
	);

// 4.4.4 History Queries (Always returns error - deprecated)

const getHistoryEffect = (): Effect.Effect<HistoryResult, QueryExpandedError> =>
	Effect.fail(new QueryExpandedError({
		operation: 'getHistory',
		message: 'History API has been removed. Use Keeta SDK ledger history instead.'
	}));

// ============================================================================
// Async Wrapper Functions - Call from existing class methods
// ============================================================================

// 4.4.1 Balance Queries
export const getBalanceAsync = async (address: string): Promise<string> => {
	return (await runBackgroundEffect(
		getBalanceEffect(address).pipe(Effect.provide(sessionControllerLayer))
	));
};

export const getNormalizedBalancesAsync = async (): Promise<NormalizedBalance[]> => {
	return (await runBackgroundEffect(
		getNormalizedBalancesEffect().pipe(Effect.provide(sessionControllerLayer))
	));
};

export const getAllBalancesAsync = async (): Promise<TokenBalance[]> => {
	return (await runBackgroundEffect(
		getAllBalancesEffect().pipe(Effect.provide(sessionControllerLayer))
	));
};

// 4.4.2 Account State Queries
export const getAccountStateAsync = async (accountAddress: string): Promise<AccountStateResult> => {
	return (await runBackgroundEffect(
		getAccountStateEffect(accountAddress).pipe(Effect.provide(sessionControllerLayer))
	));
};

export const getAccountInfoAsync = async (accountAddress: string): Promise<AccountInfoResult> => {
	return (await runBackgroundEffect(
		getAccountInfoEffect(accountAddress).pipe(Effect.provide(sessionControllerLayer))
	));
};

// 4.4.3 Network & Token Info Queries
export const getNetworkInfoAsync = async (): Promise<NetworkInfoResult> => {
	return (await runBackgroundEffect(
		getNetworkInfoEffect().pipe(Effect.provide(sessionControllerLayer))
	));
};

export const getBaseTokenAsync = async (): Promise<BaseTokenResult> => {
	return (await runBackgroundEffect(
		getBaseTokenEffect().pipe(Effect.provide(sessionControllerLayer))
	));
};

export const listStorageAccountsByOwnerAsync = async (owner: string): Promise<StorageAccountEntry[]> => {
	return (await runBackgroundEffect(
		listStorageAccountsByOwnerEffect(owner).pipe(Effect.provide(sessionControllerLayer))
	));
};

// 4.4.4 History Queries
export const getHistoryAsync = async (): Promise<HistoryResult> => {
	return (await runBackgroundEffect(
		getHistoryEffect()
	));
};

export const getActivityAsync = async (): Promise<HistoryResult> => {
	return (await runBackgroundEffect(
		getHistoryEffect()
	));
};

// Type exports
export type { NormalizedBalance, TokenBalance };
export type { AccountStateResult, AccountInfoResult };
export type { NetworkInfoResult, BaseTokenResult };
export type { StorageAccountEntry, HistoryResult };
