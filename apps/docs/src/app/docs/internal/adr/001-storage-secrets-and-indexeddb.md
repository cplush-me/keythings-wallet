# ADR 001: Wallet Secret Storage and IndexedDB Boundaries

- **Status**: Accepted
- **Date**: 2025-11-20
- **Owner**: Keythings Wallet maintainers

## Context

The browser extension must persist long‑lived secrets (mnemonics, seeds)
across sessions while remaining non‑custodial and resilient to typical
browser threats (process restarts, MV3 service worker suspends, storage
quota pressure).

We also maintain non‑secret state such as activity history, sync cursors,
and per‑origin approvals. Mixing these concerns or relying solely on
`chrome.storage.local` would:

- Complicate key rotation and migration.
- Increase blast radius for compromise of a single storage area.
- Make it difficult to reason about what data is encrypted at rest.

## Decision

- **Secrets** (mnemonics/seeds) are stored via the `secure-store` module
  in `src/lib/secure-store.ts`:
  - Payloads are wrapped in an IndexedDB database (`keythings-secure-store`).
  - Application‑level encryption uses Argon2id‑derived keys and AES‑GCM.
  - A per‑installation master key is generated via `crypto.subtle` and
    stored in a dedicated `KEYS_STORE` object store.
  - Legacy `chrome.storage.local` secrets are migrated on first read and
    then removed.
- **Non‑secret state** such as history, sync cursors, and UI metadata is
  stored in a separate IndexedDB database managed by Dexie (`src/lib/db.ts`).
- `chrome.storage.local` is reserved for low‑risk values and short‑lived
  flags (for example, last activity event) and never for raw secrets.

## Consequences

- **Positive**
  - Clear separation between secret and non‑secret data.
  - Browser‑native persistence (IndexedDB) that survives service worker
    restarts while remaining origin‑scoped.
  - Stronger offline brute‑force resistance for wallet passwords via
    Argon2id parameters.
- **Negative / risks**
  - IndexedDB APIs are more complex than `chrome.storage.*` and require
    additional error handling.
  - Secret migration code must remain backwards compatible for older
    releases until deprecation.

## Alternatives Considered

- **Only `chrome.storage.local` + manual AES**
  - Simpler, but conflates secret and non‑secret data and makes future
    migrations harder.
- **External native helper or password manager integration**
  - Strong isolation, but significantly more complex to ship and harder
  to keep cross‑platform.

## References

- `src/lib/secure-store.ts`
- `src/background/session-controller.ts`
- Keeta security documentation on key management and client storage
