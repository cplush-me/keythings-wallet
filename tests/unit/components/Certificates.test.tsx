/* eslint-disable */
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import Certificates from '~/popup/Certificates';
import { useKeeta } from '~/lib/keeta-provider';
import { fetchAccountCertificates } from '~/lib/certificate-service';

vi.mock('~/lib/keeta-provider', () => ({
    useKeeta: vi.fn()
}));

vi.mock('@keetanetwork/anchor', () => ({
    KYC: {
        Client: class {
            listProvidedCertificates = vi.fn().mockResolvedValue([]);
        }
    }
}));

vi.mock('~/lib/certificate-service', () => ({
    fetchAccountCertificates: vi.fn(),
    parseIssuerName: vi.fn((dn) => dn.replace('CN=', '')),
    parseSubjectInfo: vi.fn(() => ({ commonName: 'Subject', organization: 'Org', country: 'US' })),
    formatCertificateValidity: vi.fn(() => '2023 - 2024'),
    isCertificateExpiringSoon: vi.fn(() => false)
}));


// Mock ui-security to bypass resolution/logic
vi.mock('~/lib/ui-security', () => ({
    sanitizeUserInput: vi.fn((val) => val),
    sanitizeAndReportInput: vi.fn((val) => val),
    detectAndReportFormTampering: vi.fn(() => false),
    enforceActionButtonSecurity: vi.fn(() => vi.fn())
}));
vi.mock('~/lib/security-monitor', () => ({
    securityMonitor: { recordEvent: vi.fn(), logEvent: vi.fn() }
}));
vi.mock('~/lib/settings', () => ({
    getWalletSettings: vi.fn().mockResolvedValue({ requirePasswordPerTransaction: false }),
    saveWalletSettings: vi.fn()
}));

vi.mock('@keythings/extension-ui', () => ({
    Button: (props: any) => <button {...props}>{props.children}</button>,
    BackButton: (props: any) => <button {...props}>Back</button>
}));
vi.mock('~/popup/components/PopupPageHeader', () => ({ PopupPageHeader: ({ title }: any) => <h1>{title}</h1> }));

describe('Certificates Component', () => {
    const mockOnBack = vi.fn();

    beforeEach(() => {
        vi.clearAllMocks();
        (useKeeta as any).mockReturnValue({
            client: {},
            account: { publicKey: { toString: () => 'addr' } }
        });
    });

    it('renders loading state or empty state initially', async () => {
        (fetchAccountCertificates as any).mockResolvedValue([]);
        render(<Certificates onBack={mockOnBack} />);

        await waitFor(() => {
            expect(screen.getByText(/Connect an identity certificate/i)).toBeInTheDocument();
        });
    });

    it('renders list of certificates', async () => {
        (fetchAccountCertificates as any).mockResolvedValue([
            {
                issuerDN: 'CN=Issuer',
                subjectDN: 'CN=Subject',
                isValid: () => true,
                validity: '2023-2024'
            }
        ]);

        render(<Certificates onBack={mockOnBack} />);

        await waitFor(() => {
            expect(screen.getByText(/Issuer/i)).toBeInTheDocument();
        });
    });
});
