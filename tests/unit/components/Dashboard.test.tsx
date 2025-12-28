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
    })),
    useTokenBalancesQuery: vi.fn(() => ({
        data: [{ token: 'base-token', balance: 1000n }],
        dataUpdatedAt: Date.now(),
        refetch: vi.fn().mockResolvedValue({ data: [{ token: 'base-token', balance: 1000n }] })
    })),
    TOKEN_BALANCES_STALE_MS: 5000
}));

vi.mock('~/lib/use-history-unseen', () => ({
    useHistoryUnseenQuery: vi.fn(() => ({
        data: { count: 0 },
        isLoading: false,
        markHistorySeen: vi.fn()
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
vi.mock('~/popup/components/BottomNavbar', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'bottom-navbar' }, 'Bottom Nav') }; });
vi.mock('~/popup/SendFlow', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'send-flow' }, 'Send Flow') }; });
vi.mock('~/popup/Swap', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'swap-page' }, 'Swap Page') }; });
vi.mock('~/popup/ManageStorage', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'manage-storage' }, 'Manage Storage') }; });
vi.mock('~/popup/Profile', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'profile-page' }, 'Profile') }; });
vi.mock('~/popup/Certificates', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'certificates-page' }, 'Certificates') }; });
vi.mock('~/popup/Settings', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'settings-page' }, 'Settings') }; });

vi.mock('~/popup/Contacts', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'contacts-page' }, 'Contacts') }; });
vi.mock('~/popup/AddContact', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'add-contact' }, 'Add Contact') }; });
vi.mock('~/popup/AddResolver', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'add-resolver' }, 'Add Resolver') }; });
vi.mock('~/popup/ConnectedDapps', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'dapps-page' }, 'Connected Dapps') }; });
vi.mock('~/popup/Developer', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'developer-page' }, 'Developer Tools') }; });
vi.mock('~/popup/History', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'history-page' }, 'History') }; });
vi.mock('~/popup/ManageTokens', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'manage-tokens' }, 'Manage Tokens') }; });
vi.mock('~/popup/CreateToken', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'create-token' }, 'Create Token') }; });
vi.mock('~/popup/BuyOnRamp', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'buy-page' }, 'Buy Page') }; });
vi.mock('~/popup/CreateStorage', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'create-storage' }, 'Create Storage') }; });
vi.mock('~/popup/ReceiveFlow', () => { const React = require('react'); return { default: () => React.createElement('div', { 'data-testid': 'receive-flow' }, 'Receive Flow') }; });

// Mock specialized hooks if needed
vi.mock('~/popup/hooks/useSlidingPanels', () => {
    const React = require('react');
    return {
        useSlidingPanels: vi.fn(() => ({
            active: 'overview',
            activePanel: 'overview',
            direction: 'forward',
            navigate: vi.fn(),
            Panel: ({ children, id }: any) => React.createElement('div', { 'data-panel-id': id }, children)
        })),
        SLIDING_PANEL_TRANSITION_DURATION: 0
    };
});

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

