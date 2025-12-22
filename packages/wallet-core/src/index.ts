import type { UserClient } from '@keetanetwork/keetanet-client';
import { z } from 'zod';

import {
	fetchHistoryPage as fetchHistoryPageInternal,
	getNormalizedBalances as getNormalizedBalancesInternal,
	type HistoryPageOptions,
	type HistoryPageResult,
	type NormalizedBalance
} from './keeta-sdk';

// Shared adapter interfaces -------------------------------------------------

export interface StorageAdapter {
	get(key: string): Promise<unknown>;
	set(key: string, value: unknown): Promise<void>;
	remove(key: string): Promise<void>;
}

export interface SecureStorageAdapter {
	get(key: string): Promise<Uint8Array | null>;
	set(key: string, value: Uint8Array): Promise<void>;
	remove(key: string): Promise<void>;
}

export interface CryptoAdapter {
	randomBytes(length: number): Promise<Uint8Array>;
}

export interface NetworkRequestInit {
	method?: string;
	headers?: { [key: string]: string };
	body?: string;
}

export interface NetworkResponse {
	ok: boolean;
	status: number;
	json(): Promise<unknown>;
	text(): Promise<string>;
}

export interface NetworkAdapter {
	fetch(input: string, init?: NetworkRequestInit): Promise<NetworkResponse>;
}

export interface MessagingAdapter {
	send(request: { method: string; params?: unknown }): Promise<unknown>;
}

export interface WalletCoreAdapters {
	storage?: StorageAdapter;
	secureStorage?: SecureStorageAdapter;
	crypto?: CryptoAdapter;
	network?: NetworkAdapter;
	messaging?: MessagingAdapter;
}

// Errors & structured events ------------------------------------------------

export type WalletCoreErrorCode = 'validation' | 'network' | 'policy' | 'security' | 'internal';

export class WalletCoreError extends Error {
	readonly code: WalletCoreErrorCode;
	readonly details?: { [key: string]: unknown };

	constructor(code: WalletCoreErrorCode, message: string, details?: { [key: string]: unknown }) {
		super(message);
		this.name = 'WalletCoreError';
		this.code = code;
		this.details = details;
	}
}

const WalletCoreEventSchema = z.object({
	code: z.enum(['security', 'policy']),
	message: z.string().min(1),
	timestamp: z.number().int().nonnegative(),
	data: z.record(z.string(), z.unknown()).optional()
});

export type WalletCoreEvent = z.infer<typeof WalletCoreEventSchema>;

export type WalletCoreEventInput = Omit<WalletCoreEvent, 'timestamp'> & { timestamp?: number };

export type WalletCoreEventHandler = (event: WalletCoreEvent) => void | Promise<void>;

const WalletCoreEventHandlerSchema = z.custom<WalletCoreEventHandler>(
	(value) => typeof value === 'function',
	'WalletCoreEventHandler'
);

// Config validation ---------------------------------------------------------

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null;

const hasFunction = (value: unknown, key: string): boolean =>
	Boolean(value && typeof (value as { [key: string]: unknown })[key] === 'function');

const StorageAdapterSchema = z.custom<StorageAdapter>((value) => {
	if (!isRecord(value)) {
		return (false);
	}
	return (hasFunction(value, 'get') && hasFunction(value, 'set') && hasFunction(value, 'remove'));
}, 'StorageAdapter');

const SecureStorageAdapterSchema = z.custom<SecureStorageAdapter>((value) => {
	if (!isRecord(value)) {
		return (false);
	}
	return (hasFunction(value, 'get') && hasFunction(value, 'set') && hasFunction(value, 'remove'));
}, 'SecureStorageAdapter');

const CryptoAdapterSchema = z.custom<CryptoAdapter>((value) => {
	if (!isRecord(value)) {
		return (false);
	}
	return (hasFunction(value, 'randomBytes'));
}, 'CryptoAdapter');

const NetworkAdapterSchema = z.custom<NetworkAdapter>((value) => {
	if (!isRecord(value)) {
		return (false);
	}
	return (hasFunction(value, 'fetch'));
}, 'NetworkAdapter');

const MessagingAdapterSchema = z.custom<MessagingAdapter>((value) => {
	if (!isRecord(value)) {
		return (false);
	}
	return (hasFunction(value, 'send'));
}, 'MessagingAdapter');

const WalletCoreAdaptersSchema = z
	.object({
		storage: StorageAdapterSchema.optional(),
		secureStorage: SecureStorageAdapterSchema.optional(),
		crypto: CryptoAdapterSchema.optional(),
		network: NetworkAdapterSchema.optional(),
		messaging: MessagingAdapterSchema.optional()
	})
	.partial();

const WalletCoreConfigSchema = z.object({
	adapters: WalletCoreAdaptersSchema.optional(),
	onEvent: WalletCoreEventHandlerSchema.optional()
});

export type WalletCoreConfigInput = z.input<typeof WalletCoreConfigSchema>;

export interface WalletCoreConfig {
	adapters: WalletCoreAdapters;
	onEvent?: WalletCoreEventHandler;
}

const HistoryPageOptionsSchema = z
	.object({
		cursor: z.string().min(1).or(z.null()).optional(),
		depth: z.number().int().min(1).max(100).optional()
	})
	.partial();

// Wallet core instance APIs -------------------------------------------------

export interface WalletCoreHistoryApi {
	fetchPage(client: UserClient, options?: HistoryPageOptions): Promise<HistoryPageResult>;
}

export interface WalletCoreBalancesApi {
	getNormalizedBalances(client: UserClient): Promise<NormalizedBalance[]>;
}

export interface WalletCoreEventsApi {
	emit(event: WalletCoreEventInput): Promise<void>;
}

export interface WalletCoreInstance {
	config: WalletCoreConfig;
	adapters: WalletCoreAdapters;
	history: WalletCoreHistoryApi;
	balances: WalletCoreBalancesApi;
	events: WalletCoreEventsApi;
}

const wrapError = (error: unknown, code: WalletCoreErrorCode, message: string): WalletCoreError => {
	if (error instanceof WalletCoreError) {
		return (error);
	}

	const details: { [key: string]: unknown } = {};

	if (error && typeof error === 'object') {
		if ('code' in error && typeof (error as { code?: unknown }).code === 'string') {
			details.causeCode = (error as { code: string }).code;
		}
		if ('message' in error && typeof (error as { message?: unknown }).message === 'string') {
			details.causeMessage = (error as { message: string }).message;
		}
	} else if (error !== undefined) {
		details.causeMessage = String(error);
	}

	return (new WalletCoreError(code, message, Object.keys(details).length ? details : undefined));
};

const normalizeHistoryOptions = (options?: HistoryPageOptions): HistoryPageOptions | undefined => {
	if (options === undefined) {
		return (undefined);
	}

	const parsed = HistoryPageOptionsSchema.safeParse(options);
	if (!parsed.success) {
		throw (new WalletCoreError('validation', 'Invalid history options', {
			issues: parsed.error.format()
		}));
	}

	return (parsed.data);
};

const normalizeEventInput = (event: WalletCoreEventInput): WalletCoreEvent => {
	const candidate: WalletCoreEvent = {
		...event,
		timestamp: event.timestamp ?? Date.now()
	} as WalletCoreEvent;

	const parsed = WalletCoreEventSchema.safeParse(candidate);
	if (!parsed.success) {
		throw (new WalletCoreError('validation', 'Invalid wallet-core event payload', {
			issues: parsed.error.format()
		}));
	}

	return (parsed.data);
};

export function createWalletCore(configInput: WalletCoreConfigInput = {}): WalletCoreInstance {
	const parsedConfig = WalletCoreConfigSchema.safeParse(configInput);

	if (!parsedConfig.success) {
		throw (new WalletCoreError('validation', 'Invalid wallet-core configuration', {
			issues: parsedConfig.error.format()
		}));
	}

	const config: WalletCoreConfig = {
		adapters: parsedConfig.data.adapters ?? {},
		onEvent: parsedConfig.data.onEvent
	};

	const emitEvent = async (event: WalletCoreEventInput): Promise<void> => {
		if (!config.onEvent) {
			return;
		}

		const normalised = normalizeEventInput(event);

		try {
			await config.onEvent(normalised);
		} catch (error) {
			throw (wrapError(error, 'internal', 'Failed to emit wallet-core event'));
		}
	};

	const historyApi: WalletCoreHistoryApi = {
		async fetchPage(client, options) {
			const normalisedOptions = normalizeHistoryOptions(options);
			try {
				return (await fetchHistoryPageInternal(client, normalisedOptions ?? {}));
			} catch (error) {
				throw (wrapError(error, 'network', 'Failed to fetch wallet history'));
			}
		}
	};

	const balancesApi: WalletCoreBalancesApi = {
		async getNormalizedBalances(client) {
			try {
				return (await getNormalizedBalancesInternal(client));
			} catch (error) {
				throw (wrapError(error, 'network', 'Failed to fetch normalized balances'));
			}
		}
	};

	return ({
		config,
		adapters: config.adapters,
		history: historyApi,
		balances: balancesApi,
		events: { emit: emitEvent }
	});
}

// Adapter test helpers ------------------------------------------------------

const STORAGE_TEST_KEY = '__wallet_core_storage_test__';
const SECURE_STORAGE_TEST_KEY = '__wallet_core_secure_storage_test__';
const DEFAULT_STORAGE_VALUE = 'wallet-core-storage-test-value';
const DEFAULT_SECURE_STORAGE_BYTES = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
const DEFAULT_NETWORK_REQUEST: { input: string; init?: NetworkRequestInit } = {
	input: 'data:application/json,%7B%22walletCoreTest%22%3Atrue%7D'
};

const toUint8Array = (value: Uint8Array | number[]): Uint8Array =>
	value instanceof Uint8Array ? value : Uint8Array.from(value);

const areUint8ArraysEqual = (a: Uint8Array, b: Uint8Array): boolean => {
	if (a.length !== b.length) {
		return (false);
	}
	for (let index = 0; index < a.length; index += 1) {
		if (a[index] !== b[index]) {
			return (false);
		}
	}
	return (true);
};

const jsonEqual = (a: unknown, b: unknown): boolean => {
	try {
		return (JSON.stringify(a) === JSON.stringify(b));
	} catch {
		return (false);
	}
};

export interface StorageAdapterTestOptions {
	sampleKey?: string;
	sampleValue?: unknown;
}

export async function testStorageAdapter(
	adapter: StorageAdapter,
	options: StorageAdapterTestOptions = {}
): Promise<void> {
	const key = options.sampleKey ?? `${STORAGE_TEST_KEY}:${Date.now()}`;
	const value = options.sampleValue ?? DEFAULT_STORAGE_VALUE;

	await adapter.remove(key).catch(() => undefined);
	await adapter.set(key, value);

	const fetched = await adapter.get(key);
	if (fetched !== value) {
		throw (new WalletCoreError('internal', 'StorageAdapter failed read-after-write test', {
			expected: value,
			received: fetched
		}));
	}

	await adapter.remove(key);
	const removed = await adapter.get(key);
	if (removed !== undefined) {
		throw (new WalletCoreError('internal', 'StorageAdapter failed removal test', {
			value: removed
		}));
	}
}

export interface SecureStorageAdapterTestOptions {
	sampleKey?: string;
	sampleValue?: Uint8Array | number[];
}

export async function testSecureStorageAdapter(
	adapter: SecureStorageAdapter,
	options: SecureStorageAdapterTestOptions = {}
): Promise<void> {
	const key = options.sampleKey ?? `${SECURE_STORAGE_TEST_KEY}:${Date.now()}`;
	const value = toUint8Array(options.sampleValue ?? DEFAULT_SECURE_STORAGE_BYTES);

	await adapter.remove(key).catch(() => undefined);
	await adapter.set(key, value);

	const fetched = await adapter.get(key);
	if (!(fetched instanceof Uint8Array) || !areUint8ArraysEqual(fetched, value)) {
		throw (new WalletCoreError('internal', 'SecureStorageAdapter failed round-trip test', {
			expectedLength: value.length,
			receivedLength: fetched instanceof Uint8Array ? fetched.length : null
		}));
	}

	await adapter.remove(key);
	const removed = await adapter.get(key);
	if (removed !== null) {
		throw (new WalletCoreError('internal', 'SecureStorageAdapter failed removal test', {
			value: removed
		}));
	}
}

export interface CryptoAdapterTestOptions {
	length?: number;
}

export async function testCryptoAdapter(
	adapter: CryptoAdapter,
	options: CryptoAdapterTestOptions = {}
): Promise<void> {
	const length = Math.max(1, options.length ?? 32);
	const first = await adapter.randomBytes(length);
	const second = await adapter.randomBytes(length);

	if (!(first instanceof Uint8Array) || first.length !== length) {
		throw (new WalletCoreError('internal', 'CryptoAdapter returned invalid byte array length', {
			expected: length,
			received: first.length
		}));
	}

	if (!(second instanceof Uint8Array) || second.length !== length) {
		throw (new WalletCoreError('internal', 'CryptoAdapter second call returned invalid byte array length', {
			expected: length,
			received: second.length
		}));
	}

	if (areUint8ArraysEqual(first, second)) {
		throw (new WalletCoreError('security', 'CryptoAdapter produced identical random sequences'));
	}
}

export interface NetworkAdapterTestOptions {
	request?: { input: string; init?: NetworkRequestInit };
	expectedStatus?: number;
	validateResponse?: (response: NetworkResponse) => Promise<void> | void;
}

export async function testNetworkAdapter(
	adapter: NetworkAdapter,
	options: NetworkAdapterTestOptions = {}
): Promise<void> {
	const request = options.request ?? DEFAULT_NETWORK_REQUEST;
	const response = await adapter.fetch(request.input, request.init);

	if (typeof response.ok !== 'boolean' || typeof response.status !== 'number') {
		throw (new WalletCoreError('internal', 'NetworkAdapter returned invalid response metadata'));
	}
	if (typeof response.json !== 'function' || typeof response.text !== 'function') {
		throw (new WalletCoreError('internal', 'NetworkAdapter response missing json/text helpers'));
	}

	if (options.expectedStatus !== undefined && response.status !== options.expectedStatus) {
		throw (new WalletCoreError('network', 'NetworkAdapter status mismatch', {
			expected: options.expectedStatus,
			received: response.status
		}));
	}

	if (options.validateResponse) {
		await options.validateResponse(response);
		return;
	}

	try {
		const payload = await response.json();
		const isExpectedPayload = isRecord(payload) && (payload as { walletCoreTest?: unknown }).walletCoreTest === true;
		if (!isExpectedPayload) {
			throw (new WalletCoreError('network', 'NetworkAdapter returned unexpected payload', {
				payload
			}));
		}
	} catch (error) {
		throw (wrapError(error, 'network', 'NetworkAdapter failed to decode JSON payload'));
	}
}

export interface MessagingAdapterTestOptions {
	request: { method: string; params?: unknown };
	expectedResponse?: unknown;
	validateResponse?: (response: unknown) => Promise<void> | void;
}

export async function testMessagingAdapter(
	adapter: MessagingAdapter,
	options: MessagingAdapterTestOptions
): Promise<void> {
	if (!options?.request) {
		throw (new WalletCoreError('validation', 'testMessagingAdapter requires a request option'));
	}

	const response = await adapter.send(options.request);

	if (options.validateResponse) {
		await options.validateResponse(response);
		return;
	}

	if (options.expectedResponse !== undefined) {
		const matches = options.expectedResponse === response || jsonEqual(options.expectedResponse, response);
		if (!matches) {
			throw (new WalletCoreError('policy', 'MessagingAdapter returned unexpected response', {
				expected: options.expectedResponse,
				received: response
			}));
		}
		return;
	}

	if (response === undefined) {
		throw (new WalletCoreError('policy', 'MessagingAdapter returned undefined response without validation'));
	}
}

export * from './keeta-sdk';

export * from './network';

// Amount formatting and parsing utilities
export * from './amount';

export * from './intents';

// Token metadata utilities
export * from './token';
export * from './profile';

// Messaging
export * from './messaging/types';
export * from './messaging/crypto';
export * from './messaging/v4-envelope';
export * from './messaging/secure-message';
export * from './messaging/quick-message';

// General utilities
export * from './utils';
