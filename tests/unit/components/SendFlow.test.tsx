/* eslint-disable */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import SendFlow from '~/popup/SendFlow';
import { useKeeta } from '~/lib/keeta-provider';

// Mock dependencies
vi.mock('~/lib/keeta-provider', () => ({
    useKeeta: vi.fn()
}));

// Mock KeetaNet Client (DIRECT import in SendFlow.tsx)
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

	const isAccountLike = (value: unknown): value is { publicKeyString?: { get?: () => string } } =>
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

vi.mock('@keetanetwork/anchor', () => ({
    Anchor: vi.fn().mockImplementation(() => ({
        // proper mock implementation if needed
    })),
    AssetMovement: {
        Client: class {
            constructor() { }
            getProvidersForTransfer() { return Promise.resolve([]); }
        }
    }
}));

vi.mock('~/lib/use-token-balance', () => ({
    useTokenBalance: vi.fn(() => 500n)
}));

vi.mock('~/lib/input-validation', () => ({
    validateAddress: vi.fn((addr) => {
        if (addr === 'invalid') return false;
        return true;
    }),
    validateAmount: vi.fn(() => true)
}));

vi.mock('~/lib/keeta-amount-utils', () => ({
    parseKtaAmount: vi.fn(() => 10n),
    formatKtaAmount: vi.fn(() => '10'),
    parseDecimalStringToBigInt: vi.fn(() => 10n),
    formatTokenAmount: vi.fn(() => '10'),
    formatTokenAmountWithCommas: vi.fn(() => '10.00'),
    getTokenIconFromMetadata: vi.fn(),
    createFallbackTokenIcon: vi.fn(),
    getBaseTokenIcon: vi.fn(),
    getTokenIconDataUrl: vi.fn()
}));

vi.mock('~/lib/token-service', () => ({
    useTokenService: vi.fn(() => ({
        tokens: [],
        getTokenMetadata: vi.fn(() => null)
    })),
    processTokenMetadata: vi.fn(() => ({
        name: 'Mock Token',
        ticker: 'MOK',
        decimalPlaces: 18,
        fieldType: 'decimalPlaces',
        isMalformed: false
    })),
    useBaseTokenInfo: vi.fn(() => ({
        name: 'Keeta',
        ticker: 'KTA',
        decimalPlaces: 9
    }))
}));

vi.mock('~/lib/settings', () => ({
    getWalletSettings: vi.fn().mockResolvedValue({ requirePasswordPerTransaction: false }),
    saveWalletSettings: vi.fn()
}));

vi.mock('~/lib/wallet-info', () => ({
    getActiveWalletName: vi.fn().mockResolvedValue('My Wallet')
}));

vi.mock('~/lib/contacts', () => ({
    // Mock getContacts to return empty or mock
    getContacts: vi.fn().mockResolvedValue([])
}));

vi.mock('~/lib/use-token-operation-fee-quote', () => ({
    useTokenOperationFeeQuote: vi.fn(() => ({
        fee: '100',
        feeKta: '100 KTA',
        loading: false,
        error: null,
        isEnabled: true
    }))
}));

// Mock ui-security to bypass resolution/logic
vi.mock('~/lib/ui-security', () => ({
    sanitizeUserInput: vi.fn((val) => val),
    sanitizeAndReportInput: vi.fn((val) => val),
    detectAndReportFormTampering: vi.fn(() => false),
    enforceActionButtonSecurity: vi.fn(() => vi.fn())
}));
vi.mock('~/lib/security-monitor', () => ({
    securityMonitor: {
        recordEvent: vi.fn(),
        logEvent: vi.fn()
    }
}));
vi.mock('~/lib/use-focus-trap', () => ({
    useFocusTrap: vi.fn()
}));

// Mock sub-components
vi.mock('~/popup/components/ActionButton', () => ({ default: (props: any) => <button {...props}>{props.children}</button> }));
vi.mock('@keythings/extension-ui', () => ({
    Button: ({ fullWidth, variant, size, isLoading, ...props }: any) => <button {...props}>{props.children}</button>,
    Input: (props: any) => <input aria-label={props.placeholder} {...props} />, // Map placeholder to aria-label for easy testing if needed, or just standard
    BackButton: (props: any) => <button onClick={props.onClick}>Back</button>,
    Banner: (props: any) => <div data-testid="banner">{props.children}</div>,
    Select: (props: any) => <select {...props}>{props.children}</select>
}));
vi.mock('~/popup/components/PopupPageHeader', () => ({ PopupPageHeader: ({ title }: any) => <h1>{title}</h1> }));
vi.mock('~/popup/hooks/useSlidingPanels', () => ({
    useSlidingPanels: vi.fn(() => ({
        active: 'form',
        previous: null,
        direction: 'forward',
        animating: false,
        goTo: vi.fn()
    })),
    SLIDING_PANEL_TRANSITION_DURATION: 0
}));
vi.mock('~/popup/components/FromSelector', () => ({ FromSelector: () => <div>From Selector</div> }));
vi.mock('~/popup/components/PayoutMethodSelector', () => ({ PayoutMethodSelector: () => <div>Payout Method</div> }));
vi.mock('~/popup/components/AutoFitText', () => ({ default: ({ children }: any) => <div>{children}</div> }));

describe('SendFlow', () => {
    const mockOnBack = vi.fn();
    const mockOnReview = vi.fn();
    const mockOnClose = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        (useKeeta as any).mockReturnValue({
            account: { publicKey: { toString: () => 'sender_addr' } },
            balance: 1000n,
            client: {},
            network: 'test',
            sendTokens: vi.fn().mockResolvedValue({ hash: 'tx_hash' }),
            unlockSession: vi.fn().mockResolvedValue({ success: true })
        });
    });

    it('renders send form inputs', async () => {
        render(
            <SendFlow
                onClose={mockOnClose}
                onComplete={vi.fn()}
                onNavigateToAddContact={vi.fn()}
                onNavigateToSettings={vi.fn()}
                accountAddress="sender_addr"
                tokens={[]}
                malformedTokens={[]}
                baseTokenAddress="base_token"
            />
        );

        await waitFor(() => {
            // Updated placeholder text
            expect(screen.getByPlaceholderText(/Enter a valid Keeta address/i)).toBeInTheDocument();
        });
        expect(screen.getByPlaceholderText(/0.00/i)).toBeInTheDocument();
    });
});
