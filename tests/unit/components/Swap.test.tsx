import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import Swap from '~/popup/Swap';
import { useKeeta } from '~/lib/keeta-provider';

// Mock dependencies
vi.mock('~/lib/keeta-provider', () => ({
	useKeeta: vi.fn()
}));

vi.mock('@keetanetwork/anchor', () => ({
	FX: {
		Client: class {
			getEstimate = vi.fn().mockResolvedValue({
				outputFormatted: '100',
				rate: '1'
			})
		}
	}
}));

// Mock KeetaNet Client (Likely used)
vi.mock('@keetanetwork/keetanet-client', () => {
	class MockPermissions {
		public base: { flags: string[] };
		constructor(flags: string[] = []) {
			this.base = { flags };
		}

		static FromAcceptedTypes(value: unknown): MockPermissions {
			if (value instanceof MockPermissions) {
				return(value);
			}
			if (Array.isArray(value) && value.every((flag) => typeof flag === 'string')) {
				return(new MockPermissions(value));
			}
			if (Array.isArray(value) && Array.isArray(value[0])) {
				return(new MockPermissions((value[0] as unknown[]).filter((flag): flag is string => typeof flag === 'string')));
			}
			return(new MockPermissions([]));
		}

		static BaseSet = {
			Create: (flags: string[]) => flags
		};
	}

	const isAccountLike = (value: unknown): value is { publicKeyString?: { get?: () => string }} =>
		typeof value === 'object' && value !== null && 'publicKeyString' in value;

	return({
		lib: {
			Block: {
				AdjustMethod: {
					ADD: 'ADD',
					SUBTRACT: 'SUBTRACT',
					SET: 'SET'
				}
			},
			Account: {
				AccountKeyAlgorithm: {
					TOKEN: 'TOKEN',
					STORAGE: 'STORAGE',
					NETWORK: 'NETWORK',
					MULTISIG: 'MULTISIG',
					ECDSA_SECP256K1: 'ECDSA_SECP256K1',
					ED25519: 'ED25519',
					ECDSA_SECP256R1: 'ECDSA_SECP256R1'
				},
				isInstance: vi.fn((value: unknown) => isAccountLike(value)),
				toPublicKeyString: vi.fn((value: unknown) => {
					if (typeof value === 'string') {
						return(value);
					}
					if (isAccountLike(value) && typeof value.publicKeyString?.get === 'function') {
						return(value.publicKeyString.get());
					}
					return('valid');
				}),
				fromPublicKeyString: vi.fn((value: string) => ({
					publicKeyString: { get: () => value },
					publicKey: { toString: () => value },
					keyType: 'TOKEN'
				}))
			},
			Permissions: MockPermissions,
			Utils: {
				Buffer: { EncodeBase64: vi.fn() }
			}
		}
	});
});

vi.mock('~/lib/use-token-balance', () => ({
	useTokenBalance: vi.fn(() => 1000n)
}));

vi.mock('~/lib/token-service', () => ({
	useTokenService: vi.fn(() => ({
		tokens: [
			{ token: 'token_a', ticker: 'TKA', balance: 100n },
			{ token: 'token_b', ticker: 'TKB', balance: 0n }
		],
		getTokenMetadata: vi.fn(),
		isLoading: false
	})),
	processTokenMetadata: vi.fn(),
	useBaseTokenInfo: vi.fn(() => ({ name: 'Keeta', ticker: 'KTA', decimalPlaces: 9 }))
}));

vi.mock('~/lib/keeta-amount-utils', () => ({
	formatKtaAmount: vi.fn(() => '10'),
	getTokenIconFromMetadata: vi.fn(),
	createFallbackTokenIcon: vi.fn(),
	getBaseTokenIcon: vi.fn(),
	getTokenIconDataUrl: vi.fn(),
	formatTokenAmountWithCommas: vi.fn(() => '10.00'),
	parseDecimalStringToBigInt: vi.fn(() => 10n)
}));

// Mock ui-security to bypass resolution/logic
vi.mock('~/lib/ui-security', () => ({
	sanitizeUserInput: vi.fn((val) => val),
	sanitizeAndReportInput: vi.fn((val) => val),
	detectAndReportFormTampering: vi.fn(() => false)
}));
vi.mock('~/lib/security-monitor', () => ({
	securityMonitor: { recordEvent: vi.fn(), logEvent: vi.fn() }
}));

vi.mock('~/lib/settings', () => ({
	getWalletSettings: vi.fn().mockResolvedValue({ requirePasswordPerTransaction: false }),
	saveWalletSettings: vi.fn()
}));

const emptyArray: any[] = [];
const emptySet = new Set();

// Mock new TanStack Query hooks
vi.mock('~/lib/use-resolver-tokens', () => ({
	useResolverTokens: vi.fn(() => ({ resolverSupportedTokens: emptySet }))
}));

vi.mock('~/lib/swap-hooks', () => ({
	useResolversQuery: vi.fn(() => ({ data: emptyArray })),
	useWalletSettingsQuery: vi.fn(() => ({ data: { requirePasswordPerTransaction: false }})),
	usePossibleConversionsQuery: vi.fn(() => ({ data: emptyArray })),
	useSwapEstimateQuery: vi.fn(() => ({ data: null, isFetching: false }))
}));

vi.mock('~/lib/use-swap-tradeable-tokens', () => ({
	useSwapTradeableTokens: vi.fn(() => ({
		allTradeableTokens: emptyArray,
		validSourceAddresses: emptySet,
		isLoading: false
	}))
}));

// Mock sub-components
vi.mock('@keythings/extension-ui', () => ({
	Button: (props: any) => <button {...props}>{props.children}</button>,
	Input: (props: any) => <input {...props} />,
	SwapCard: (props: any) => <div data-testid="swap-card">{props.label}</div>,
	BackButton: (props: any) => <button {...props}>Back</button>
}));
vi.mock('~/popup/components/PopupPageHeader', () => ({ PopupPageHeader: ({ title }: any) => <h1>{title}</h1> }));
vi.mock('~/popup/components/ActionButton', () => ({ default: (props: any) => <button {...props}>{props.children}</button> }));


describe('Swap Component', () => {
	const mockOnNavigate = vi.fn();

	beforeEach(() => {
		vi.clearAllMocks();
		(useKeeta as any).mockReturnValue({
			account: { publicKey: { toString: () => 'user_addr' }},
			balance: 1000n,
			client: {},
			network: 'test',
			unlockSession: vi.fn().mockResolvedValue({ success: true })
		});
	});

	it('renders swap interface inputs', async () => {
		// Swap invalidates the balance query after a swap, so it needs a client
		// in context the same way the popup provides one.
		render(
			<QueryClientProvider client={new QueryClient()}>
				<Swap onBack={mockOnNavigate} tokens={[]} />
			</QueryClientProvider>
		);

		await waitFor(() => {
			// Check specific text in Swap page
			expect(screen.getByRole('heading', { name: /Swap tokens/i })).toBeInTheDocument();
		});
	});
});
