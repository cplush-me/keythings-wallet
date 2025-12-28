# Keythings Wallet Monorepo

## Project Overview

Keythings Wallet is a monorepo containing a secure, non-custodial wallet ecosystem for the KeetaNet blockchain. It serves as a reference implementation for building secure wallet flows using the KeetaNet Client SDK.

### Key Components

*   **`apps/extension`**: A Chrome Manifest V3 browser extension (React, TypeScript, Vite, Zustand).
*   **`apps/mobile`**: A mobile wallet application (React Native, Expo, NativeWind, Expo Router).
*   **`packages/wallet-core`**: A reusable TypeScript library (`@keetanetwork/wallet-core`) wrapping the KeetaNet SDK with an adapter-based architecture.

## Building and Running

### Mandatory Wrap-up Commands
After finishing a task, you **must** run these commands and ensure zero errors/warnings:
```bash
bun run lint --fix
bun run typecheck
bun run build
```

### Key Commands

| Command | Description |
| :--- | :--- |
| `bun install` | Install workspace dependencies. |
| `bun run build` | Builds `@keetanetwork/wallet-core` and extension bundle. |
| `bun run check` | Runs linting and type checking. |
| `bun run test` | Runs the full test suite (unit, integration, E2E, security). |
| `bun run security` | Runs all security suites and dependency audits. |

## Development & Security Conventions

### Non-Negotiable Security Rules
*   **Safety Over Convenience**: Optimize for security in all decisions.
*   **No Secrets in Logs**: Never log mnemonics, private keys, seed material, or decrypted payloads.
*   **Context Boundaries**: Treat `inpage` and `content scripts` as untrusted. Signing/Secrets must stay in the background/service worker.
*   **User Consent**: Never sign/broadcast without explicit user approval.
*   **Message Safety**: Validate ALL cross-context messages with Zod; enforce sender/origin checks.
*   **No Remote Code**: No `eval`, `new Function`, or remote script loading. Keep CSP strict.
*   **Input Validation**: Use Zod schemas + `.safeParse()` for all external data and user input.
*   **No bypasses**: Never use `// eslint-disable` or `// @ts-ignore`.

### Engineering Rules
*   **Zero-Tolerance Linting**: Fix lint errors/warnings immediately.
*   **Input Handling**: Do not call `JSON.parse()` directly; use `safeParseJson` from `~/lib/safe-json`.
*   **Locale Casing**: Use `.toLowerCase()` / `.toUpperCase()` instead of `.toLocale...` variants.
*   **Crypto Hygiene**: Use `crypto.getRandomValues`. Do not implement custom crypto primitives.

### Effect TS v3 Coding Standard

When writing TypeScript, prefer Effect patterns for async operations, error handling, and resource management.

#### Error Handling
*   **No throwing**: Never use `throw`. Avoid `try/catch` in application logic.
*   **Effect.try / Effect.tryPromise**: Wrap fallible operations. Errors are values tracked in the `Failure` channel.
*   **Keep Zod at boundaries**: Validate untrusted data with Zod + `safeParse`; map failures into Effect errors. Do not replace Zod with Effect Schema.
*   **Catch defects**: Use `Effect.catchAllDefect` to handle unexpected runtime errors and log them securely without leaking secrets.

#### Generator Syntax
*   **Prefer `Effect.gen`**: Use generator syntax (`yield*`) for readable async flows:
    ```typescript
    const fetchBalance = (address: string) => Effect.gen(function* () {
      const sdk = yield* KeetaSdkService;
      const balance = yield* Effect.tryPromise(() => sdk.getBalance(address));
      return balance;
    });
    ```

#### Dependency Injection
*   **Use Context.Tag**: Define services as `Context.Tag` instead of hardcoding imports.
*   **Provide via Layers**: All external dependencies (blockchain APIs, storage, extension APIs) must be provided via `Effect.provide(Layer)`.

#### Robustness Patterns
*   **Retries**: Add `.pipe(Effect.retry(Schedule...))` to network/blockchain calls.
*   **Timeouts**: Use `Effect.timeout` for external calls to prevent UI hangs.
*   **Concurrency**: Use `Effect.all` with `{ concurrency: "inherit" }` or explicit limits for batched operations.
*   **Scoped Resources**: Use `Effect.scoped` and finalizers for lifecycle cleanup (e.g., session lock, cache wipe).

#### Security-Critical Patterns
*   **Guaranteed cleanup with `acquireRelease`**: For secrets (seeds, keys), use `Effect.acquireRelease` to ensure cleanup runs even on failure or interruption:
    ```typescript
    const withSeed = Effect.acquireRelease(
      loadSeed(),
      (seed) => Effect.sync(() => seed.fill(0)) // Zero the buffer
    );
    ```
*   **Uninterruptible cleanup**: Wrap critical cleanup in `Effect.uninterruptible` to prevent partial wipes.
*   **Secret zeroing**: Always zero `Uint8Array` buffers in finalizers before releasing references.
*   **Redact errors**: Map failures through `secureLogger` before logging; never expose raw error objects containing secrets.

#### Type Explicitness
*   **Annotate complex Effects**: `Effect<Success, Failure, Requirements>` for self-documenting code during security audits.

### Zustand State Management

Use Zustand for React state management. The codebase provides two stores:

#### Stores
*   **`keeta-store.ts`**: Core app state (client, account, network, session status). Uses `subscribeWithSelector` middleware.
*   **`ui-store.ts`**: Shared UI state (toasts, modals, loading, theme). Uses `subscribeWithSelector` + `persist` middleware.

#### Usage Patterns
*   **Selectors**: Always use selectors to minimize re-renders:
    ```typescript
    const theme = useUIStore((s) => s.theme);
    const { account, network } = useKeeta((s) => ({ account: s.account, network: s.network }));
    ```
*   **Actions**: Use exported action functions instead of inline `setState`:
    ```typescript
    import { showToast, setTheme } from '~/lib/ui-store';
    showToast('Success!', 'success');
    ```

#### CAUTION: Security Exclusions
The following **MUST** remain outside Zustand persist:
*   Seeds, mnemonics, private keys
*   Session tokens
*   Encrypted payloads
*   Any data handled by `sessionManager` or `secure-store`

Only non-sensitive UI preferences (e.g., theme) may use the `persist` middleware.

## Directory Structure

*   `apps/extension/`: Browser extension source.
    *   `src/background/`: MV3 Service Worker (Security/Logic).
    *   `src/popup/`: UI views.
    *   `src/content-scripts/`: Communication bridge.
    *   `src/inpage/`: Provider injection.
*   `apps/mobile/`: Mobile application source.
*   `packages/wallet-core/`: Core logic library (Reusable).
*   `tests/`: Comprehensive test suites (fuzzing, crypto, UI, pentest).
*   `docs/adr/`: Architecture Decision Records (Read these for context).