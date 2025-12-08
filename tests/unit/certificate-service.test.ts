/* eslint-disable */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
	fetchAccountCertificates,
	parseIssuerName,
	parseSubjectInfo,
	formatCertificateValidity,
	isCertificateExpiringSoon
} from '~/lib/certificate-service';
import * as KeetaNet from '@keetanetwork/keetanet-client';

// Mock dependencies
vi.mock('~/lib/secure-logger', () => ({
	secureLogger: { error: vi.fn(), debug: vi.fn() }
}));

// Mock KeetaNet to provide Certificate class for instanceof check
vi.mock('@keetanetwork/keetanet-client', () => {
	class MockCertificate {
		issuer: string;
		subject: string;
		notBefore: Date;
		notAfter: Date;
		constructor(data: any) {
			this.issuer = data.issuer;
			this.subject = data.subject;
			this.notBefore = data.notBefore;
			this.notAfter = data.notAfter;
		}

		checkValid() { return (true); }
	}

	return ({
		UserClient: {},
		lib: {
			Utils: {
				Certificate: {
					Certificate: MockCertificate
				}
			},
			Account: { fromPublicKeyString: vi.fn() }
		}
	});
});

describe('Certificate Service', () => {
	describe('Parsers', () => {
		it('parses issuer name from CN', () => {
			expect(parseIssuerName('CN=Keeta Identity, O=Keeta')).toBe('Keeta Identity');
		});

		it('parses issuer name from O if CN missing', () => {
			expect(parseIssuerName('O=Keeta Org, C=US')).toBe('Keeta Org');
		});

		it('parses subject info', () => {
			const dn = 'CN=John Doe, EMAIL=john@example.com, C=US';
			const info = parseSubjectInfo(dn);
			expect(info.name).toBe('John Doe');
			expect(info.email).toBe('john@example.com');
		});
	});

	describe('Date Helpers', () => {
		it('formats validity string', () => {
			const d1 = new Date('2023-01-01');
			const d2 = new Date('2024-01-01');
			const str = formatCertificateValidity(d1, d2);
			expect(str).toContain('2023');
			expect(str).toContain('2024');
		});

		it('detects expiring soon', () => {
			const now = new Date();
			const future = new Date(now.getTime() + 10 * 24 * 60 * 60 * 1000); // 10 days
			expect(isCertificateExpiringSoon(future)).toBe(true);

			const farFuture = new Date(now.getTime() + 100 * 24 * 60 * 60 * 1000);
			expect(isCertificateExpiringSoon(farFuture)).toBe(false);
		});
	});

	describe('fetchAccountCertificates', () => {
		it('fetches and normalizes certificates', async () => {
			// Must use the MockCertificate class so instanceof check passes
			const MockCertClass = KeetaNet.lib.Utils.Certificate.Certificate as any;
			const mockCert = new MockCertClass({
				issuer: 'CN=Issuer',
				subject: 'CN=User',
				notBefore: new Date(),
				notAfter: new Date()
			});

			const mockClient = {
				getCertificates: vi.fn().mockResolvedValue([
					{ certificate: mockCert }
				])
			};

			const certs = await fetchAccountCertificates(mockClient as any);
			expect(certs).toHaveLength(1);
			expect(certs[0].issuerDN).toBe('CN=Issuer');
			expect(certs[0].isValid()).toBe(true);
		});

		it('handles empty response gracefully', async () => {
			const mockClient = {
				getCertificates: vi.fn().mockResolvedValue(null)
			};
			const certs = await fetchAccountCertificates(mockClient as any);
			expect(certs).toHaveLength(0);
		});
	});
});
