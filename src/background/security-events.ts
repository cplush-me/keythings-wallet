import { secureLogger } from '../lib/secure-logger';
import { safeParseJson } from '../lib/safe-json';
import {
  secureStoreGet,
  secureStoreRemove,
  secureStoreSet
} from '../lib/secure-store';
import type { NormalisedStoredSecret, StoredSecret } from '../lib/secure-store';
import { z } from 'zod';

const SECURITY_EVENTS_KEY = 'keeta.security.events';
const MAX_SECURITY_EVENTS = 50;
const SECURITY_EVENT_LOG_VERSION = 1;
const SECURITY_EVENT_SECRET_VERSION = 1;
const MAX_SECURITY_EVENT_DETAIL_ENTRIES = 8;
const SECURITY_EVENT_DETAIL_KEY_MAX_LENGTH = 32;
const SECURITY_EVENT_HASH_PREFIX = 'sha256:';

const securityEventEncoder = new TextEncoder();
const securityEventDecoder = new TextDecoder();

const toBase64 = (view: Uint8Array) => btoa(String.fromCharCode(...view));
const fromBase64 = (value: string) =>
  Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
const toHex = (view: Uint8Array) =>
  view.reduce((acc, byte) => acc + byte.toString(16).padStart(2, '0'), '');

// See docs/security/security-event-logging.md for a contributor-facing
// description of the security event pipeline and its privacy constraints.
export const SecurityEventInputSchema = z.object({
  event: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9:.-]*$/i),
  details: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
    .optional()
});

const SanitizedDetailValueSchema = z.union([
  z.string().max(80),
  z.number(),
  z.boolean()
]);
const SanitizedDetailsSchema = z
  .record(z.string(), SanitizedDetailValueSchema)
  .optional();

const SanitizedSecurityEventSchema = z.object({
  event: z.string().min(1),
  timestamp: z.number().int(),
  details: SanitizedDetailsSchema
});

export type SanitizedSecurityEvent = z.infer<typeof SanitizedSecurityEventSchema>;

const SecurityEventLogSchema = z.object({
  version: z.literal(SECURITY_EVENT_LOG_VERSION),
  events: z.array(SanitizedSecurityEventSchema).max(MAX_SECURITY_EVENTS)
});

export type SecurityEventLog = z.infer<typeof SecurityEventLogSchema>;

const createSecurityEventSecret = (log: SecurityEventLog): StoredSecret => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const payload = securityEventEncoder.encode(JSON.stringify(log));

  return({
    version: SECURITY_EVENT_SECRET_VERSION,
    saltB64: toBase64(salt),
    ivB64: toBase64(iv),
    dataB64: toBase64(payload)
  } satisfies StoredSecret);
};

const parseSecurityEventSecret = (
  secret: NormalisedStoredSecret
): SecurityEventLog | null => {
  const payloadBytes = fromBase64(secret.dataB64);
  const decoded = securityEventDecoder.decode(payloadBytes);
  const parsed = safeParseJson(
    decoded,
    SecurityEventLogSchema,
    'SecurityEvents.parseSecurityEventLog'
  );
  if (!parsed.success) {
    return(null);
  }
  return(parsed.data);
};

const normaliseDetailKey = (key: string): string | null => {
  const trimmed = key.trim().toLowerCase();
  if (trimmed.length === 0) {
    return(null);
  }

  const sanitized = trimmed.replace(/[^a-z0-9:.-]/g, '-').replace(/-+/g, '-');
  const clipped = sanitized
    .slice(0, SECURITY_EVENT_DETAIL_KEY_MAX_LENGTH)
    .replace(/^-+/, '')
    .replace(/-+$/, '');
  return(clipped.length > 0 ? clipped : null);
};

const hashDetailString = async (value: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    securityEventEncoder.encode(value)
  );
  return(`${SECURITY_EVENT_HASH_PREFIX}${toHex(new Uint8Array(digest))}`);
};

export const sanitizeEventDetails = async (
  details?: { [key: string]: unknown }
): Promise<{ [key: string]: string | number | boolean } | undefined> => {
  if (!details) {
    return(undefined);
  }

  const sanitized: { [key: string]: string | number | boolean } = {};
  let processed = 0;

  for (const [rawKey, rawValue] of Object.entries(details)) {
    if (processed >= MAX_SECURITY_EVENT_DETAIL_ENTRIES) {
      break;
    }

    if (typeof rawKey !== 'string') {
      continue;
    }

    const key = normaliseDetailKey(rawKey);
    if (!key) {
      continue;
    }

    if (typeof rawValue === 'string') {
      const trimmed = rawValue.trim();
      if (trimmed.length === 0) {
        continue;
      }
      sanitized[key] = await hashDetailString(trimmed);
    } else if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
      sanitized[key] = Number(rawValue);
    } else if (typeof rawValue === 'boolean') {
      sanitized[key] = rawValue;
    } else {
      continue;
    }

    processed += 1;
  }

  return(Object.keys(sanitized).length > 0 ? sanitized : undefined);
};

export const loadSecurityEventLog = async (): Promise<SecurityEventLog> => {
  const stored = await secureStoreGet(SECURITY_EVENTS_KEY);
  if (!stored) {
    return({ version: SECURITY_EVENT_LOG_VERSION, events: [] } satisfies SecurityEventLog);
  }

  const payload = parseSecurityEventSecret(stored);
  if (!payload) {
    await secureStoreRemove(SECURITY_EVENTS_KEY);
    return({ version: SECURITY_EVENT_LOG_VERSION, events: [] } satisfies SecurityEventLog);
  }

  return(payload);
};

export const saveSecurityEventLog = async (
  log: SecurityEventLog
): Promise<void> => {
  const boundedEvents = log.events.slice(0, MAX_SECURITY_EVENTS);
  const payload: SecurityEventLog = {
    version: SECURITY_EVENT_LOG_VERSION,
    events: boundedEvents
  };
  await secureStoreSet(SECURITY_EVENTS_KEY, createSecurityEventSecret(payload));
};

export const removePlainSecurityEventLog = async (): Promise<void> => {
  try {
    await chrome.storage.local.remove([SECURITY_EVENTS_KEY]);
  } catch (error) {
    secureLogger.warn('[KeetaWallet] Failed to clear legacy security events log:', error);
  }
};

export const recordSecurityEvent = async (
  event: string,
  details?: { [key: string]: unknown }
): Promise<void> => {
  const validation = SecurityEventInputSchema.safeParse({ event, details });
  if (!validation.success) {
    secureLogger.warn('[KeetaWallet] Dropped invalid security event payload', {
      issues: validation.error.issues
    });
    return;
  }

  try {
    const sanitizedDetails = await sanitizeEventDetails(validation.data.details);
    const log = await loadSecurityEventLog();
    const entry: SanitizedSecurityEvent = {
      event: validation.data.event,
      timestamp: Date.now(),
      details: sanitizedDetails
    };

    const events = [entry, ...log.events];
    if (events.length > MAX_SECURITY_EVENTS) {
      events.length = MAX_SECURITY_EVENTS;
    }

    await saveSecurityEventLog({ version: SECURITY_EVENT_LOG_VERSION, events });
    await removePlainSecurityEventLog();
  } catch (error) {
    secureLogger.warn('[KeetaWallet] Failed to record security event:', error);
  }
};
