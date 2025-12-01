# Mobile Wallet Core Extraction Plan

## Objective
- Reuse `packages/wallet-core` as the shared engine for Android/iOS so native apps only wire UI and platform services (storage, crypto, networking).

## What to move into `packages/wallet-core`
- **SDK + accounts:** `src/lib/keeta-sdk-service.ts`, `src/lib/keeta-utils.ts`, `src/lib/keeta-account-types.ts`, `src/lib/public-key-utils.ts`, `src/lib/keeta-store.ts`, `src/lib/wallet-info.ts`, `src/lib/keeta-provider.ts` (types only), merge with existing `packages/wallet-core/src/keeta-sdk.ts`.
- **Validation + protocol types:** `src/lib/wallet-provider.ts`, `src/lib/input-validation.ts`, `src/lib/validation/distribution.ts`, `src/lib/coingecko-schemas.ts`, `src/lib/permissions-utils.ts`, `src/lib/origin-policy.ts`, `src/types/dapp-requests.ts`, `src/types/token.ts`, `src/types/approvals.ts` (Zod schemas and protocol shapes only).
- **Amounts, history, tokens:** `src/lib/keeta-amount-utils.ts`, `src/lib/activity-utils.ts`, `src/lib/history-normalization.ts`, `src/lib/history-types.ts`, `src/lib/optimistic-history.ts`, `src/lib/list-created-tokens.ts`, `src/lib/token-metadata.ts`, non-React pieces of `src/lib/token-service.ts`, optional helpers `src/lib/image-compression.ts` and `src/lib/image-to-svg.ts` if token badges are needed.
- **Operations + fees:** `src/lib/operation-fee-calculator.ts`, `src/lib/network-utils.ts`, `src/lib/network-error-handler.ts`, `src/lib/token-creation.ts`, `src/lib/token-supply.ts`.
- **Security + session/key lifecycle:** `src/lib/secure-store.ts`, `src/lib/secure-store-bridge.ts`, `src/lib/hardware-security.ts`, `src/lib/security-events.ts`, `src/background/security-events.ts` (logic only), `src/lib/session-manager.ts`, `src/lib/session-types.ts`, `src/lib/session-keys.ts`, `src/background/session-controller.ts`, `src/background/unlocked-seed-cache.ts`, `src/background/user-client-registry.ts`, `src/lib/secure-logger.ts`, `src/lib/secure-random.ts`, `src/lib/circuit-breaker.ts`, `src/lib/rate-limiter.ts`, `src/lib/ui-security.ts`.
- **Persistence, caching, policy state:** `src/lib/db.ts`, `src/lib/cache/*`, `src/lib/dapp-request-store.ts`, `src/lib/approved-accounts.ts`, `src/lib/blocked-accounts.ts`, `src/lib/approved-account-names.ts`, `src/lib/blocked-account-names.ts`, `src/lib/contacts.ts`, `src/lib/settings.ts`, `src/lib/network-fee-cache.ts`, `src/lib/token-access-control.ts`, `src/lib/token-permissions.ts`, `src/lib/runtime-messaging.ts` (shape only; core owns state models and policies, hosts own storage engines and transports).

## Keep platform-specific outside the core
- React providers/hooks/components (`src/lib/keeta-provider.tsx`, all `src/lib/use-*.ts`, `src/components/`, `src/popup/`, `src/styles/`).
- Chrome/MV3 plumbing (`src/background/service-worker.ts`, `src/background/wallet-provider-handler.ts`, `src/content-scripts/`, `src/inpage/`, `src/offscreen/`, manifests).
- Dexie/IndexedDB concrete wiring stays in the extension; core only holds interfaces.
- Chrome runtime messaging stays in extension; core exposes abstract request shapes.
- Platform-specific logging/telemetry sinks and analytics; core only defines structured events and error types.
- Background scheduling primitives (alarms, push messaging, OS background services); core exposes idempotent operations that hosts schedule.
 
## Core API surface & instance model
- `createWalletCore(config, adapters)`: constructs a wallet-core instance using Zod-validated config and explicit adapters (no globals). Multiple instances support multiple profiles or processes.
- **Core instance responsibilities:** account/session lifecycle, policy/state management, validation, and high-level operations (send, receive, history) expressed in platform-agnostic types.
- **Host responsibilities:** provide concrete adapters and own process/lifecycle (extension background script, mobile app process) that holds the core instance(s).

## Adapter strategy
- **Storage:** `StorageAdapter` / `SecureStorageAdapter` for secure storage, cache DB, and key-value persistence; extension adapter (IndexedDB/Dexie) and mobile adapters (SQLite/AsyncStorage + Keystore/Keychain).
- **Crypto:** `CryptoAdapter` for key derivation, random bytes, and encryption; implement via WebCrypto in extension, native secure modules on mobile.
- **Network/IO:** `NetworkAdapter` for HTTP/fetch and background tasks so mobile can plug native networking.
- **Provider protocol + validation:** `MessagingAdapter` around dapp/provider request/response schemas and Zod validation in core; hosts wire them to Chrome runtime, React Native bridge, or native IPC.

## Next steps
1. Design the core API surface and adapter interfaces in `packages/wallet-core` for storage, crypto, fetch, and messaging/IO.
2. Extract a **pilot vertical slice** (read-only balances + token metadata/history) into `packages/wallet-core`, then move the remaining listed modules incrementally, stripping Chrome/React specifics and adding tests in core to mirror current extension behavior.
3. Update extension imports to consume the new core exports; validate with lint/typecheck/build and fix any regressions.
4. Scaffold Android/iOS bindings that implement the adapters and connect native UI to the shared core.
