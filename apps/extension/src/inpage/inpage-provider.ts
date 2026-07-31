import {
	BRIDGE_REQUEST_TIMEOUT_MS,
	CAPABILITY_TOKEN_REFRESH_WINDOW_MS,
	KEYTHINGS_CONTENT_BRIDGE_TARGET,
	KEYTHINGS_INPAGE_BRIDGE_TARGET,
	KEYTHINGS_INPAGE_PROVIDER_ID,
	NETWORK_CHAIN_IDS
} from '../lib/wallet-provider';
import type {
	CapabilityToken,
	ContentToInpageMessage,
	InpageToContentMessage,
	KeetaCapability,
	KeetaNetwork,
	KeetaProvider,
	KeetaProviderState,
	KeetaUserClient,
	SerializedKeetaError
} from '../lib/wallet-provider';
import { isValidCapability, normaliseCapabilityTokens } from './capability-token-utils';
import { secureLogger } from '../lib/secure-logger';
import { safeParseJsonSimple } from '../lib/safe-json';
import { RPCCache, CACHEABLE_METHODS } from '../lib/cache/rpc-cache';
import { isSupportedOrigin } from '../lib/origin-policy';

interface KeetaProviderError extends Error {
	code: number;
	data?: unknown;
}

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null;

const isUnknownArray = (value: unknown): value is unknown[] =>
	Array.isArray(value);

const isKeetaNetworkName = (value: unknown): value is KeetaProviderState['network'] =>
	typeof value === 'string' && (value === 'test' || value === 'main');

const isKeetaNetwork = (value: unknown): value is KeetaNetwork =>
	isRecord(value) &&
	typeof value.chainId === 'string' &&
	typeof value.name === 'string' &&
	typeof value.rpcUrl === 'string' &&
	typeof value.blockExplorerUrl === 'string';

class ProviderError extends Error implements KeetaProviderError {
	code: number;
	data?: unknown;
	constructor(message: string, code: number, data?: unknown) {
		super(message);
		this.code = code;
		this.data = data;
		this.name = 'ProviderError';
	}
}

const isSupportedExecutionContext = (): boolean => {
	return(isSupportedOrigin(window.location.origin, window.location.protocol));
};

type PendingRequestEntry = {
	resolve: (value: unknown) => void;
	reject: (reason?: unknown) => void;
	timeout: number;
	method: string;
};

function setupInpageProvider(): void {
	// Initialize RPC cache
	const rpcCache = new RPCCache();
	const globalObject = window;

	if (globalObject.keeta && typeof globalObject.keeta === 'object') {
		try {
			const existing = globalObject.keeta;
			if ('isKeeta' in existing && existing.isKeeta) {
				return;
			}
		} catch {
			// Ignore errors from inspecting the existing provider
		}
	}

	const state: KeetaProviderState = {
		isConnected: false,
		isUnlocked: false,
		selectedAddress: null,
		network: 'test',
		chainId: NETWORK_CHAIN_IDS.test,
		isLocked: true // Default to locked for security
	};

	const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
	const pendingRequests = new Map<number, PendingRequestEntry>();
	let requestIdCounter = 0;
	const capabilityCache = new Map<KeetaCapability, CapabilityToken>();
	const isDev =
		import.meta?.env?.DEV;
	let sendDeprecationWarned = false;
	const SEND_TRANSACTION_DEPRECATION_MESSAGE =
		'keeta.sendTransaction is deprecated. Use userClient.initBuilder() + publishBuilder() instead.';

	const emit = (event: string, ...args: unknown[]): void => {
		const eventListeners = listeners.get(event);
		if (!eventListeners) {
			return;
		}

		for (const listener of Array.from(eventListeners)) {
			try {
				listener(...args);
			} catch (error) {
				secureLogger.error(`Keeta provider listener for ${event} threw`, error);
			}
		}
	};

	/**
	 * Applies a state patch and, unless the caller is an explicit event handler
	 * that emits for itself, derives accountsChanged/disconnect from the diff.
	 *
	 * The background pushes state on every permission change but only ever
	 * broadcasts chainChanged and lockChanged as discrete events, so deriving
	 * these two here is what makes revocation observable to a dApp at all.
	 */
	const updateState = (next: Partial<KeetaProviderState>, options?: { emitEvents?: boolean }): void => {
		const emitEvents = options?.emitEvents ?? true;
		const previousAddress = state.selectedAddress;
		const wasConnected = state.isConnected;

		// Track if cache-invalidating state changed
		let shouldInvalidateCache = false;

		if (typeof next.isConnected === 'boolean') {
			state.isConnected = next.isConnected;
		}
		if (typeof next.isUnlocked === 'boolean') {
			state.isUnlocked = next.isUnlocked;
		}
		if ('selectedAddress' in next) {
			// Account changed - invalidate cache
			if (state.selectedAddress !== next.selectedAddress) {
				shouldInvalidateCache = true;
			}
			state.selectedAddress = next.selectedAddress ?? null;
		}
		if (next.network) {
			// Network changed - invalidate cache
			if (state.network !== next.network) {
				shouldInvalidateCache = true;
			}
			state.network = next.network;
		}
		if (next.chainId) {
			// Chain ID changed - invalidate cache
			if (state.chainId !== next.chainId) {
				shouldInvalidateCache = true;
			}
			state.chainId = next.chainId;
		}
		if (typeof next.isLocked === 'boolean') {
			state.isLocked = next.isLocked;
		}

		// A lock or disconnect must drop cached accounts even though neither
		// changes selectedAddress on its own.
		if (state.isLocked || !state.isConnected) {
			shouldInvalidateCache = true;
		}

		// Invalidate cache if critical state changed
		if (shouldInvalidateCache) {
			rpcCache.invalidate();
			secureLogger.debug('RPC cache invalidated due to state change', { next });
		}

		if (!emitEvents) {
			return;
		}

		if (state.selectedAddress !== previousAddress) {
			emit('accountsChanged', state.selectedAddress ? [state.selectedAddress] : []);
		}
		if (wasConnected && !state.isConnected) {
			emit('disconnect');
		}
	};

	const preventLegacySend = (method: string): void => {
		if (method === 'keeta_sendTransaction') {
			throw(new Error(SEND_TRANSACTION_DEPRECATION_MESSAGE));
		}
	};

	const postToContentScript = (message: InpageToContentMessage): void => {
		if (message.type === 'request') {
			preventLegacySend(message.method);
		}
		globalObject.postMessage(message, globalObject.location.origin);
	};

	const finalizeRequest = (id: number, result?: unknown, error?: SerializedKeetaError): void => {
		// Use direct console access to bypass secure logger
		try {
			const entry = pendingRequests.get(id);
			if (!entry) {
				return;
			}

			globalObject.clearTimeout(entry.timeout);
			pendingRequests.delete(id);

			if (error) {
				// Safely construct error message to avoid accessing undefined properties
				const errorMessage = error && typeof error.message === 'string' ? error.message : 'Unknown error';
				const errorCode = error && typeof error.code === 'number' ? error.code : 5000;
				const errorData = error?.data !== undefined ? error.data : undefined;

				const rejectionError = new ProviderError(errorMessage, errorCode, errorData);
				entry.reject(rejectionError);
				return;
			}

			entry.resolve(result);
		} catch (finalizeError) {
			secureLogger.error('Exception in finalizeRequest:', finalizeError);
			// Try to reject the promise if possible
			const entry = pendingRequests.get(id);
			if (entry) {
				entry.reject(finalizeError);
			}
		}
	};

	const sendRequest = (method: string, params?: unknown[]): Promise<unknown> => {
		preventLegacySend(method);

		// Check cache for cacheable methods
		const cachedResult = rpcCache.get(method, params);
		if (cachedResult !== undefined) {
			secureLogger.debug('RPC cache HIT', { method, params });
			return(Promise.resolve(cachedResult));
		}

		const id = ++requestIdCounter;

		const timeoutHandle = globalObject.setTimeout(() => {
			const entry = pendingRequests.get(id);
			if (!entry) {
				return;
			}
			pendingRequests.delete(id);
			const timeoutError = Object.assign(new Error(`Keeta provider request timed out: ${method}`), {
				code: 408
			});
			entry.reject(timeoutError);
		}, BRIDGE_REQUEST_TIMEOUT_MS);

		return(new Promise((resolve, reject) => {
			// Wrap resolve to cache successful responses
			const wrappedResolve = (value: unknown) => {
				// Cache successful responses for cacheable methods
				if (CACHEABLE_METHODS.has(method)) {
					rpcCache.set(method, params, value);
					secureLogger.debug('RPC cached', { method, params });
				}
				resolve(value);
			};

			pendingRequests.set(id, { resolve: wrappedResolve, reject, timeout: timeoutHandle, method });
			postToContentScript({ target: KEYTHINGS_CONTENT_BRIDGE_TARGET, type: 'request', id, method, params });
		}));
	};

	const cacheCapabilityTokens = (tokens: CapabilityToken[]): CapabilityToken[] => {
		for (const token of tokens) {
			capabilityCache.set(token.capability, token);
		}
		return(tokens);
	};


	const requestCapabilityTokens = async (capabilities: KeetaCapability[]): Promise<CapabilityToken[]> => {
		const unique = Array.from(new Set(capabilities));
		if (unique.length === 0) {
			return([]);
		}

		const response = await sendRequest('keeta_requestCapabilities', [unique]);
		const tokens = normaliseCapabilityTokens(response);
		return(cacheCapabilityTokens(tokens));
	};

	const refreshCapabilityTokens = async (
		capabilities?: KeetaCapability[]
	): Promise<CapabilityToken[]> => {
		const filtered = Array.isArray(capabilities)
			? Array.from(new Set(capabilities.filter((entry) => isValidCapability(entry))))
			: undefined;

		const response = await sendRequest(
			'keeta_refreshCapabilities',
			filtered && filtered.length > 0 ? [filtered] : undefined
		);
		const tokens = normaliseCapabilityTokens(response);
		return(cacheCapabilityTokens(tokens));
	};

	const ensureCapabilityToken = async (capability: KeetaCapability): Promise<CapabilityToken> => {
		const cached = capabilityCache.get(capability);
		if (cached) {
			if (cached.expiresAt === null) {
				return(cached);
			}

			const now = Date.now();
			if (cached.expiresAt > now) {
				if (cached.expiresAt - now > CAPABILITY_TOKEN_REFRESH_WINDOW_MS) {
					return(cached);
				}

				const refreshed = await refreshCapabilityTokens([capability]);
				const updated = refreshed.find((entry) => entry.capability === capability);
				if (updated) {
					return(updated);
				}

				if (cached.expiresAt > Date.now()) {
					return(cached);
				}
			}
		}

		const tokens = await requestCapabilityTokens([capability]);
		const match = tokens.find((entry) => entry.capability === capability);
		if (!match) {
			throw(new Error(`Capability ${capability} was not granted`));
		}
		return(match);
	};

	const deprecatedSendTransaction = (): never => {
		throw(new Error(SEND_TRANSACTION_DEPRECATION_MESSAGE));
	};

	const provider: KeetaProvider = {
		get isKeeta(): true {
			return(true);
		},
		get isAvailable(): true {
			return(true);
		},
		get isConnected() {
			return(state.isConnected);
		},
		get selectedAddress() {
			return(state.selectedAddress);
		},
		get network() {
			return(state.network);
		},
		get chainId() {
			return(state.chainId);
		},
		request(args) {
			if (!isRecord(args)) {
				return(Promise.reject(new Error('Invalid request arguments')));
			}
			const { method, params } = args;
			if (typeof method !== 'string') {
				return(Promise.reject(new Error('Invalid method')));
			}
			return(sendRequest(method, Array.isArray(params) ? params : params !== undefined ? [params] : undefined));
		},
		send(method, params) {
			if (isDev && !sendDeprecationWarned) {
				secureLogger.warn('Keeta provider.send is deprecated. Use provider.request instead.');
				sendDeprecationWarned = true;
			}
			return(provider.request({ method, params }));
		},
		on(event, listener) {
			if (typeof listener !== 'function') {
				throw(new Error('Listener must be a function'));
			}
			if (!listeners.has(event)) {
				listeners.set(event, new Set());
			}
			const eventListeners = listeners.get(event);
			if (eventListeners) {
				eventListeners.add(listener);
			}
		},
		removeListener(event, listener) {
			listeners.get(event)?.delete(listener);
			if (listeners.get(event)?.size === 0) {
				listeners.delete(event);
			}
		},
		removeAllListeners(event) {
			if (event) {
				listeners.delete(event);
			} else {
				listeners.clear();
			}
		},
		async getAccounts() {
			const result = await provider.request({ method: 'keeta_getAccounts' });
			if (!Array.isArray(result)) {
				return([]);
			}
			if (result.length === 0) {
				updateState({ isConnected: false, selectedAddress: null });
			} else {
				updateState({ isConnected: true, selectedAddress: String(result[0]) });
			}
			return(result.map((item) => String(item)));
		},
		async requestAccounts() {
			const result = await provider.request({ method: 'keeta_requestAccounts' });
			if (!Array.isArray(result)) {
				return([]);
			}
			if (result.length === 0) {
				updateState({ isConnected: false, selectedAddress: null });
			} else {
				updateState({ isConnected: true, selectedAddress: String(result[0]) });
			}
			return(result.map((item) => String(item)));
		},
		async getBalance(address?: string) {
			const capability = await ensureCapabilityToken('read');
			const result = await provider.request({ method: 'keeta_getBalance', params: address ? [address, { capabilityToken: capability.token }] : undefined });
			if (typeof result === 'string') {
				return(result);
			}
			if (typeof result === 'number' || typeof result === 'bigint') {
				return(result.toString());
			}
			if (result === null || result === undefined) {
				return('0');
			}

			try {
				return(JSON.stringify(result));
			} catch {
				return('0');
			}
		},
		async getAllBalances() {
			const capability = await ensureCapabilityToken('read');
			const result = await provider.request({ method: 'keeta_getAllBalances', params: [{ capabilityToken: capability.token }] });
			return(isUnknownArray(result) ? result : []);
		},
		async getNormalizedBalances() {
			const capability = await ensureCapabilityToken('read');
			const result = await provider.request({ method: 'keeta_getNormalizedBalances', params: [{ capabilityToken: capability.token }] });
			return(isUnknownArray(result) ? result : []);
		},
		async getAccountState(account: string) {
			if (typeof account !== 'string' || account.trim().length === 0) {
				throw(new Error('Account address must be provided as a non-empty string'));
			}

			const result = await provider.request({ method: 'keeta_getAccountState', params: [account] });
			// eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- public provider API: falsy RPC results are deliberately normalised to null for dApps
			return(result || null);
		},
		async getBaseToken() {
			const result = await provider.request({ method: 'keeta_getBaseToken' });
			// eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- public provider API: falsy RPC results are deliberately normalised to null for dApps
			return(result || null);
		},
		async isLocked() {
			const result = await provider.request({ method: 'keeta_isLocked' });
			return(typeof result === 'boolean' ? result : null);
		},
		async signMessage(message: string) {
			const capability = await ensureCapabilityToken('sign');
			const result = await provider.request({
				method: 'keeta_signMessage',
				params: [message, { capabilityToken: capability.token }]
			});
			if (typeof result === 'string') {
				return(result);
			}
			if (result === null || result === undefined) {
				return('');
			}

			if (result instanceof Uint8Array) {
				return(new TextDecoder().decode(result));
			}

			try {
				return(JSON.stringify(result));
			} catch {
				return('');
			}
		},
		async requestCapabilities(capabilities) {
			if (!Array.isArray(capabilities) || capabilities.some((entry) => !isValidCapability(entry))) {
				throw(new Error('Invalid capabilities requested'));
			}
			return(await requestCapabilityTokens(capabilities));
		},
		async refreshCapabilities(capabilities) {
			if (capabilities === undefined) {
				return(await refreshCapabilityTokens());
			}
			if (!Array.isArray(capabilities) || capabilities.some((entry) => !isValidCapability(entry))) {
				throw(new Error('Invalid capabilities requested'));
			}
			return(await refreshCapabilityTokens(capabilities));
		},
		async getNetwork() {
			const capability = await ensureCapabilityToken('read');
			const result = await provider.request({ method: 'keeta_getNetwork', params: [{ capabilityToken: capability.token }] });
			if (!isKeetaNetwork(result)) {
				throw(new Error('Invalid network response'));
			}
			const network = result;
			updateState({
				network: isKeetaNetworkName(network.name) ? network.name : 'test',
				chainId: network.chainId
			});
			return(network);
		},
		async switchNetwork(network) {
			const capability = await ensureCapabilityToken('network');
			await provider.request({
				method: 'keeta_switchNetwork',
				params: [network, { capabilityToken: capability.token }]
			});
		},
		async getUserClient() {
			await provider.request({ method: 'keeta_getUserClient' });

			const baseTokenResult = await this.getBaseToken().catch(() => null);
			const resolveBaseToken = (address: string | null) => ({
				publicKeyString: address ?? 'keeta_base_token_placeholder',
				toString: () => address ?? 'keeta_base_token_placeholder',
				get: () => address ?? 'keeta_base_token_placeholder'
			});
			const baseTokenValue = resolveBaseToken(
				isRecord(baseTokenResult) && 'address' in baseTokenResult
					? String(baseTokenResult.address)
					: null
			);

			const serializeAccountRef = (value: unknown): unknown => {
				if (value === null || value === undefined) {
					return(value);
				}
				if (typeof value === 'string') {
					return({ publicKeyString: value });
				}
				if (isRecord(value)) {
					const obj = value;
					if ('publicKeyString' in obj) {
						return({ publicKeyString: String(obj.publicKeyString) });
					}
					if ('account' in obj || 'token' in obj) {
						return(safeParseJsonSimple(
							JSON.stringify({
								...(obj.account ? { account: serializeAccountRef(obj.account) } : {}),
								...(obj.token ? { token: serializeAccountRef(obj.token) } : {})
							})
						) ?? value);
					}
				}
				const serialized = JSON.stringify(value);
				return(safeParseJsonSimple(serialized) ?? value);
			};

			const builderFactory = () => {
				const operations: unknown[] = [];
				let generatedAccount: { [key: string]: unknown } | null = null;

				return({
					_operations: operations,
					generateIdentifier(algorithm: string) {
						generatedAccount = {
							_placeholder: true,
							algorithm,
							publicKeyString: '_PLACEHOLDER_'
						};
						operations.push({ type: 'generateIdentifier', algorithm });
						return({ account: generatedAccount });
					},
					async computeBuilderBlocks() {
						return(await provider.request({ method: 'keeta_builder_computeBlocks', params: [operations] }));
					},
					async computeBlocks() {
						return(await this.computeBuilderBlocks());
					},
					setInfo(info: { [key: string]: unknown }, options?: { [key: string]: unknown }) {
						operations.push({
							type: 'setInfo',
							info: safeParseJsonSimple(JSON.stringify(info)) ?? info,
							options: options ? safeParseJsonSimple(JSON.stringify(options)) ?? options : undefined
						});
						return(this);
					},
					updatePermissions(account: unknown, permissions: unknown, token?: unknown, expiry?: unknown, options?: unknown) {
						operations.push({
							type: 'updatePermissions',
							account: serializeAccountRef(account),
							permissions: safeParseJsonSimple(JSON.stringify(permissions)) ?? permissions,
							token: serializeAccountRef(token),
							expiry,
							options: options ? safeParseJsonSimple(JSON.stringify(options)) ?? options : undefined
						});
						return(this);
					},
					send(to: unknown, amount: unknown, token?: unknown, external?: unknown, options?: unknown) {
						operations.push({
							type: 'send',
							to: serializeAccountRef(to),
							amount: typeof amount === 'bigint' ? amount.toString() : amount,
							token: serializeAccountRef(token),
							external,
							options: options ? safeParseJsonSimple(JSON.stringify(options)) ?? options : undefined
						});
						return(this);
					},
					receive(from: unknown, amount: unknown, token?: unknown, conditional?: boolean, data?: unknown, options?: unknown) {
						operations.push({
							type: 'receive',
							from: serializeAccountRef(from),
							amount: typeof amount === 'bigint' ? amount.toString() : amount,
							token: serializeAccountRef(token),
							conditional,
							data,
							options: options ? safeParseJsonSimple(JSON.stringify(options)) ?? options : undefined
						});
						return(this);
					},
					modifyTokenSupply(amount: unknown, options?: { [key: string]: unknown }) {
						const serializedOptions = options
							? {
								...(options.account ? { account: serializeAccountRef(options.account) } : {}),
								...(options.signer ? { signer: serializeAccountRef(options.signer) } : {})
							}
							: undefined;
						operations.push({
							type: 'modifyTokenSupply',
							amount: typeof amount === 'bigint' ? amount.toString() : amount,
							options: serializedOptions
						});
						return(this);
					}
				});
			};

			const userClient = {
				baseToken: baseTokenValue,
				initBuilder() {
					return(builderFactory());
				},
				async publishBuilder(builder: { _operations?: unknown[] }) {
					const operations = builder._operations ?? [];
					if (isDev) {
						secureLogger.debug('[INPAGE_PROVIDER] Publishing builder with operations:', operations.length);
						operations.forEach((op, index) => {
							if (isRecord(op) && 'type' in op) {
								secureLogger.debug(`[INPAGE_PROVIDER] Operation ${index}:`, op.type);
							}
						});
					}
					return(await provider.request({ method: 'keeta_builder_publish', params: [operations] }));
				}
			} satisfies KeetaUserClient;

			return(userClient);
		},
		async createUserClient() {
			return(await this.getUserClient());
		},
		async listStorageAccountsByOwner(owner: string) {
			const result = await provider.request({ method: 'keeta_listStorageAccountsByOwner', params: [owner] });
			return(isUnknownArray(result) ? result : []);
		},
		async getAccountInfo(address: string) {
			const result = await provider.request({ method: 'keeta_getAccountInfo', params: [address] });
			// eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- public provider API: falsy RPC results are deliberately normalised to null for dApps
			return(result || null);
		}
	};

	Object.freeze(deprecatedSendTransaction);

	Object.defineProperty(provider, 'sendTransaction', {
		configurable: false,
		enumerable: false,
		value: deprecatedSendTransaction,
		writable: false
	});

	const handleContentMessage = (event: MessageEvent<ContentToInpageMessage>): void => {
		if (event.source !== globalObject || event.origin !== globalObject.location.origin) {
			return;
		}

		const message = event.data;
		if (message?.target !== KEYTHINGS_INPAGE_BRIDGE_TARGET) {
			return;
		}

		switch (message.type) {
			case 'state':
				updateState(message.state);
				break;
			case 'event':
				switch (message.event) {
					case 'accountsChanged':
						if (Array.isArray(message.payload)) {
							const accounts = message.payload;
							const first = accounts.length > 0 ? String(accounts[0]) : null;
							updateState({
								isConnected: accounts.length > 0,
								selectedAddress: first
							}, { emitEvents: false });
						}
						emit('accountsChanged', message.payload);
						break;
					case 'chainChanged':
						if (typeof message.payload === 'string') {
							updateState({ chainId: message.payload });
						}
						emit('chainChanged', message.payload);
						break;
					case 'lockChanged':
						if (typeof message.payload === 'boolean') {
							updateState({ isLocked: message.payload });
						}
						emit('lockChanged', message.payload);
						break;
					case 'disconnect':
						updateState({ isConnected: false, selectedAddress: null }, { emitEvents: false });
						emit('disconnect');
						break;
					default:
						break;
				}
				break;
			case 'response':
				try {
					// Extract parameters safely to avoid getter/setter issues
					const msgId = message.id;
					const msgResult = message.result;
					const msgError = message.error;

					finalizeRequest(msgId, msgResult, msgError);
				} catch (responseError) {
					secureLogger.error('Error in response handler:', responseError);
				}
				break;
			default:
				break;
		}
	};

	globalObject.addEventListener('message', handleContentMessage, false);

	const providerDescriptor: PropertyDescriptor = {
		configurable: false,
		enumerable: false,
		writable: false,
		value: provider
	};

	Object.defineProperty(globalObject, 'keeta', providerDescriptor);
	Object.freeze(provider);

	postToContentScript({ target: KEYTHINGS_CONTENT_BRIDGE_TARGET, type: 'init' });
}

(function bootstrap() {
	try {
		if (window.top !== window.self) {
			return;
		}

		if (!isSupportedExecutionContext()) {
			return;
		}

		setupInpageProvider();
	} catch (error) {
		secureLogger.error('Failed to bootstrap Keeta provider', error);
	} finally {
		const marker = document.getElementById(KEYTHINGS_INPAGE_PROVIDER_ID);
		marker?.remove();
	}
})();
