# Mobile Wallet Core Extraction Plan

## Objective
- **Maximize Code Sharing:** Reuse not just business logic but also application state, data fetching, and design tokens between Extension and Mobile.
- **Thin Platforms:** Native apps (Extension, iOS, Android) should only contain the "View" layer and platform adapters.
- **Unified Core:** `packages/wallet-core` (and sibling packages) drives the entire app experience.

## What to move into `packages/wallet-core`
- **SDK + accounts:** `src/lib/keeta-sdk-service.ts`, `src/lib/keeta-utils.ts`, `src/lib/keeta-account-types.ts`, `src/lib/public-key-utils.ts`, `src/lib/keeta-store.ts`, `src/lib/wallet-info.ts`, `src/lib/keeta-provider.ts` (types only), merge with existing `packages/wallet-core/src/keeta-sdk.ts`.
- **Validation + protocol types:** `src/lib/wallet-provider.ts`, `src/lib/input-validation.ts`, `src/lib/validation/distribution.ts`, `src/lib/coingecko-schemas.ts`, `src/lib/permissions-utils.ts`, `src/lib/origin-policy.ts`, `src/types/dapp-requests.ts`, `src/types/token.ts`, `src/types/approvals.ts` (Zod schemas and protocol shapes only).
- **Amounts, history, tokens:** `src/lib/keeta-amount-utils.ts`, `src/lib/activity-utils.ts`, `src/lib/history-normalization.ts`, `src/lib/history-types.ts`, `src/lib/optimistic-history.ts`, `src/lib/list-created-tokens.ts`, `src/lib/token-metadata.ts`, non-React pieces of `src/lib/token-service.ts`, optional helpers `src/lib/image-compression.ts` and `src/lib/image-to-svg.ts` if token badges are needed.
- **Operations + fees:** `src/lib/operation-fee-calculator.ts`, `src/lib/network-utils.ts`, `src/lib/network-error-handler.ts`, `src/lib/token-creation.ts`, `src/lib/token-supply.ts`.
- **Security + session/key lifecycle:** `src/lib/secure-store.ts`, `src/lib/secure-store-bridge.ts`, `src/lib/hardware-security.ts`, `src/lib/security-events.ts`, `src/background/security-events.ts` (logic only), `src/lib/session-manager.ts`, `src/lib/session-types.ts`, `src/lib/session-keys.ts`, `src/background/session-controller.ts`, `src/background/unlocked-seed-cache.ts`, `src/background/user-client-registry.ts`, `src/lib/secure-logger.ts`, `src/lib/secure-random.ts`, `src/lib/circuit-breaker.ts`, `src/lib/rate-limiter.ts`, `src/lib/ui-security.ts`.
- **Persistence, caching, policy state:** `src/lib/db.ts`, `src/lib/cache/*`, `src/lib/dapp-request-store.ts`, `src/lib/approved-accounts.ts`, `src/lib/blocked-accounts.ts`, `src/lib/approved-account-names.ts`, `src/lib/blocked-account-names.ts`, `src/lib/contacts.ts`, `src/lib/settings.ts`, `src/lib/network-fee-cache.ts`, `src/lib/token-access-control.ts`, `src/lib/token-permissions.ts`, `src/lib/runtime-messaging.ts` (shape only; core owns state models and policies, hosts own storage engines and transports).
- **Application State (Shared):** `src/store/*` (Zustand stores), `src/hooks/use-*.ts` (logic-only hooks), TanStack Query configurations.
- **Internationalization:** `src/i18n/*` (translation files and setup).
- **Design Tokens:** `src/styles/tokens.css` (extract to shared JS/JSON constants for use in both CSS and React Native).
 
## State & persistence model
- Core owns the logical data models and Zod schemas for sessions, tokens, history, and policy state.
- Hosts own the physical storage engines and migrations (IndexedDB/Dexie in the extension, SQLite/AsyncStorage on mobile, etc.).
- When stored shapes change in a breaking way, bump the core's major version and document simple host-side migration steps instead of building a custom migration framework into the core.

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
 - **Concurrency model:** wallet-core instances are single-threaded; hosts must serialize calls per instance (no concurrent method invocations).

## Adapter strategy
- **Storage:** `StorageAdapter` / `SecureStorageAdapter` for secure storage, cache DB, and key-value persistence; extension adapter (IndexedDB/Dexie) and mobile adapters (SQLite/AsyncStorage + Keystore/Keychain).
- **Crypto:** `CryptoAdapter` for key derivation, random bytes, and encryption; implement via WebCrypto in extension, native secure modules on mobile.
- **Network/IO:** `NetworkAdapter` for HTTP/fetch and background tasks so mobile can plug native networking.
- **Provider protocol + validation:** `MessagingAdapter` around dapp/provider request/response schemas and Zod validation in core; hosts wire them to Chrome runtime, React Native bridge, or native IPC.

## Errors & events
- Public APIs either return values or throw a `WalletCoreError` with a small `code` field (for example: `validation`, `network`, `policy`, `security`, `internal`) and optional structured `details`.
- Security- and policy-relevant actions emit structured event objects with Zod schemas; hosts decide how to log or forward them.

## Adapter testing & reference host
- Provide small adapter test helpers in `wallet-core` so hosts can verify their `StorageAdapter`, `SecureStorageAdapter`, `CryptoAdapter`, `NetworkAdapter`, and `MessagingAdapter` implementations with a minimal set of invariants (read-after-write, encrypt/decrypt round-trips, etc.).
- Include a minimal `examples/node-host/` that wires `createWalletCore` to simple file-based storage, Node crypto, and fetch so new users can see a complete, sub-150-line integration.

## Preparation: Monorepo Restructuring

You already have a Bun workspace monorepo skeleton (package.json has workspaces: ["packages/*"]), with the extension code at the root (src/) and one shared package in packages/wallet-core (see packages/wallet-core/package.json). That’s enough to add more packages, but a few hotspots will confuse people/agents once a mobile app appears.

### Structure today
- Extension app lives at root.
- Shared core lives in `packages/wallet-core`.
- Vite hard-aliases the core to its built output (`config/vite.config.ts` → `@keetanetwork/wallet-core` → `packages/wallet-core/dist/index.js`).
- Lint/typecheck configs target only the extension (`config/eslint.config.mjs` ignores `packages/wallet-core/**`; `tsconfig.json`/`tsconfig.eslint.json` don’t include package code).
- Build script runs `build:wallet-core` then the extension.

### Ready signals
- Bun workspaces already enabled.
- Dedicated package folder exists.
- Docs have a mobile extraction plan (`docs/mobile-wallet-core-plan.md`) describing how to split platform-agnostic logic.

### Gaps for a clearer monorepo
- No `apps/` separation (extension sits at root).
- No shared `tsconfig.base.json`/project references.
- Lint/typecheck skip packages.
- Build/test scripts arent scoped per app/package.
- The hard alias to `dist` couples the extension to the built core instead of the workspace source.

### Implementation checklist (remaining work)

This checklist tracks **remaining** work items only. Earlier steps (core API + adapters, pilot balances/history slice, extension wiring, and the Node host example) are already implemented in `packages/wallet-core`.

- [ ] **Carve out an apps layer:** move the extension to `apps/extension` (adjust `vite.config.ts` input paths and the `~` alias) and plan `apps/mobile` for React Native/Expo. Keep shared libraries under `packages/`.
- [ ] **Introduce a shared tsconfig:** create `tsconfig.base.json` and per-package/app `tsconfig.json` that extend it; switch `tools/scripts/run-typecheck.cjs` to run project references so both apps and packages get typechecked.
- [ ] **Broaden linting:** drop the `packages/wallet-core/**` ignore in `eslint.config.cjs` and add per-package overrides so shared code gets the same enforcement (or a minimal `eslint.config` inside each package).
- [ ] **Make workspace-aware scripts:** e.g., `bun run build --cwd packages/wallet-core`, `bun run build --cwd apps/extension`, and future `apps/mobile`; add a root `build:all` that sequences them once. Same idea for lint/test.
- [ ] **Relax the hard dist alias:** prefer resolving `@keetanetwork/wallet-core` to the workspace source (or a built output via package exports) so local changes dont require manual rebuilds when developing the extension and mobile side by side.
- [ ] **Keep shared domain logic flowing:** continue moving logic into `packages/wallet-core` per the existing plan so the mobile app can stay thin and platform-specific adapters live outside the core.
- [ ] **Introduce shared state/UI/i18n packages:** create `packages/wallet-state`, `packages/ui-tokens`, and `packages/i18n` as described in Phase 3 below, and migrate shared state, design tokens, and translations into them.
- [ ] **Implement React Native adapters:** build `StorageAdapter`, `SecureStorageAdapter`, `CryptoAdapter`, `NetworkAdapter`, and `MessagingAdapter` implementations for React Native and verify them with the adapter test helpers.
- [ ] **Scaffold mobile host app:** scaffold Android/iOS bindings that implement the adapters and connect native UI to `createWalletCore`, based on the React Native host example sketch.

## Phase 3: Maximum Sharing Strategy (The "Thick" Core)

To achieve >90% code sharing, we will introduce additional shared packages beyond `wallet-core`.

### 1. Shared State & Logic (`packages/wallet-state`)
- **Zustand Stores:** Move global state (user preferences, wallet status, dApp connections) here. Vanilla Zustand works perfectly in both React DOM and React Native.
- **React Hooks:** Extract logic-only hooks (e.g., `useBalance`, `useSendTransaction`). These hooks consume the Core and Stores, returning data/handlers ready for the UI.
- **Data Fetching:** Shared TanStack Query keys and fetchers.

### 2. Shared Design System (`packages/ui-tokens`)
- **Tokens:** Define colors, typography, spacing, and shadows in a platform-agnostic format (JSON/TS).
- **Outputs:**
  - **Web:** Generate CSS variables (`:root { --color-primary: #... }`) or Tailwind config.
  - **Native:** Export as JS objects (`const Colors = { primary: '#...' }`).
- **Icons:** Use SVGR to export icons as React components that work on both platforms (mapping to `svg` on web and `react-native-svg` on mobile).

### 3. Shared Internationalization (`packages/i18n`)
- **Translations:** JSON files live here.
- **Setup:** Export a configured `i18next` instance (or setup function) that detects the environment (browser navigator vs. native locale).

### 4. "Headless" UI Approach
- Avoid `react-native-web` complexity if possible.
- **Pattern:**
  - **Shared:** `useSendFlow()` hook (manages steps, validation, fee calculation, error state).
  - **Extension:** `SendFlow.tsx` (renders HTML/CSS using the hook).
  - **Mobile:** `SendFlow.tsx` (renders `<View>`/`<Text>` using the hook).
- This keeps the "View" layer thin and native-optimized, while the "Brain" is identical.

## React Native adapter mappings (Phase 2)

- **Goal:** Define concrete React Native adapter implementations for `StorageAdapter`, `SecureStorageAdapter`, `CryptoAdapter`, `NetworkAdapter`, and `MessagingAdapter` that map cleanly onto common React Native primitives while keeping KeetaNet and Anchor logic inside `wallet-core`.

### StorageAdapter (AsyncStorage)

- **Backed by:** `@react-native-async-storage/async-storage` or equivalent key-value store.
- **Behavior:**
  - `set(key, value)`: encode `value` into a JSON (or other stable) string and store under `key`.
  - `get(key)`: read the string, decode into `unknown`, validate with Zod, and return `undefined` when the key is missing.
  - `remove(key)`: delete the key.

```ts
// Pseudocode, host-side only
const storageAdapter: StorageAdapter = {
  async get(key) {
    const raw = await AsyncStorage.getItem(key);
    if (raw == null) return undefined;
    return decodeStoredValue(raw); // host-defined: safe JSON + Zod validation
  },
  async set(key, value) {
    const encoded = encodeStoredValue(value); // host-defined encoder
    await AsyncStorage.setItem(key, encoded);
  },
  async remove(key) {
    await AsyncStorage.removeItem(key);
  },
};
```

### SecureStorageAdapter (Keychain / Keystore)

- **Backed by:** platform secure storage (for example, `@react-native-keychain` or `expo-secure-store`).
- **Behavior:**
  - Store bytes as a base64 (or hex) string.
  - `get(key)`: return a `Uint8Array` for existing secrets, or `null` when missing.
  - `set(key, value)`: accept `Uint8Array` from `wallet-core` and persist securely.
  - `remove(key)`: clear secret material.

```ts
const secureStorageAdapter: SecureStorageAdapter = {
  async get(key) {
    const secret = await SecureStore.getItemAsync(key);
    if (!secret) return null;
    return decodeToUint8Array(secret); // host-defined base64/hex decoder
  },
  async set(key, value) {
    const encoded = encodeFromUint8Array(value); // host-defined encoder
    await SecureStore.setItemAsync(key, encoded);
  },
  async remove(key) {
    await SecureStore.deleteItemAsync(key);
  },
};
```

### CryptoAdapter

- **Backed by:** a vetted RNG such as `expo-crypto`, `react-native-get-random-values`, or a native crypto module.
- **Behavior:** `randomBytes(length)` returns a cryptographically strong `Uint8Array` of the requested `length`.

```ts
const cryptoAdapter: CryptoAdapter = {
  async randomBytes(length) {
    // Use a platform-appropriate secure RNG here
    return getRandomBytes(length); // host-defined helper
  },
};
```

### NetworkAdapter (fetch wrapper)

- **Backed by:** React Native `fetch` (or a native networking layer).
- **Behavior:** adapt native responses to the `NetworkResponse` shape expected by `wallet-core`.

```ts
const networkAdapter: NetworkAdapter = {
  async fetch(input, init) {
    const response = await fetch(input, init);
    return {
      ok: response.ok,
      status: response.status,
      json: () => response.json(),
      text: () => response.text(),
    };
  },
};
```

### MessagingAdapter

- **Backed by:** a host-defined bridge (for example, in-app dapp provider, WebView, or native IPC).
- **Behavior:** send a `{ method, params }` request and resolve with the decoded response.

```ts
const messagingAdapter: MessagingAdapter = {
  async send(request) {
    return sendThroughBridge(request); // host-defined: to WebView / native / backend
  },
};
```

### Adapter test helpers from wallet-core

- Before shipping, run `testStorageAdapter`, `testSecureStorageAdapter`, `testCryptoAdapter`, `testNetworkAdapter`, and `testMessagingAdapter` against the React Native implementations in a Jest/Vitest environment configured for React Native.
- Treat any thrown `WalletCoreError` as a failing invariant that must be fixed before release.

## React Native host example sketch

A minimal non-building sketch of wiring `createWalletCore` inside a React Native app:

```ts
// app/walletCore.ts
import { createWalletCore } from '@keetanetwork/wallet-core';

export const walletCore = createWalletCore({
  adapters: {
    storage: storageAdapter,
    secureStorage: secureStorageAdapter,
    crypto: cryptoAdapter,
    network: networkAdapter,
    messaging: messagingAdapter,
  },
  onEvent: async (event) => {
    // Example: forward to your logging/telemetry pipeline.
    // Avoid logging secrets or full payloads; prefer structured, redacted events.
    console.info('[wallet-core event]', {
      code: event.code,
      message: event.message,
      timestamp: event.timestamp,
    });
  },
});
```

The React Native app can then inject this `walletCore` instance into its state management or dependency injection layer and call:

- `walletCore.balances.getNormalizedBalances(userClient)`
- `walletCore.history.fetchPage(userClient, { cursor, depth })`
- Future operations (send, token management, fee quoting, etc.) as they are exposed from `wallet-core`.

This layout keeps all Keeta-specific validation, history/balance normalization, and protocol rules in `wallet-core` while React Native stays responsible for:

- Providing secure adapters aligned with platform best practices.
- Scheduling operations (for example, background sync, push-triggered refresh).
- Presenting UI and handling user interaction.
