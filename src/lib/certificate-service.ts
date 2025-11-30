/**
 * Certificate Service
 *
 * Provides functionality for fetching and managing Keeta identity certificates
 * using the KeetaNet SDK and Anchor KYC services.
 */
import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { UserClient } from '@keetanetwork/keetanet-client';
import { z } from 'zod';
import { secureLogger } from './secure-logger';

// Define a compatible Certificate interface that matches UI needs
// The SDK Certificate class does not expose these properties directly in a synchronous way.
export interface Certificate {
  issuerDN: string;
  subjectDN: string;
  notBefore: Date;
  notAfter: Date;
  isValid(): boolean;
}

/**
 * Fetch all certificates attached to the current user's account
 *
 * @param client - UserClient instance with an active session
 * @returns Array of certificates, sorted by validity date (newest first)
 */
// Helper interface to access missing SDK method
interface ExtendedUserClient {
  getAllCertificates(account: unknown): Promise<unknown[]>;
}

export async function fetchAccountCertificates(
  client: UserClient
): Promise<Certificate[]> {
  const CertificateResponseSchema = z.object({
    certificate: z.instanceof(KeetaNet.lib.Utils.Certificate.Certificate),
    intermediates: z.any().optional().nullable()
  });

  type CertificateResponse = z.infer<typeof CertificateResponseSchema>;

  try {
    // Cast to unknown first to avoid "overlap" errors, then to interface
    const rawCertificates = await (client as unknown as ExtendedUserClient).getAllCertificates(client.account);

    const parsed = rawCertificates.map(item => CertificateResponseSchema.safeParse(item));

    const successes = parsed.filter(
      (result): result is { success: true; data: CertificateResponse } => result.success
    );

    const normalized = successes.map(({ data }) => {
      const cert = data.certificate;
      return {
        issuerDN: cert.issuer,
        subjectDN: cert.subject,
        notBefore: cert.notBefore,
        notAfter: cert.notAfter,
        isValid: () => cert.checkValid()
      } satisfies Certificate;
    });

    return normalized.sort((a, b) => b.notBefore.getTime() - a.notBefore.getTime());
  } catch (error) {
    secureLogger.error('[CertificateService] Failed to fetch certificates:', error);
    return [];
  }
}

/**
 * Fetch certificates for any Keeta account address (read-only)
 *
 * @param network - Network to connect to ('test' or 'main')
 * @param publicKeyString - Target account's public key string
 * @returns Array of certificates for the specified account
 */
export async function fetchCertificatesForAccount(
  network: 'test' | 'main',
  publicKeyString: string
): Promise<Certificate[]> {
  let client: UserClient | null = null;

  try {
    const account = KeetaNet.lib.Account.fromPublicKeyString(publicKeyString);

    // Create read-only client with null signer
    client = KeetaNet.UserClient.fromNetwork(network, null, { account });

    const certificates = await fetchAccountCertificates(client);
    return certificates;
  } catch (error) {
    secureLogger.error('[CertificateService] Failed to fetch certificates for account:', error);
    return [];
  } finally {
    if (client) {
      try {
        const clientWithDestroy = client as UserClient & { destroy?: () => Promise<void> };
        if (typeof clientWithDestroy.destroy === 'function') {
          await clientWithDestroy.destroy();
        }
      } catch {
        // Ignore destroy errors
      }
    }
  }
}

/**
 * KYC Provider information for certificate issuance
 */
export interface KYCProvider {
  id: string;
  name: string;
  description?: string;
  fee?: string;
  countryCodes?: string[];
  webURL?: string;
}

/**
 * Parse issuer DN to extract human-readable name
 */
export function parseIssuerName(issuerDN: string): string {
  // Extract CN (Common Name) from DN
  const cnMatch = issuerDN.match(/CN=([^,]+)/i);
  if (cnMatch) { return cnMatch[1].trim(); }

  // Extract O (Organization) as fallback
  const oMatch = issuerDN.match(/O=([^,]+)/i);
  if (oMatch) { return oMatch[1].trim(); }

  return issuerDN;
}

/**
 * Parse subject DN to extract user's name or email
 */
export function parseSubjectInfo(subjectDN: string): { name?: string; email?: string } {
  const info: { name?: string; email?: string } = {};

  // Extract CN (Common Name)
  const cnMatch = subjectDN.match(/CN=([^,]+)/i);
  if (cnMatch) { info.name = cnMatch[1].trim(); }

  // Extract EMAIL
  const emailMatch = subjectDN.match(/(?:EMAIL|E)=([^,]+)/i);
  if (emailMatch) { info.email = emailMatch[1].trim(); }

  return info;
}

/**
 * Format certificate validity period
 */
export function formatCertificateValidity(notBefore: Date, notAfter: Date): string {
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  };

  const from = notBefore.toLocaleDateString(undefined, options);
  const to = notAfter.toLocaleDateString(undefined, options);

  return `${from} - ${to}`;
}

/**
 * Check if a certificate is expiring soon (within 30 days)
 */
export function isCertificateExpiringSoon(notAfter: Date, daysThreshold = 30): boolean {
  const now = new Date();
  const threshold = new Date(now.getTime() + daysThreshold * 24 * 60 * 60 * 1000);
  return notAfter <= threshold && notAfter > now;
}
