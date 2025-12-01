import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import History from '~/popup/History';
import { secureLogger } from '~/lib/secure-logger';
import { useLiveQuery } from 'dexie-react-hooks';

// Mock dependencies
vi.mock('dexie-react-hooks', () => ({
    useLiveQuery: vi.fn(),
}));

vi.mock('~/lib/token-service', () => {
    const buildTokenCacheKey = (accountPublicKey: string, network: string) =>
        `test.tokenMetadata.${accountPublicKey.toLowerCase()}.${network}`;

    return {
        useTokenService: vi.fn(() => ({
            accountPublicKey: '0x123',
            baseTokenAddress: 'kta_base',
            network: 'test',
            getTokenMetadata: undefined,
            buildTokenCacheKey: (key: string) => buildTokenCacheKey(key, 'test'),
        })),
        useBaseTokenInfo: vi.fn(() => ({
            decimalPlaces: 9,
            fieldType: 'decimalPlaces',
            ticker: 'KTA',
            currencyCode: 'KTA'
        })),
        processTokenMetadata: vi.fn(async (_tokenAddress: string) => ({
            // minimal, but structurally valid ProcessedTokenData
            ticker: 'KTA',
            decimalPlaces: 9,
            fieldType: 'decimalPlaces',
            name: 'KTA',
            metadata: '',
            isBaseToken: false,
            isMalformed: false,
        })),
        hydrateTokenInfoFromCache: vi.fn(() => ({})),
        persistTokenInfoToCache: vi.fn(),
        createDefaultTokenInfo: vi.fn(() => ({
            ticker: 'KTA',
            decimalPlaces: 9,
            fieldType: 'decimalPlaces',
        })),
    };
});

vi.mock('~/lib/db', () => ({
    db: {
        history: {
            toArray: vi.fn().mockResolvedValue([]),
            where: vi.fn().mockReturnThis(),
            equals: vi.fn().mockReturnThis(),
            reverse: vi.fn().mockReturnThis(),
            sortBy: vi.fn().mockResolvedValue([]),
        },
        tokens: {
            toArray: vi.fn().mockResolvedValue([]),
            get: vi.fn(),
            put: vi.fn(),
        },
    },
}));

vi.mock('~/lib/keeta-sdk-service', () => ({
    numericToCanonicalOperationType: vi.fn((val) => val.toString()),
}));

vi.mock('~/lib/secure-logger', () => ({
    secureLogger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    },
}));

vi.mock('~/lib/keeta-amount-utils', () => ({
    parseDecimalStringToBigInt: vi.fn(),
    getTokenIconFromMetadata: vi.fn(),
    getTokenIconDataUrl: vi.fn(),
    createFallbackTokenIcon: vi.fn(),
    getBaseTokenIcon: vi.fn(),
}));

vi.mock('~/lib/public-key-utils', () => ({
    normalizeAccountPublicKey: vi.fn((key) => key),
}));

// Mock lucide-react icons to avoid rendering issues in tests
vi.mock('lucide-react', () => ({
    SquareArrowOutUpRight: () => <div data-testid="icon-out" />,
    ArrowDownLeft: () => <div data-testid="icon-in" />,
    ArrowUpRight: () => <div data-testid="icon-out" />,
    Plus: () => <div data-testid="icon-plus" />,
    Minus: () => <div data-testid="icon-minus" />,
    Edit: () => <div data-testid="icon-edit" />,
    Shield: () => <div data-testid="icon-shield" />,
    Search: () => <div data-testid="icon-search" />,
    X: () => <div data-testid="icon-x" />,
    Filter: () => <div data-testid="icon-filter" />,
    Calendar: () => <div data-testid="icon-calendar" />,
    ArrowUpDown: () => <div data-testid="icon-sort" />,
    ChevronLeft: () => <div data-testid="icon-prev" />,
    ChevronRight: () => <div data-testid="icon-next" />,
    ChevronsLeft: () => <div data-testid="icon-first" />,
    ChevronsRight: () => <div data-testid="icon-last" />,
    Loader2: () => <div data-testid="icon-loader" />,
}));

vi.mock('~/popup/components/SkeletonCard', () => ({
    default: () => <div data-testid="skeleton-card" />,
}));

describe('History Component', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        global.chrome = {
            runtime: {
                sendMessage: vi.fn(),
            },
        } as any;
    });

    it('sanity check: renders a simple div', () => {
        render(<div data-testid="sanity">Hello</div>);
        expect(screen.getByTestId('sanity')).toBeInTheDocument();
    });

    it('renders "No history found" when database is empty and sync is complete', async () => {
        // Mock useLiveQuery to return empty array but with sync state (sync complete)
        (useLiveQuery as any).mockReturnValue({
            history: [],
            syncState: {
                hasMore: false,
                lastSyncTimestamp: Date.now(),
                network: 'test',
                accountAddress: '0x123'
            }
        });

        await act(async () => {
            render(<History />);
        });

        expect(await screen.findByText('No history found')).toBeInTheDocument();
    });

    it('renders skeletons when database is empty and sync is pending', async () => {
        // Mock useLiveQuery to return empty array and NO sync state (sync pending)
        (useLiveQuery as any).mockReturnValue({ history: [], syncState: undefined });

        await act(async () => {
            render(<History />);
        });

        // Should show skeletons (loading state), so "No history found" should NOT be there
        expect(screen.queryByText('No history found')).not.toBeInTheDocument();

        // Check for skeleton elements
        expect(screen.getAllByTestId('skeleton-card').length).toBeGreaterThan(0);
    });

    it('renders history items when data exists', async () => {
        // Mock data
        const mockHistoryData = [
            {
                id: 1,
                network: 'test',
                accountAddress: '0x123',
                timestamp: Date.now(),
                fingerprint: 'fp1',
                data: {
                    id: 'tx1',
                    operationType: 'SEND',
                    amount: '100',
                    token: 'KTA',
                    to: '0x456',
                    from: '0x123',
                    timestamp: Date.now(),
                },
            },
        ];

        // Mock useLiveQuery to return data
        (useLiveQuery as any).mockReturnValue({ history: mockHistoryData, syncState: undefined });

        await act(async () => {
            render(<History />);
        });

        // Should not show empty state
        expect(screen.queryByText('No history found')).not.toBeInTheDocument();

        // Should log the rendered transaction (row data-activity-id set from record.id)
        expect(secureLogger.debug).toHaveBeenCalledWith(
            '[HistoryTab.rowSource]',
            expect.objectContaining({
                id: 'tx1'
            })
        );
    });
});
