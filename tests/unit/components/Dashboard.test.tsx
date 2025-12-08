/* eslint-disable */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Dashboard from '~/popup/Dashboard';
import { useKeeta } from '~/lib/keeta-provider';

// Mock dependencies
vi.mock('~/lib/keeta-provider', () => ({
    useKeeta: vi.fn()
}));

vi.mock('~/lib/use-token-balance', () => ({
    useTokenBalance: vi.fn(() => ({
        formatBalance: vi.fn(() => '100')
    }))
}));

vi.mock('~/lib/token-service', () => ({
    useTokenService: vi.fn(() => ({
        tokens: [],
        isLoading: false,
        refreshTokens: vi.fn(),
        baseTokenAddress: 'base-token'
    })),
    processTokenMetadata: vi.fn(() => ({
        decimalPlaces: 18,
        fieldType: 'decimalPlaces',
        ticker: 'KTA',
        name: 'Keeta',
        metadata: {},
        isMalformed: false
    }))
}));

vi.mock('~/lib/keeta-amount-utils', () => ({
    formatKtaWithUsdValue: vi.fn(() => ({
        usdValue: '($10.00)',
        changeColor: 'text-green-500',
        change24h: '+1.00%'
    })),
    getTokenIconFromMetadata: vi.fn(),
    getTokenIconDataUrl: vi.fn(), // Add this!
    createFallbackTokenIcon: vi.fn(),
    getBaseTokenIcon: vi.fn(),
    fetchKtaPriceData: vi.fn().mockResolvedValue({ price: 0.1, change24h: 1 })
}));

// Mock ui-security to bypass resolution/logic
vi.mock('~/lib/ui-security', () => ({
    sanitizeUserInput: vi.fn((val) => val),
    sanitizeAndReportInput: vi.fn((val) => val),
    detectAndReportFormTampering: vi.fn(() => false),
    enforceActionButtonSecurity: vi.fn()
}));
vi.mock('~/lib/security-monitor', () => ({
    securityMonitor: { recordEvent: vi.fn(), logEvent: vi.fn() }
}));
vi.mock('~/lib/settings', () => ({
    saveWalletSettings: vi.fn(),
    getWalletSettings: vi.fn().mockResolvedValue({})
}));

// Mock ALL sub-components to isolate Dashboard logic
vi.mock('~/popup/components/BottomNavbar', () => ({ default: () => <div data-testid="bottom-navbar">Bottom Nav</div> }));
vi.mock('~/popup/SendFlow', () => ({ default: () => <div data-testid="send-flow">Send Flow</div> }));
vi.mock('~/popup/Swap', () => ({ default: () => <div data-testid="swap-page">Swap Page</div> }));
vi.mock('~/popup/ManageStorage', () => ({ default: () => <div data-testid="manage-storage">Manage Storage</div> }));
vi.mock('~/popup/Profile', () => ({ default: () => <div data-testid="profile-page">Profile</div> }));
vi.mock('~/popup/Certificates', () => ({ default: () => <div data-testid="certificates-page">Certificates</div> }));
vi.mock('~/popup/Settings', () => ({ default: () => <div data-testid="settings-page">Settings</div> }));
vi.mock('~/popup/Preferences', () => ({ default: () => <div data-testid="preferences-page">Preferences</div> }));
vi.mock('~/popup/Contacts', () => ({ default: () => <div data-testid="contacts-page">Contacts</div> }));
vi.mock('~/popup/AddContact', () => ({ default: () => <div data-testid="add-contact">Add Contact</div> }));
vi.mock('~/popup/AddResolver', () => ({ default: () => <div data-testid="add-resolver">Add Resolver</div> }));
vi.mock('~/popup/ConnectedDapps', () => ({ default: () => <div data-testid="dapps-page">Connected Dapps</div> }));
vi.mock('~/popup/Developer', () => ({ default: () => <div data-testid="developer-page">Developer Tools</div> }));
vi.mock('~/popup/History', () => ({ default: () => <div data-testid="history-page">History</div> }));
vi.mock('~/popup/ManageTokens', () => ({ default: () => <div data-testid="manage-tokens">Manage Tokens</div> }));
vi.mock('~/popup/CreateToken', () => ({ default: () => <div data-testid="create-token">Create Token</div> }));
vi.mock('~/popup/BuyOnRamp', () => ({ default: () => <div data-testid="buy-page">Buy Page</div> }));
vi.mock('~/popup/CreateStorage', () => ({ default: () => <div data-testid="create-storage">Create Storage</div> }));
vi.mock('~/popup/ReceiveFlow', () => ({ default: () => <div data-testid="receive-flow">Receive Flow</div> }));

// Mock specialized hooks if needed
vi.mock('~/popup/hooks/useSlidingPanels', () => ({
    useSlidingPanels: vi.fn(() => ({
        active: 'overview', // Add this!
        activePanel: 'overview',
        direction: 'forward',
        navigate: vi.fn(),
        Panel: ({ children, id }: any) => <div data-panel-id={id}>{children}</div>
    })),
    SLIDING_PANEL_TRANSITION_DURATION: 0
}));

describe('Dashboard', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        (useKeeta as any).mockReturnValue({
            account: {
                publicKey: { toString: () => 'keeta_address_123' },
                publicKeyString: { toString: () => 'keeta_address_123' },
                isIdentifier: () => false
            },
            client: { isLocked: false },
            allBalances: vi.fn().mockResolvedValue([{ token: 'base-token', balance: 1000n }]),
            balance: 1000n,
            getBalance: vi.fn().mockResolvedValue(1000n),
            networkName: 'main',
            isConnected: true
        });
    });

    it('renders dashboard overview with address', async () => {
        render(<Dashboard />);
        await waitFor(() => {
            expect(screen.getByText('100 KTA')).toBeInTheDocument();
            expect(screen.getByText('($10.00)')).toBeInTheDocument();
        });
    });
});

