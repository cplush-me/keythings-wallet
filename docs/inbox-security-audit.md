# Inbox Pages Security Audit and Remediation Plan

## Scope
- apps/extension/src/popup/Messages.tsx
- apps/extension/src/popup/Conversation.tsx
- apps/extension/src/popup/ComposeMessage.tsx
- apps/extension/src/background/service-worker.ts
- apps/extension/src/background/session-controller.ts
- apps/extension/src/background/background-sync.ts
- apps/extension/src/lib/messaging-service.ts
- apps/extension/src/lib/messaging-cache.ts
- apps/extension/src/lib/p2p-memo.ts
- apps/extension/src/lib/db.ts
- apps/extension/src/lib/profile-cache.ts

## Findings

### 1) High - Seed exposure in popup for message sync/decryption
Evidence:
- apps/extension/src/popup/Messages.tsx:236, 244
- apps/extension/src/popup/Conversation.tsx:397, 404

Impact:
- The popup requests and handles the unlocked seed to decrypt messages in the UI.
- This violates the "secrets in background only" boundary and expands the attack surface.

Recommendation:
- Remove GET_SEED usage from popup.
- Move message sync/decryption into background/service worker and return only sanitized message data.

### 2) High - GET_SEED fallback accepts tab senders
Evidence:
- apps/extension/src/background/service-worker.ts:100, 1281-1291

Impact:
- isTrustedRuntimeSender accepts tab senders (content scripts). That path can return the unlocked seed to a content script on any site.
- This breaks the extension boundary and could enable seed exfiltration if a content script is abused.

Recommendation:
- Remove GET_SEED from service-worker runtime handler or require extension-page senders only.
- Keep GET_SEED handling exclusively in session-controller with strict extension-origin checks.

### 3) High - Silent encryption downgrade and misleading lock state
Evidence:
- apps/extension/src/popup/Conversation.tsx:547, 582-596
- apps/extension/src/lib/p2p-memo.ts:33-37

Impact:
- isEncrypted is set based on presence of an encryptionKey, but createP2PMemo only encrypts when the key is a valid 32-byte X25519 public key.
- Invalid keys downgrade to plaintext while UI may show the "encrypted" lock. Users may think the message is protected when it is not.

Recommendation:
- Validate the encryption key with Zod (base64 length + byte length == 32) before sending.
- Derive isEncrypted from the actual memo/encryption result and block or warn on downgrade.

### 4) Medium - Decrypted message content stored at rest in IndexedDB
Evidence:
- apps/extension/src/lib/db.ts:88
- apps/extension/src/lib/messaging-service.ts:204-242

Impact:
- MessageCacheDB stores decrypted plaintext and conversation previews are persisted.
- A compromised extension storage or local profile exposes message history.

Recommendation:
- Store ciphertext in IndexedDB and decrypt on demand in the background.
- Consider per-session encryption for cached content and a retention policy (TTL).

### 5) Medium - Runtime responses and chain history are not validated with Zod
Evidence:
- apps/extension/src/popup/Messages.tsx:236
- apps/extension/src/popup/Conversation.tsx:397
- apps/extension/src/lib/messaging-service.ts:62

Impact:
- Unvalidated runtime responses could carry unexpected shapes or wrong seed lengths.
- Unvalidated history records can introduce malformed data into the message cache.

Recommendation:
- Add Zod schemas for GET_SEED/MESSAGE_SYNC responses and validate with safeParse.
- Validate fetchHistoryPage records before use; drop invalid entries.

### 6) Medium - Unvalidated profile data used for avatars/display names
Evidence:
- apps/extension/src/lib/profile-cache.ts:52
- apps/extension/src/popup/Messages.tsx:54
- apps/extension/src/popup/Conversation.tsx:177

Impact:
- Profile data originates from the chain and is rendered directly.
- Large or malformed avatar payloads can cause memory/perf issues; SVG data URLs increase attack surface.

Recommendation:
- Validate profile fields (displayName, avatar.format, avatar.data) with Zod.
- Enforce size limits and reject SVG payloads unless sanitized/size-capped.

### 7) Low - Message cache schema drops failed and isEncrypted
Evidence:
- apps/extension/src/lib/messaging-cache.ts:6, 21

Impact:
- Messages with status failed or an isEncrypted flag can be dropped or lose metadata.
- This can hide failure state or show incorrect encryption indicators.

Recommendation:
- Update MessageStatusSchema to include failed and extend schema for isEncrypted.
- Preserve unknown fields if needed, or explicitly map them.

## Recommended Solution (Summary)
- Keep seed material and decryption exclusively in the background/service worker.
- Restrict GET_SEED to extension pages only and remove the service-worker fallback.
- Validate all runtime responses and history/profile data with Zod schemas.
- Fix encryption downgrade logic and lock indicator accuracy.
- Encrypt or minimize message content at rest with an explicit retention policy.

## Multi-Phased Implementation Plan

### Phase 0 - Immediate risk reduction (implemented)
- Remove GET_SEED handling from service-worker or enforce extension-only sender checks.
- Add Zod validation for GET_SEED response (length 32, byte range 0-255).
- Block message send when encryption key is invalid or missing; show explicit UI warning.
- Update MessageStatusSchema to include failed and isEncrypted.

### Phase 1 - Background-owned messaging flow (implemented)
- Move sync/decryption into background (extend runBackgroundMessageSync).
- Add runtime endpoints like MESSAGE_LIST/CONVERSATION_LIST that return sanitized, validated data.
- Make popup read-only for message cache and remove direct DB writes from UI.

### Phase 2 - Data-at-rest protection 
- Store ciphertext only in IndexedDB; decrypt in background for display.
- Introduce per-session encryption for cached message content and previews.
- Add TTL or retention controls for message storage.

### Phase 3 - Validation and assurance
- Add Zod schemas for profile data and history record normalization.
- Add unit tests for memo encryption path, schema validation, and downgrade handling.
- Run `bun run lint`, `bun run typecheck`, and `bun run build` after code changes.

## Notes
- No manifest/CSP changes were reviewed; treat any future changes as security-critical.
