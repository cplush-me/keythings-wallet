import { secureLogger } from '../lib/secure-logger';
import { safeParseJson } from '../lib/safe-json';
import {
	runSecureStoreEffect,
	secureStoreGetEffect,
	secureStoreRemoveEffect,
	secureStoreSetEffect,
	type NormalisedStoredSecret,
	type StoredSecret
} from '../lib/secure-store';
import { Schema, Either } from 'effect';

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
export const SecurityEventInputSchema = Schema.Struct({
	event: Schema.Trim.pipe(
		Schema.minLength(1),
		Schema.maxLength(64),
		Schema.pattern(/^[a-z0-9][a-z0-9:.-]*$/i)
	),
	details: Schema.optional(
		Schema.Record({
			key: Schema.String,
			value: Schema.Union(Schema.String, Schema.Number, Schema.Boolean, Schema.Null)
		})
	)
});

const SanitizedDetailValueSchema = Schema.Union(
	Schema.String.pipe(Schema.maxLength(80)),
	Schema.Number,
	Schema.Boolean
);
const SanitizedDetailsSchema = Schema.optional(
	Schema.Record({ key: Schema.String, value: SanitizedDetailValueSchema })
);

const SanitizedSecurityEventSchema = Schema.Struct({
	event: Schema.String.pipe(Schema.minLength(1)),
	timestamp: Schema.Number.pipe(Schema.int()),
	details: SanitizedDetailsSchema
});

export type SanitizedSecurityEvent = Schema.Schema.Type<typeof SanitizedSecurityEventSchema>;

const SecurityEventLogSchema = Schema.Struct({
	version: Schema.Literal(SECURITY_EVENT_LOG_VERSION),
	events: Schema.Array(SanitizedSecurityEventSchema).pipe(Schema.filter((events: readonly unknown[]) => events.length <= MAX_SECURITY_EVENTS))
});

export type SecurityEventLog = Schema.Schema.Type<typeof SecurityEventLogSchema>;

const createSecurityEventSecret = (log: SecurityEventLog): StoredSecret => {
	const salt = crypto.getRandomValues(new Uint8Array(16));
	const iv = crypto.getRandomValues(new Uint8Array(12));
	const payload = securityEventEncoder.encode(JSON.stringify(log));

	return ({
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
	const result = safeParseJson(
		decoded,
		SecurityEventLogSchema,
		'SecurityEvents.parseSecurityEventLog'
	);
	if (Either.isLeft(result)) {
		return (null);
	}
	return (result.right);
};

const normaliseDetailKey = (key: string): string | null => {
	const trimmed = key.trim().toLowerCase();
	if (trimmed.length === 0) {
		return (null);
	}

	const sanitized = trimmed.replace(/[^a-z0-9:.-]/g, '-').replace(/-+/g, '-');
	const clipped = sanitized
		.slice(0, SECURITY_EVENT_DETAIL_KEY_MAX_LENGTH)
		.replace(/^-+/, '')
		.replace(/-+$/, '');
	return (clipped.length > 0 ? clipped : null);
};

const hashDetailString = async (value: string): Promise<string> => {
	const digest = await crypto.subtle.digest(
		'SHA-256',
		securityEventEncoder.encode(value)
	);
	return (`${SECURITY_EVENT_HASH_PREFIX}${toHex(new Uint8Array(digest))}`);
};

export const sanitizeEventDetails = async (
	details?: { [key: string]: unknown }
): Promise<{ [key: string]: string | number | boolean } | undefined> => {
	if (!details) {
		return (undefined);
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

	return (Object.keys(sanitized).length > 0 ? sanitized : undefined);
};

export const loadSecurityEventLog = async (): Promise<SecurityEventLog> => {
	const stored = await runSecureStoreEffect(secureStoreGetEffect(SECURITY_EVENTS_KEY));
	if (!stored) {
		return ({ version: SECURITY_EVENT_LOG_VERSION, events: [] } satisfies SecurityEventLog);
	}

	const payload = parseSecurityEventSecret(stored);
	if (!payload) {
		await runSecureStoreEffect(secureStoreRemoveEffect(SECURITY_EVENTS_KEY));
		return ({ version: SECURITY_EVENT_LOG_VERSION, events: [] } satisfies SecurityEventLog);
	}

	return (payload);
};

export const saveSecurityEventLog = async (
	log: SecurityEventLog
): Promise<void> => {
	const boundedEvents = log.events.slice(0, MAX_SECURITY_EVENTS);
	const payload: SecurityEventLog = {
		version: SECURITY_EVENT_LOG_VERSION,
		events: boundedEvents
	};
	await runSecureStoreEffect(secureStoreSetEffect(SECURITY_EVENTS_KEY, createSecurityEventSecret(payload)));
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
	const result = Schema.decodeUnknownEither(SecurityEventInputSchema)({ event, details });
	if (Either.isLeft(result)) {
		secureLogger.warn('[KeetaWallet] Dropped invalid security event payload', {
			issues: result.left
		});
		return;
	}

	const validated = result.right;

	try {
		const sanitizedDetails = await sanitizeEventDetails(validated.details);
		const log = await loadSecurityEventLog();
		const entry: SanitizedSecurityEvent = {
			event: validated.event,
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
