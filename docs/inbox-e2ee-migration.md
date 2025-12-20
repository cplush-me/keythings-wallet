# Inbox E2EE Migration Plan

## Purpose
Describe the required changes to migrate the messaging inbox to the new encrypted-container-based architecture, replacing the legacy prototype entirely and ensuring forward-looking integrity and metadata guarantees. This includes an audit of the current inbox E2EE flow plus a phased migration plan.

## Scope & Constraints
- Applies to the extension inbox (UI + background + wallet-core helpers).
- Legacy pipeline (compact DM payloads, ad-hoc ciphertext storage, wallet-core `messaging/crypto.ts`, Dexie reconciliation heuristics) will be deleted. No backward compatibility required.
- New flow must rely on the Anchor SDK Encrypted Container plus an app-level signature + metadata wrapper until Anchor adds native AEAD/integrity.

## Audit Summary (Current Inbox E2EE)
- **No origin proof or metadata integrity:** inbox DMs are encrypted via `Account.encrypt` but payload metadata (`ts`, `re`) is outside the ciphertext and unsigned, so it can be spoofed by any sender.
- **No authenticated sender binding:** decrypted content is not bound to `record.from`; the UI trusts on-chain `from` but cannot cryptographically prove which key produced the ciphertext.
- **Compact DM payloads optimize size at the cost of structure:** the `v2d` compact prefix stores only ciphertext, so any future metadata or integrity checks require a new format.
- **Heuristic reconciliation risks collisions:** pending message matching relies on ciphertext or timestamp proximity; this can mis-associate messages if ciphertext duplicates or timestamps skew.
- **Integrity checks depend on the cipher only:** current decryption relies on SDK routines without an explicit signature or metadata hash; there is no explicit tamper evidence for non-cipher fields.

## Target Architecture
1. **EncryptedMessageHelper (wallet-core)**
   - Wraps Anchor `EncryptedContainer` creation & parsing (handles nonce + symmetric cipher).
   - Produces `{ containerBase64, signatureBase64, metadata }` where metadata includes `from`, `to`, `timestamp`, `replyTo`, `purpose`, and schema `v`.
   - Signs `sha256(container || metadataCanonicalJson)` with the sender's Ed25519 key; verification ensures authenticity and guards against tampering of both container and metadata.
   - Uses Zod schemas + `safeParseJson` for all inputs/outputs.
2. **Revised payload schema**
   - `OnChainMessagePayload` (JSON only; compact prefix removed) fields:
     ```json
     {
       "v": 3,
       "t": "dm",
       "container": "base64",
       "sig": "base64",
       "meta": {
         "from": "keeta_pubkey",
         "ts": 1734700000000,
         "replyTo": "optional_tx_hash",
         "purpose": "dm"
       }
     }
     ```
   - Zod validation must enforce presence of `container`, `sig`, and `meta.from` for `dm` payloads and reject unknown fields.
3. **Send flow (Conversation UI)**
   - Replace `recipientAccount.encrypt` call with the helper.
   - Store helper output (container ID, metadata hash) in Dexie for optimistic messages; use that identifier instead of ciphertext matching when reconciling.
   - Embed payload via `buildSendMessageBundle` (updated to expect new schema only).
4. **Sync/decrypt flow (MessagingService)**
   - Parse payload, call helper `openEncryptedMessage` to obtain plaintext + verified metadata.
   - Reject/flag messages whose signature does not match `record.from`, whose metadata timestamp is skewed, or whose container fails to decrypt.
   - Persist verification status (`verified`, `failed`, `unknown`) and verification error for UI badges.
5. **Storage updates**
   - Dexie `messageCache` schema drops `ciphertext` column; adds `containerId`, `metadata`, `integrityStatus`, `integrityError`.
   - Migration should wipe existing tables (acceptable per requirements) and rebuild indexes optimized for `containerId`/`participantAddress`.

## Feasibility Check
- **Memo size budget (critical):** `buildSendMessageBundle` enforces a 256-char external payload limit. Base64-encoded container + signature + metadata is likely to exceed 256 bytes; measure actual size with realistic payloads using Anchor SDK. If it does not fit, we must introduce a storage-backed payload (e.g., on-chain storage account or off-chain blob + hash commitment) before migration.
- **Anchor container limitations:** the container does not provide integrity or origin proofs; signature must bind metadata + container. Without canonical JSON serialization the signature is unstable; define a canonical metadata JSON format (sorted keys, fixed numeric types).
- **Key compatibility:** confirm the Anchor Encrypted Container derives keys compatible with existing account keys; if it assumes a different key scheme, a key-derivation layer or adapter is required.
- **Metadata authenticity:** `meta.from` must be validated against `record.from` and signature; a mismatch is a hard failure.
- **Replay defenses:** include a timestamp and optional nonce in metadata and define acceptance windows to reduce replay risk.

## Migration Phases (Multi-Phase Plan)
1. **Phase 0: Discovery & Feasibility (blocker checks)**
   - Prototype container + signature payload size; decide storage strategy if memo limit is exceeded.
   - Define canonical metadata format and Zod schema.
   - Confirm key compatibility with Anchor container; document any required conversion.
2. **Phase 1: Wallet-core foundations**
   - Add `EncryptedMessageHelper` module + tests (round trip, tamper detection, metadata serialization).
   - Update `intents/send-message.ts` to `v:3`, enforce new schema, and remove compact encoding logic.
   - Delete `src/messaging/crypto.ts` (X25519 helper) and its unit tests after the new helper is validated.
3. **Phase 2: Extension integration**
   - Conversation UI: integrate helper, update optimistic record handling to use container identifiers/metadata hash.
   - MessagingService: rewrite parser/decryptor, add signature verification, and store integrity status/error for UI.
   - Dexie models: bump schema version, drop old stores, add indexes for `containerId` and verification status.
4. **Phase 3: Cutover & cleanup**
   - Remove compact payload parsing, ciphertext matching heuristics, and legacy utilities (`base64ToBytes`).
   - Wipe existing message cache on upgrade and communicate the fresh start in UI copy.
5. **Phase 4: Hardening & follow-ups**
   - Add telemetry for integrity failures and replay detections.
   - Track Anchor SDK AEAD/integrity upgrade and simplify helper when available.

## Implementation Steps
1. **Wallet-core**
   - Add `EncryptedMessageHelper` module + tests (round trip, tamper detection, metadata serialization).
   - Delete `src/messaging/crypto.ts` (X25519 helper) and its unit tests.
   - Update `intents/send-message.ts` to version payloads at `v:3`, enforce new schema, and remove compact encoding logic.
2. **Extension app**
   - Conversation UI: integrate helper, update optimistic record handling, display verification badges.
   - MessagingService: rewrite parser/decryptor, remove legacy reconciliation heuristics, add structured logging for integrity failures.
   - Dexie models: bump schema version, drop old stores, add new indexes. Trigger cache wipe on upgrade.
   - Remove unused utilities (`base64ToBytes`, compact payload parsing) once new code lands.
3. **Docs & telemetry**
   - Document the helper usage for other surfaces (e.g., push notifications, mobile client).
   - Emit metrics/security events on integrity failure or signature mismatch for monitoring.

## Testing Plan
1. **Unit tests**
   - Helper encrypt/decrypt with valid metadata and tamper cases.
   - Zod schema: valid payload passes, missing `sig`/`meta` or extra fields fail.
2. **Integration tests**
   - Simulated sender/receiver clients exchanging messages through the builder pipeline, verifying storage + UI states.
   - MessagingService handling of malicious payloads (bit-flipped container, forged `from`).
3. **Manual QA**
   - Send/receive across multiple accounts, confirm legacy threads are absent, and verify UX messaging about fresh start.

## Rollout & Monitoring
- Bundle the migration with a release note informing users that prior chats will no longer appear.
- On first launch post-update, wipe local message cache and show an in-app banner explaining the fresh start + improved security.
- Monitor `security-events.ts` logs for `MESSAGE_INTEGRITY_FAILED` or similar signals to catch issues early.

## Open Questions
1. UX copy for explaining disappearance of old threads.
2. Whether to expose metadata details (e.g., verified origin) directly in the Conversation UI.
3. Timeline for switching to Anchor SDK’s future AEAD support (will likely simplify helper signature logic).
