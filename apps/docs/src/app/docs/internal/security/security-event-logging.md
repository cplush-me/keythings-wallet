# Security Event Logging Pipeline

This document describes how the Keythings Wallet records **security events** in a way that protects user privacy while still giving developers enough information to debug issues.

The implementation lives in `apps/extension/src/background/security-events.ts` and is used by the background service worker only (invoked from `apps/extension/src/background/session-controller.ts`).

## Goals

- Avoid storing **plaintext sensitive values** in logs (passwords, seed phrases, identifiers, etc.).
- Keep a bounded, recent history of security-relevant events.
- Make the behaviour predictable and testable for OSS contributors.

## Event Shape

Incoming events are validated with `SecurityEventInputSchema`:

- `event` (string)
  - Trimmed, non-empty
  - Max length: **64** characters
  - Must match `/^[a-z0-9][a-z0-9:.-]*$/i` (alphanumeric with `:.-` separators)
- `details` (optional object)
  - Arbitrary key/value map before sanitisation
  - Values may be `string | number | boolean | null`

Invalid payloads are **dropped** and a warning is logged.

## Detail Keys

Detail keys are normalised via `normaliseDetailKey`:

- Trimmed and lower-cased
- Invalid characters replaced with `-`
- Consecutive dashes collapsed
- Leading/trailing dashes removed
- Max key length: **32** characters (`SECURITY_EVENT_DETAIL_KEY_MAX_LENGTH`)

If a key becomes empty after normalisation it is discarded.

## Detail Values

Detail values are processed by `sanitizeEventDetails` with the following rules:

- At most **8 entries** per event are processed (`MAX_SECURITY_EVENT_DETAIL_ENTRIES`).
- `string` values
  - Trimmed; empty strings are ignored.
  - Hashed with SHA-256.
  - Stored as `"sha256:" + hexDigest` (`SECURITY_EVENT_HASH_PREFIX`).
- `number` values
  - Must be finite; stored as a number.
- `boolean` values
  - Stored as-is.
- All other value types are ignored.

The resulting map is either:

- A non-empty object `{ [normalisedKey]: string | number | boolean }`, or
- `undefined` if nothing survived sanitisation.

## Event Log Storage

Sanitised events are stored in an encrypted log managed by `secure-store`:

- Up to **50** events are retained (`MAX_SECURITY_EVENTS`).
- New events are **prepended**; older entries are truncated when the cap is exceeded.
- The log is wrapped in `SecurityEventLogSchema`:
  - `version` (currently `1`)
  - `events: SanitizedSecurityEvent[]`

The payload that gets persisted is created by `createSecurityEventSecret`:

- Serialises the log as JSON and encodes it with `TextEncoder`.
- Wraps it in the `StoredSecret` envelope `{ version, saltB64, ivB64, dataB64 }`.

The `StoredSecret` envelope is then encrypted-at-rest by `secure-store` (AES-GCM under a per-installation master key stored in IndexedDB).

On read, `parseSecurityEventSecret`:

- Decodes the base64 payload.
- Parses JSON and validates with `SecurityEventLogSchema`.
- Returns `null` and clears the secret if validation fails.

## Legacy Plaintext Log

Older versions of the wallet stored security events in **plaintext** in `chrome.storage.local` under `SECURITY_EVENTS_KEY`.

The current implementation:

- Always writes the encrypted log to secure storage.
- Calls `removePlainSecurityEventLog()` to clear any legacy plaintext data.

This ensures that new releases do not leave readable security events behind in browser storage.

## Developer Guidelines

When adding new security events:

- Use **short, stable event names** (e.g. `unlock:success`, `unlock:failed`, `session:migrated`).
- Avoid including raw identifiers or secrets in `details` values.
  - Prefer high-level flags or counters (e.g. `"attempt": 3`, `"lockedOut": true`).
  - If you must attach a user-provided string, rely on the hashing behaviour described above.
- Keep the number of detail keys small and meaningful.

When refactoring:

- Preserve the existing caps (`MAX_SECURITY_EVENTS`, `MAX_SECURITY_EVENT_DETAIL_ENTRIES`, key length).
- Preserve the SHA-256 hashing behaviour and `sha256:` prefix to avoid breaking downstream tooling.
- Update this document if you change limits or the on-disk schema (`SECURITY_EVENT_LOG_VERSION`).
