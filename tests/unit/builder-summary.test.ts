import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type {
	BuilderNetworkFeeSummary,
	BuilderSummaryWarning,
	BuilderTokenMetadata,
	PendingBuilderPublishRequest
} from '../../apps/extension/src/types/dapp-requests';

interface BuilderTestHarness {
	buildBuilderPendingRequestPayload(operations: { [key: string]: unknown }[]): Promise<{
		operations: PendingBuilderPublishRequest['operations'];
		summary: PendingBuilderPublishRequest['summary'];
	}>;
	estimateBuilderNetworkFee(
		operations: { [key: string]: unknown }[],
		warnings: BuilderSummaryWarning[]
	): Promise<BuilderNetworkFeeSummary | null>;
	getKeetaTokenMetadata(tokenAddress: string): Promise<BuilderTokenMetadata | null>;
}

let handler: BuilderTestHarness;

const makeBuilderTokenMetadata = (
	overrides: Partial<BuilderTokenMetadata> = {}
): BuilderTokenMetadata => ({
	decimalPlaces: 9,
	fieldType: 'decimalPlaces',
	name: 'Keeta',
	ticker: 'KTA',
	fullMetadata: '{}',
	metadata: '{}',
	...overrides
});

beforeAll(async () => {
	// Helper type guards to avoid "as" assertions
	const isWindow = (_ignoreValue: unknown): _ignoreValue is chrome.windows.Window => true;
	const isTab = (_ignoreValue: unknown): _ignoreValue is chrome.tabs.Tab => true;

	const mockWindow = { id: 1 };
	if (!isWindow(mockWindow)) { throw (new Error('Unreachable')); }

	const mockTab = { id: 1 };
	if (!isTab(mockTab)) { throw (new Error('Unreachable')); }

	// Minimal chrome runtime scaffolding to allow walletProviderHandler to initialise
	const mockChrome = {
		runtime: {
			id: 'test-extension-id',
			onMessage: { addListener: () => undefined },
			getURL: (url: string) => `chrome-extension://test-extension-id/${url}`,
			sendMessage: (_message: unknown, callback?: (response: unknown) => void) => {
				const defaultState = {
					session: null,
					lockTimeoutMs: 0,
					hasMnemonic: false,
					hasUnlockedSeed: false
				};
				let response: unknown = { ok: true };
				if (typeof _message === 'object' && _message !== null) {
					const type: unknown = Reflect.get(_message, 'type');
					if (typeof type === 'string') {
						if (type === 'keeta:session:get-state') {
							response = { ok: true, state: defaultState };
						} else if (type === 'keeta:session:get-secrets') {
							response = { ok: true, state: defaultState, secrets: { mnemonic: null, unlockedSeed: null }};
						}
					}
				}
				callback?.(response);
				return(undefined);
			},
			lastError: undefined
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

	vi.stubGlobal('chrome', mockChrome);

	const module = await import('../../apps/extension/src/background/wallet-provider-handler');

	// Type guard to satisfy linter without "as" assertions
	const asBuilderTestHarness = (_ignoreValue: unknown): _ignoreValue is BuilderTestHarness => true;

	if (asBuilderTestHarness(module.walletProviderHandler)) {
		handler = module.walletProviderHandler;
	}
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('builder pending request summary', () => {
	it('builds summary with send/receive operations, transfers, and network fee', async () => {
		const operations: { [key: string]: unknown }[] = [
			{
				type: 'send',
				to: { publicKeyString: 'keeta_recipient' },
				amount: '1.25',
				token: { publicKeyString: 'keeta_token' },
				tokenMetadata: makeBuilderTokenMetadata()
			},
			{
				type: 'receive',
				from: { publicKeyString: 'keeta_sender' },
				amount: '5',
				token: { publicKeyString: 'keeta_token' },
				tokenMetadata: makeBuilderTokenMetadata()
			}
		];

		const networkFee: BuilderNetworkFeeSummary = {
			amount: '1000',
			formatted: '0.000001000 KTA',
			token: 'keeta_token',
			decimalPlaces: 9,
			fieldType: 'decimalPlaces',
			ticker: 'KTA'
		};

		vi.spyOn(handler, 'estimateBuilderNetworkFee').mockResolvedValue(networkFee);

		vi.spyOn(handler, 'getKeetaTokenMetadata').mockImplementation(async () => (
			makeBuilderTokenMetadata()
		));

		const result = await handler.buildBuilderPendingRequestPayload(operations);

		expect(result.operations).toHaveLength(2);
		expect(result.operations[0]).toMatchObject({
			type: 'send',
			to: 'keeta_recipient',
			amount: '1.25',
			token: 'keeta_token'
		});
		expect(result.operations[1]).toMatchObject({
			type: 'receive',
			amount: '5',
			token: 'keeta_token'
		});

		const { summary } = result;
		expect(summary.hasSendOperations).toBe(true);
		expect(summary.hasReceiveOperations).toBe(true);
		expect(summary.totalOperations).toBe(2);

		expect(summary.sendOperations).toHaveLength(1);
		expect(summary.sendOperations[0]).toMatchObject({
			to: 'keeta_recipient',
			amount: '1.25',
			token: 'keeta_token'
		});
		expect(summary.sendOperations[0].tokenMetadata).toEqual(
			expect.objectContaining({ ticker: 'KTA', decimalPlaces: 9 })
		);

		expect(summary.receiveOperations).toHaveLength(1);
		expect(summary.receiveOperations[0]).toMatchObject({
			from: 'keeta_sender',
			amount: '5',
			token: 'keeta_token'
		});

		expect(summary.transfers).toHaveLength(2);
		expect(summary.transfers.map((t) => t.type)).toEqual(['send', 'receive']);

		expect(summary.networkFee).toEqual(networkFee);
		expect(summary.warnings).toEqual([]);
	});

	it('throws when builder operations payload is structurally invalid', async () => {
		const invalidOps: { [key: string]: unknown }[] = [
			{ notype: true }
		];
		await expect(
			handler.buildBuilderPendingRequestPayload(invalidOps)
		).rejects.toBeInstanceOf(Error);
	});

	it('records TOKEN_METADATA_MISSING warning when token metadata cannot be loaded', async () => {
		const operations: { [key: string]: unknown }[] = [
			{
				type: 'send',
				to: { publicKeyString: 'keeta_recipient' },
				amount: '1',
				token: { publicKeyString: 'keeta_token' }
			}
		];

		vi.spyOn(handler, 'estimateBuilderNetworkFee').mockResolvedValue(null);
		vi.spyOn(handler, 'getKeetaTokenMetadata').mockResolvedValue(null);

		const result = await handler.buildBuilderPendingRequestPayload(operations);

		expect(result.summary.warnings.some((warning) => warning.code === 'TOKEN_METADATA_MISSING')).toBe(true);
	});
});
