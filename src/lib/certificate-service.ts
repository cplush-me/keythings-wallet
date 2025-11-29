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

/**
 * Certificate data structure representing an X.509 identity certificate
 * attached to a Keeta account.
 */
export interface KeetaCertificate {
  /** Issuer's Distinguished Name (e.g., "CN=OneFootprint CA, O=OneFootprint Inc") */
  issuerDN: string;
  /** Subject's Distinguished Name (e.g., "CN=John Doe, EMAIL=john@example.com") */
  subjectDN: string;
  /** Certificate validity start date */
  notBefore: Date;
  /** Certificate validity end date */
  notAfter: Date;
  /** Whether the certificate is currently valid */
  isValid: boolean;
  /** Raw certificate data for advanced use cases */
  raw?: unknown;
}

/**
 * Zod schema for validating certificate response from SDK
 */
const CertificateResponseSchema = z.object({
  certificate: z.object({
    issuerDN: z.string().optional(),
    subjectDN: z.string().optional(),
    notBefore: z.union([z.date(), z.string(), z.number()]).optional(),
    notAfter: z.union([z.date(), z.string(), z.number()]).optional()
  }).passthrough()
});

// Note: CertificatesArraySchema could be used for batch validation if needed
// const _CertificatesArraySchema = z.array(CertificateResponseSchema);

/**
 * Parse a date value from the SDK response
 */
function parseDate(value: unknown): Date {
  if (value instanceof Date) {return(value);}
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    if (!isNaN(parsed.getTime())) {return(parsed);}
  }
  return(new Date(0));
}

/**
 * Extract Distinguished Name string from certificate field
 */
function extractDN(value: unknown): string {
  if (typeof value === 'string') {return(value);}
  if (value && typeof value === 'object' && 'toString' in value) {
    const str = (value as { toString: () => string }).toString();
    if (str && str !== '[object Object]') {return(str);}
  }
  return('Unknown');
}

/**
 * Fetch all certificates attached to the current user's account
 *
 * @param client - UserClient instance with an active session
 * @returns Array of certificates, sorted by validity date (newest first)
 */
export async function fetchAccountCertificates(
  client: UserClient
): Promise<KeetaCertificate[]> {
  try {
    // Check if client has getCertificates method
    const clientWithCerts = client as UserClient & {
      getCertificates?: () => Promise<unknown[]>;
    };

    if (typeof clientWithCerts.getCertificates !== 'function') {
      secureLogger.debug('[CertificateService] getCertificates not available on client');
      return([]);
    }

    const response = await clientWithCerts.getCertificates();

    if (!Array.isArray(response)) {
      secureLogger.warn('[CertificateService] Unexpected response format from getCertificates');
      return([]);
    }

    const now = new Date();
    const certificates: KeetaCertificate[] = [];

    for (const entry of response) {
      const parsed = CertificateResponseSchema.safeParse(entry);

      if (!parsed.success) {
        secureLogger.debug('[CertificateService] Failed to parse certificate entry:', parsed.error);
        continue;
      }

      const cert = parsed.data.certificate;
      const notBefore = parseDate(cert.notBefore);
      const notAfter = parseDate(cert.notAfter);
      const isValid = now >= notBefore && now <= notAfter;

      certificates.push({
        issuerDN: extractDN(cert.issuerDN),
        subjectDN: extractDN(cert.subjectDN),
        notBefore,
        notAfter,
        isValid,
        raw: entry
      });
    }

    // Sort by notBefore date, newest first
    certificates.sort((a, b) => b.notBefore.valueOf() - a.notBefore.valueOf());

    return(certificates);
  } catch (error) {
    secureLogger.error('[CertificateService] Failed to fetch certificates:', error);
    return([]);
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
): Promise<KeetaCertificate[]> {
  let client: UserClient | null = null;

  try {
    const account = KeetaNet.lib.Account.fromPublicKeyString(publicKeyString);

    // Create read-only client with null signer
    client = KeetaNet.UserClient.fromNetwork(network, null, { account });

    const clientWithCerts = client as UserClient & {
      getCertificates?: () => Promise<unknown[]>;
    };

    if (typeof clientWithCerts.getCertificates !== 'function') {
      secureLogger.debug('[CertificateService] getCertificates not available');
      return([]);
    }

    const response = await clientWithCerts.getCertificates();

    if (!Array.isArray(response)) {
      return([]);
    }

    const now = new Date();
    const certificates: KeetaCertificate[] = [];

    for (const entry of response) {
      const parsed = CertificateResponseSchema.safeParse(entry);
      if (!parsed.success) {continue;}

      const cert = parsed.data.certificate;
      const notBefore = parseDate(cert.notBefore);
      const notAfter = parseDate(cert.notAfter);
      const isValid = now >= notBefore && now <= notAfter;

      certificates.push({
        issuerDN: extractDN(cert.issuerDN),
        subjectDN: extractDN(cert.subjectDN),
        notBefore,
        notAfter,
        isValid,
        raw: entry
      });
    }

    certificates.sort((a, b) => b.notBefore.valueOf() - a.notBefore.valueOf());
    return(certificates);
  } catch (error) {
    secureLogger.error('[CertificateService] Failed to fetch certificates for account:', error);
    return([]);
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
  if (cnMatch) {return(cnMatch[1].trim());}

  // Extract O (Organization) as fallback
  const oMatch = issuerDN.match(/O=([^,]+)/i);
  if (oMatch) {return(oMatch[1].trim());}

  return(issuerDN);
}

/**
 * Parse subject DN to extract user's name or email
 */
export function parseSubjectInfo(subjectDN: string): { name?: string; email?: string } {
  const info: { name?: string; email?: string } = {};

  // Extract CN (Common Name)
  const cnMatch = subjectDN.match(/CN=([^,]+)/i);
  if (cnMatch) {info.name = cnMatch[1].trim();}

  // Extract EMAIL
  const emailMatch = subjectDN.match(/(?:EMAIL|E)=([^,]+)/i);
  if (emailMatch) {info.email = emailMatch[1].trim();}

  return(info);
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

  return(`${from} - ${to}`);
}

/**
 * Check if a certificate is expiring soon (within 30 days)
 */
export function isCertificateExpiringSoon(notAfter: Date, daysThreshold = 30): boolean {
  const now = new Date();
  const threshold = new Date(now.getTime() + daysThreshold * 24 * 60 * 60 * 1000);
  return(notAfter <= threshold && notAfter > now);
}
