/**
 * Shared types for the Keeta in-page provider bridge.
 * The provider implementation lives in the injected page script so it can
 * execute in the website's JavaScript context without direct access to
 * extension APIs.
 */

import { Schema } from 'effect';
import type { KeetaNetworkName as WalletCoreKeetaNetworkName } from '@keetanetwork/wallet-core';

export type KeetaNetworkName = WalletCoreKeetaNetworkName;

export const KEYTHINGS_INPAGE_BRIDGE_TARGET = 'keythings:inpage-provider';
export const KEYTHINGS_CONTENT_BRIDGE_TARGET = 'keythings:content-script';
export const KEYTHINGS_INPAGE_PROVIDER_ID = '__KEYTHINGS_INPAGE_PROVIDER__';

export const BRIDGE_MESSAGE_ORIGIN = 'same-origin';

export const BRIDGE_REQUEST_TIMEOUT_MS = 120_000;

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

export const defaultState: KeetaProviderState = {
	isConnected: false,
	isUnlocked: false,
	isLocked: true,
	chainId: '',
	selectedAddress: null,
	network: 'test'
};

export interface KeetaProviderState {
	isConnected: boolean;
	isUnlocked: boolean;
	isLocked: boolean;
	chainId: string;
	selectedAddress: string | null;
	network: KeetaNetworkName;
}

export type KeetaCapability = 'read' | 'sign' | 'transact' | 'network';

export type TransactionRiskAssessment = {
	level: 'low' | 'medium' | 'high';
	message: string;
};

export type KeetaTransactionOperation = {
	type: string;
	tokenAddress?: string;
	amount?: string;
	info?: { [key: string]: unknown };
};

export interface KeetaTransaction {
	to: string;
	from?: string;
	amount: string;
	token?: string;
	data?: string;
	gasLimit?: string;
	nonce?: string;
	operations?: readonly KeetaTransactionOperation[];
}

export const CAPABILITY_TOKEN_REFRESH_WINDOW_MS = 3_600_000; // 1 hour
export const CapabilityTokenSchema = Schema.Struct({
	capability: Schema.Union(
		Schema.Literal('read'),
		Schema.Literal('sign'),
		Schema.Literal('transact'),
		Schema.Literal('network')
	),
	token: Schema.String.pipe(Schema.minLength(1)),
	grantedAt: Schema.Number.pipe(Schema.int()),
	expiresAt: Schema.NullOr(Schema.Number.pipe(Schema.int()))
});
export type CapabilityToken = Schema.Schema.Type<typeof CapabilityTokenSchema>;

/**
 * Request arguments for the provider.
 */
export interface RequestArguments {
	method: string;
	params?: unknown[];
}

export interface KeetaTransaction {
	to: string;
	from?: string;
	amount: string;
	token?: string;
	data?: string;
	gasLimit?: string;
	nonce?: string;
	operations?: readonly KeetaTransactionOperation[];
}

export interface KeetaNetwork {
	chainId: string;
	name: string;
	rpcUrl: string;
	blockExplorerUrl: string;
}

export interface KeetaUserClient {
	initBuilder(): unknown;
	publishBuilder(builder: unknown): Promise<unknown>;
	[key: string]: unknown;
}

export interface KeetaProvider {
	readonly isKeeta: true;
	readonly isAvailable: true;
	readonly isConnected: boolean;
	readonly selectedAddress: string | null;
	readonly network: KeetaNetworkName;
	readonly chainId: string;

	request(args: RequestArguments): Promise<unknown>;
	send(method: string, params?: unknown[]): Promise<unknown>;

	on(event: string, listener: (...args: unknown[]) => void): void;
	removeListener(event: string, listener: (...args: unknown[]) => void): void;
	removeAllListeners(event?: string): void;

	getAccounts(): Promise<string[]>;
	requestAccounts(): Promise<string[]>;
	getBalance(address?: string): Promise<string>;
	getAllBalances(): Promise<unknown[]>;
	getNormalizedBalances(): Promise<unknown[]>;
	signMessage(message: string): Promise<string>;
	requestCapabilities(capabilities: KeetaCapability[]): Promise<CapabilityToken[]>;
	refreshCapabilities(capabilities?: KeetaCapability[]): Promise<CapabilityToken[]>;
	getNetwork(): Promise<KeetaNetwork>;
	switchNetwork(network: KeetaNetworkName): Promise<void>;
	getUserClient(): Promise<KeetaUserClient>;
	createUserClient(): Promise<KeetaUserClient>;
	getBaseToken(): Promise<unknown>;
	listStorageAccountsByOwner(owner: string): Promise<unknown[]>;
	getAccountInfo(address: string): Promise<unknown>;
	getAccountState(account: string): Promise<unknown>;
	isLocked(): Promise<boolean | null>;
}

export interface KeetaError extends Error {
	code: number;
	data?: unknown;
}

export interface SerializedKeetaError extends Error {
	code: number;
	data?: unknown;
}

export const KETA_ERROR_CODES = {
	USER_REJECTED_REQUEST: 4001,
	UNAUTHORIZED: 4100,
	UNSUPPORTED_METHOD: 4200,
	RATE_LIMITED: 4290,
	DISCONNECTED: 4900,
	CHAIN_DISCONNECTED: 4901,
	UNKNOWN_ERROR: 5000,
	BALANCE_UNAVAILABLE: 5100
} as const;

export const NETWORK_CHAIN_IDS: { [key in KeetaNetworkName]: string } = {
	test: '0x1',
	main: '0x3'
};

export type InpageToContentMessage =
	| {
		target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
		type: 'init';
		id?: number;
	}
	| {
		target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
		type: 'request';
		id: number;
		method: string;
		params?: unknown[];
	};

export type ProviderEventName = 'accountsChanged' | 'chainChanged' | 'disconnect' | 'lockChanged';

export type ContentToInpageMessage =
	| {
		target: typeof KEYTHINGS_INPAGE_BRIDGE_TARGET;
		type: 'state';
		state: KeetaProviderState;
	}
	| {
		target: typeof KEYTHINGS_INPAGE_BRIDGE_TARGET;
		type: 'response';
		id: number;
		result?: unknown;
		error?: SerializedKeetaError;
	}
	| {
		target: typeof KEYTHINGS_INPAGE_BRIDGE_TARGET;
		type: 'event';
		event: ProviderEventName;
		payload?: unknown;
	};

export const InpageToContentMessageSchema = Schema.Union(
	Schema.Struct({
		target: Schema.Literal(KEYTHINGS_CONTENT_BRIDGE_TARGET),
		type: Schema.Literal('init'),
		id: Schema.optional(Schema.Number.pipe(Schema.int()))
	}),
	Schema.Struct({
		target: Schema.Literal(KEYTHINGS_CONTENT_BRIDGE_TARGET),
		type: Schema.Literal('request'),
		id: Schema.Number.pipe(Schema.int()),
		method: Schema.String.pipe(Schema.minLength(1)),
		params: Schema.optional(Schema.Array(Schema.Unknown))
	})
);

export const KeetaProviderStateSchema = Schema.Struct({
	isConnected: Schema.Boolean,
	isUnlocked: Schema.Boolean,
	isLocked: Schema.Boolean,
	chainId: Schema.String,
	selectedAddress: Schema.NullOr(Schema.String),
	network: Schema.Union(Schema.Literal('test'), Schema.Literal('main'))
});

export const ProviderEventNameSchema = Schema.Union(
	Schema.Literal('accountsChanged'),
	Schema.Literal('chainChanged'),
	Schema.Literal('disconnect'),
	Schema.Literal('lockChanged')
);

export const ContentToInpageMessageSchema = Schema.Union(
	Schema.Struct({
		target: Schema.Literal(KEYTHINGS_INPAGE_BRIDGE_TARGET),
		type: Schema.Literal('state'),
		state: KeetaProviderStateSchema
	}),
	Schema.Struct({
		target: Schema.Literal(KEYTHINGS_INPAGE_BRIDGE_TARGET),
		type: Schema.Literal('response'),
		id: Schema.Number.pipe(Schema.int()),
		result: Schema.optional(Schema.Unknown),
		error: Schema.optional(
			Schema.Struct({
				name: Schema.optional(Schema.String),
				code: Schema.Number,
				message: Schema.String,
				data: Schema.optional(Schema.Unknown)
			})
		)
	}),
	Schema.Struct({
		target: Schema.Literal(KEYTHINGS_INPAGE_BRIDGE_TARGET),
		type: Schema.Literal('event'),
		event: ProviderEventNameSchema,
		payload: Schema.optional(Schema.Unknown)
	})
);

/**
 * Background → content-script pushes. These travel over chrome.runtime and are
 * tagged with the content-script target, unlike ContentToInpageMessage which
 * travels over window.postMessage and is tagged with the in-page target. The
 * content script re-tags them before forwarding to the page.
 */
export type BackgroundToContentMessage =
	| {
		target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
		type: 'state';
		state: KeetaProviderState;
	}
	| {
		target: typeof KEYTHINGS_CONTENT_BRIDGE_TARGET;
		type: 'event';
		event: ProviderEventName;
		payload?: unknown;
	};

export const BackgroundToContentMessageSchema = Schema.Union(
	Schema.Struct({
		target: Schema.Literal(KEYTHINGS_CONTENT_BRIDGE_TARGET),
		type: Schema.Literal('state'),
		state: KeetaProviderStateSchema
	}),
	Schema.Struct({
		target: Schema.Literal(KEYTHINGS_CONTENT_BRIDGE_TARGET),
		type: Schema.Literal('event'),
		event: ProviderEventNameSchema,
		payload: Schema.optional(Schema.Unknown)
	})
);

export type BridgeMessage = InpageToContentMessage | ContentToInpageMessage;

export function isSerializedError(value: unknown): value is SerializedKeetaError {
	if (!isRecord(value)) { return (false); }
	return (typeof value.code === 'number' &&
		typeof value.message === 'string' &&
		(value.data === undefined || typeof value.data !== 'function'));
}

export function makeSerializedError(code: number, message: string, data?: unknown): SerializedKeetaError {
	const base = new Error(message);
	const error: SerializedKeetaError = {
		name: base.name,
		message: base.message,
		stack: base.stack,
		code
	};
	if (data !== undefined) {
		error.data = data;
	}
	return (error);
}

export function assertNever(value: never): never {
	throw (new Error(`Unexpected value: ${String(value)}`));
}

declare global {
	interface Window {
		keeta?: KeetaProvider;
	}
}
