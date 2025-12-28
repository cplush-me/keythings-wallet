/* eslint-disable */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ManageStorage from '~/popup/ManageStorage';
import { useUserClient } from '~/lib/use-user-client';
import { useStorageAccountsQuery } from '~/lib/use-storage-accounts';

// Mock dependencies
vi.mock('~/lib/use-user-client', () => ({
    useUserClient: vi.fn()
}));

vi.mock('~/lib/use-storage-accounts', () => ({
    useStorageAccountsQuery: vi.fn()
}));

vi.mock('~/lib/storage-cache', () => ({
    buildStorageAccountsCacheKey: vi.fn(),
    hydrateStorageAccountsFromCache: vi.fn().mockResolvedValue([]),
    persistStorageAccountsToCache: vi.fn(),
    isStorageCacheStale: vi.fn().mockReturnValue(false)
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

// Mock sub-components
vi.mock('~/popup/StorageDetail', () => ({ default: () => <div>Storage Detail</div> }));
vi.mock('~/popup/components/PopupPageHeader', () => ({ PopupPageHeader: ({ title }: any) => <h1>{title}</h1> }));
vi.mock('@keythings/extension-ui', () => ({
    Button: (props: any) => <button {...props}>{props.children}</button>
}));

describe('ManageStorage Component', () => {
    const mockOnNavigate = vi.fn();
    const mockOnSelectStorage = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        (useUserClient as any).mockReturnValue({
            client: {},
            account: {
                publicKey: { toString: () => 'addr' },
                publicKeyString: { toString: () => 'addr' } // Add this property
            },
            network: 'test'
        });

        (useStorageAccountsQuery as any).mockReturnValue({
            data: [],
            isPending: false,
            isFetching: false,
            isError: false,
            refetch: vi.fn()
        });
    });

    it('renders header', async () => {
        render(<ManageStorage onSelectStorage={mockOnSelectStorage} />);
        await waitFor(() => {
            expect(screen.getByText(/Manage Storage/i)).toBeInTheDocument();
        });
    });

    it('displays empty state if no accounts', async () => {
        render(<ManageStorage onSelectStorage={mockOnSelectStorage} />);
        await waitFor(() => {
            expect(screen.getByText(/No storage accounts/i)).toBeInTheDocument();
        });
    });
});
