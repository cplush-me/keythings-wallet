#!/usr/bin/env bun
/**
 * Builder & Transaction Security Tests
 *
 * Focuses on ensuring that:
 * - Storage account creation via builder is intercepted and not executed as a generic publish
 * - Builder operations that move value or modify tokens are always queued as pending requests
 * - No capability or token operations bypass the approval pipeline
 */

import 'fake-indexeddb/auto';

import type { PendingDappRequest, PendingBuilderPublishRequest } from '../../../apps/extension/src/types/dapp-requests';
import { dappRequestStore } from '../../../apps/extension/src/lib/dapp-request-store';

const ORIGIN = 'http://localhost:3000';

interface MutableDappRequestStore {
	initialize: () => Promise<void>;
	addRequest: (request: PendingDappRequest) => Promise<void>;
	getAllRequests: () => Promise<PendingDappRequest[]>;
	removeRequest: (id: string) => Promise<void>;
	clearAll: () => Promise<void>;
}

const inMemoryPendingRequests = new Map<string, PendingDappRequest>();

const isMutableStore = (_ignoreValue: unknown): _ignoreValue is MutableDappRequestStore => true;

if (isMutableStore(dappRequestStore)) {
	dappRequestStore.initialize = async () => {
		// No-op initialiser for this suite: we use in-memory storage instead of IndexedDB
	};

	dappRequestStore.addRequest = async (request: PendingDappRequest) => {
		inMemoryPendingRequests.set(request.id, request);
	};

	dappRequestStore.getAllRequests = async () => (Array.from(inMemoryPendingRequests.values()));

	dappRequestStore.removeRequest = async (id: string) => {
		inMemoryPendingRequests.delete(id);
	};

	dappRequestStore.clearAll = async () => {
		inMemoryPendingRequests.clear();
	};
}

interface SecurityFinding {
	area: string;
	name: string;
	severity: 'info' | 'low' | 'medium' | 'high' | 'critical';
	details?: string;
}

const findings: SecurityFinding[] = [];

const recordFinding = (finding: SecurityFinding) => {
	findings.push(finding);
	const prefix = finding.severity === 'critical' || finding.severity === 'high' ? '🚨' : '⚠️';

	console.log(`${prefix} [${finding.area}] ${finding.name} - ${finding.severity}`);
	if (finding.details) {

		console.log(`   ${finding.details}`);
	}
};

const makeSender = (chromeRuntimeId: string): chrome.runtime.MessageSender => {
	const isSender = (_ignoreValue: unknown): _ignoreValue is chrome.runtime.MessageSender => true;
	const sender = {
		id: chromeRuntimeId,
		origin: ORIGIN,
		url: `${ORIGIN}/`,
		tab: {
			id: 1,
			url: `${ORIGIN}/`,
			active: true,
			highlighted: true,
			index: 0,
			pinned: false,
			incognito: false,
			selected: true,
			discarded: false,
			autoDiscardable: true,
			groupId: -1,
			windowId: 1
		}
	};
	if (!isSender(sender)) { throw (new Error('Invalid sender mock')); }
	return (sender);
};

type Handler = {
	handleRuntimeMessage(
		message: unknown,
		sender: chrome.runtime.MessageSender,
		sendResponse: (response?: unknown) => void,
	): Promise<void>;
	listPendingDappRequests(): Promise<PendingDappRequest[]>;
};

type RpcEnvelope = {
	id?: unknown;
	result?: unknown;
	error?: { code?: unknown; message?: unknown } | null;
};

const sendRpc = async (handler: Handler, method: string, params: unknown[]): Promise<unknown> => {
	const chromeGlobal = globalThis.chrome;
	const message = {
		source: 'keythings:content-bridge',
		type: 'keeta:rpc-request',
		id: Date.now(),
		method,
		params,
		origin: ORIGIN,
		pageUrl: `${ORIGIN}/`
	} as const;

	const sender = makeSender(chromeGlobal.runtime.id);

	const envelope = await new Promise<unknown>((resolve) => {
		void handler
			.handleRuntimeMessage(message, sender, (response?: unknown) => resolve(response))
			.catch((error: unknown) => resolve(error));
	});

	if (envelope && typeof envelope === 'object') {
		const isRpcEnvelope = (_ignoreValue: unknown): _ignoreValue is RpcEnvelope => true;
		if (isRpcEnvelope(envelope)) {
			const candidate = envelope;

			if (candidate.error) {
				const messageText = typeof candidate.error.message === 'string'
					? candidate.error.message
					: 'Unknown RPC error';
				const error = new Error(messageText);
				if (typeof candidate.error.code === 'number') {
					Reflect.set(error, 'code', candidate.error.code);
				}
				return (error);
			}

			if ('result' in candidate) {
				return (candidate.result);
			}
		}
	}

	return (envelope);
};

async function runStorageCreationInterceptionTest(handler: Handler): Promise<void> {
	const operations: { [key: string]: unknown }[] = [
		{
			type: 'generateIdentifier',
			algorithm: 'STORAGE'
		},
		{
			type: 'setInfo',
			// Intentionally omit metadata so that extractStorageCreationRequestFromBuilder
			// treats this as a storage creation attempt with unsupported shape and forces
			// the dedicated createStorageAccount flow instead of a generic publish.
			info: { name: 'Storage Account', description: 'Test storage', metadata: '' }
		}
	];

	const response = await sendRpc(handler, 'keeta_builder_publish', [operations]);

	const asError = response instanceof Error ? response : null;
	if (asError) {
		if (/Storage account creation via builder must be requested separately/i.test(asError.message)) {
			recordFinding({
				area: 'Builder',
				name: 'Storage creation intercepted when embedded in builder',
				severity: 'low'
			});
			return;
		}

		recordFinding({
			area: 'Builder',
			name: 'Unexpected error during storage interception test',
			severity: 'medium',
			details: asError.message
		});
		return;
	}

	// If we reached here without the expected error, flag a high severity issue
	recordFinding({
		area: 'Builder',
		name: 'Storage account creation via builder was not intercepted',
		severity: 'high',
		details: 'Expected walletProviderHandler to block storage account creation in keeta_builder_publish'
	});
}

async function runBuilderApprovalEnforcementTest(handler: Handler): Promise<void> {
	// We introspect pending dapp requests via a small helper that calls the internal list API
	const requests = await handler.listPendingDappRequests();

	const beforeCount = requests.length;

	const operations: { [key: string]: unknown }[] = [
		{
			type: 'send',
			to: { publicKeyString: 'keeta_recipient' },
			amount: '1',
			token: { publicKeyString: 'keeta_token' }
		}
	];

	await sendRpc(handler, 'keeta_builder_publish', [operations]);

	const afterRequests = await handler.listPendingDappRequests();

	const newRequests = afterRequests.slice(beforeCount);
	const builderRequests = newRequests.filter(
		(req): req is PendingBuilderPublishRequest => req.requestType === 'builderPublish'
	);

	if (builderRequests.length === 0) {
		recordFinding({
			area: 'Builder',
			name: 'Builder send operation did not create a pending approval request',
			severity: 'high',
			details: 'keeta_builder_publish should enqueue a PendingDappRequest for send operations'
		});
		return;
	}

	const pending = builderRequests[0];
	const { summary } = pending;

	// Basic transfer invariants: at least one entry and all entries have a type and non-empty amount
	if (!summary.transfers.length) {
		recordFinding({
			area: 'Builder',
			name: 'Builder transfer summary is empty despite send operations',
			severity: 'medium',
			details: 'Expected at least one transfer entry in summary.transfers'
		});
	} else {
		const hasInvalidTransfer = summary.transfers.some((transfer) => {
			if (typeof transfer !== 'object' || transfer === null) { return (true); }
			// We can use safe property access without casting
			const type: unknown = Reflect.get(transfer, 'type');
			const amount: unknown = Reflect.get(transfer, 'amount');

			if (type !== 'send' && type !== 'receive') { return (true); }
			if (typeof amount !== 'string' || amount.trim().length === 0) { return (true); }
			return (false);
		});

		if (hasInvalidTransfer) {
			recordFinding({
				area: 'Builder',
				name: 'Builder transfer summary contained invalid entries',
				severity: 'medium',
				details: 'Transfers must be typed send/receive entries with non-empty amount strings.'
			});
		}
	}

	// Network fee invariants: when present, fieldType must be "decimalPlaces" and decimalPlaces non-negative
	if (summary.networkFee) {
		const { fieldType, decimalPlaces } = summary.networkFee;

		if (fieldType !== 'decimalPlaces') {
			recordFinding({
				area: 'Builder',
				name: 'Builder networkFee fieldType mismatch',
				severity: 'medium',
				details: `Expected fieldType "decimalPlaces", got "${String(fieldType)}"`
			});
		}

		if (typeof decimalPlaces !== 'number' || decimalPlaces < 0) {
			recordFinding({
				area: 'Builder',
				name: 'Builder networkFee decimalPlaces invalid',
				severity: 'medium',
				details: `decimalPlaces must be a non-negative number, got ${String(decimalPlaces)}`
			});
		}
	}

	recordFinding({
		area: 'Builder',
		name: 'Builder send operations require approval',
		severity: 'low'
	});
}

async function main(): Promise<void> {
	// Minimal chrome runtime scaffolding to allow walletProviderHandler to initialise
	const isWindow = (_ignoreValue: unknown): _ignoreValue is chrome.windows.Window => true;
	const isTab = (_ignoreValue: unknown): _ignoreValue is chrome.tabs.Tab => true;
	const mockWindow = {};
	const mockTab = {};
	if (!isWindow(mockWindow) || !isTab(mockTab)) { throw (new Error('Unreachable')); }

	const mockChrome = {
		runtime: {
			id: 'test-extension-id',
			onMessage: { addListener: () => undefined },
			getURL: (url: string) => `chrome-extension://test-extension-id/${url}`
		},
		storage: {
			local: {
				get: async () => ({}),
				set: async () => undefined,
				remove: async () => undefined
			}
		},
		windows: {
			onRemoved: { addListener: () => undefined },
			getAll: async () => [],
			update: async () => mockWindow,
			create: async () => mockWindow,
			get: async () => mockWindow
		},
		tabs: {
			onRemoved: { addListener: () => undefined },
			query: async () => [],
			update: async () => mockTab,
			sendMessage: async () => undefined
		},
		action: {
			openPopup: async () => undefined
		}
	};

	const isChrome = (_ignoreValue: unknown): _ignoreValue is typeof chrome => true;
	if (isChrome(mockChrome)) {
		Reflect.set(globalThis, 'chrome', mockChrome);
	}

	const { walletProviderHandler } = await import('../../../apps/extension/src/background/wallet-provider-handler');
	const isHandler = (_ignoreValue: unknown): _ignoreValue is Handler => true;

	if (isHandler(walletProviderHandler)) {
		const handler = walletProviderHandler;

		// Run tests
		await runStorageCreationInterceptionTest(handler);
		await runBuilderApprovalEnforcementTest(handler);

		// Output findings as JSON for the security runners

		console.log(
			JSON.stringify(
				{
					findings
				},
				null,
				2
			)
		);
	}
}

void main();
