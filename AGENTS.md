# AGENTS Instructions

This repo builds a security-first browser extension wallet. Optimize for safety over convenience.

## Non-Negotiables (Security First)

1. **No secrets in logs**: never log mnemonics, private keys, seed material, signatures, auth tokens, or decrypted sensitive payloads.
2. **Extension boundaries**: treat `inpage` and `content script` as untrusted; keep secrets and signing in the background/service worker unless the codebase explicitly does otherwise.
3. **User consent for signing**: never sign or broadcast anything without explicit user approval; show the requesting origin/network in the approval UI.
4. **Message safety**: validate every cross-context message with Zod and enforce sender/origin checks; drop unknown message types.
5. **No remote code**: no `eval`, `new Function`, remote script loading, or HTML injection without sanitization; keep CSP strict.
6. **Validate untrusted data**: use Zod for all external data (RPC/API responses, user input, storage reads, and messages).

## Engineering Rules

- **Build discipline**: run `bun run build` exactly once per change (only rerun if it failed and you fixed the failure).
- **Zero-tolerance linting**: fix lint errors/warnings immediately; do not continue until clean.
- **No bypasses**: do not use `// eslint-disable` or `// @ts-ignore`.
- **No locale casing**: do not use `toLocaleLowerCase()` / `toLocaleUpperCase()`; use `.toLowerCase()` / `.toUpperCase()`.

## Input Validation & Parsing (Mandatory)

- Use Zod schemas + `.safeParse()` for all untrusted inputs.
- Do not call `JSON.parse()` in application code; use `safeParseJson` / `safeParseJsonSimple` from `~/lib/safe-json` with Zod schemas.
- Try/catch is only for I/O (fetch/storage/extension APIs) and truly unexpected runtime failures; validate outputs after success.

## Effect TS v3 Coding Standard

Prefer Effect patterns for async operations, error handling, and resource management.

### Error Handling
- **No throwing**: Never use `throw`. Avoid `try/catch` in application logic.
- Use `Effect.try` or `Effect.tryPromise` to wrap fallible operations. Errors are values tracked in the `Failure` channel.
- Keep Zod at message/API boundaries; map `safeParse` failures into typed Effect errors.
- Use `Effect.catchAllDefect` to handle unexpected runtime errors and log them securely.

### Generator Syntax
- **Prefer `Effect.gen`**: Use generator syntax (`yield*`) for readable async flows:
  ```typescript
  const fetchBalance = (address: string) => Effect.gen(function* () {
    const sdk = yield* KeetaSdkService;
    const balance = yield* Effect.tryPromise(() => sdk.getBalance(address));
    return balance;
  });
  ```

### Dependency Injection via Layers
- Define services as `Context.Tag` instead of hardcoding imports.
- Provide all external dependencies (blockchain APIs, storage, extension APIs) via `Effect.provide(Layer)`.

### Robustness Patterns
- **Retries**: Add `.pipe(Effect.retry(Schedule...))` to network/blockchain calls.
- **Timeouts**: Use `Effect.timeout` for external calls to prevent UI hangs.
- **Concurrency**: Use `Effect.all` with `{ concurrency: "inherit" }` or explicit limits for batched operations.
- **Scoped Resources**: Use `Effect.scoped` and finalizers for lifecycle cleanup (e.g., session lock, cache wipe).

### Security-Critical Patterns
- **Guaranteed cleanup with `acquireRelease`**: For secrets (seeds, keys), use `Effect.acquireRelease` to ensure cleanup runs even on failure or interruption:
  ```typescript
  const withSeed = Effect.acquireRelease(
    loadSeed(),
    (seed) => Effect.sync(() => seed.fill(0)) // Zero the buffer
  );
  ```
- **Uninterruptible cleanup**: Wrap critical cleanup in `Effect.uninterruptible` to prevent partial wipes.
- **Secret zeroing**: Always zero `Uint8Array` buffers in finalizers before releasing references.
- **Redact errors**: Map failures through `secureLogger` before logging; never expose raw error objects containing secrets.

### Type Explicitness
- Annotate complex Effects: `Effect<Success, Failure, Requirements>` for self-documenting code during security audits.

## Zustand State Management

Use Zustand for React state management instead of scattered `useState` calls.

### Stores
- **`keeta-store.ts`**: Core app state (client, account, network, session). Uses `subscribeWithSelector`.
- **`ui-store.ts`**: Shared UI state (toasts, modals, loading, theme). Uses `subscribeWithSelector` + `persist`.

### Usage
- Use selectors to minimize re-renders: `useUIStore((s) => s.theme)`
- Use exported actions: `showToast('Done!', 'success')`, `setTheme('dark')`

### CAUTION: Security Exclusions
The following **MUST** remain outside Zustand persist:
- Seeds, mnemonics, private keys
- Session tokens
- Encrypted payloads
- Any data handled by `sessionManager` or `secure-store`

Only non-sensitive UI preferences may use the `persist` middleware.

## Extension Wallet Security Model (Must Follow)

### Context & Permission Boundaries

- Assume webpages are hostile. Never expose secrets to `window`, DOM, or page JS.
- Avoid adding new `permissions` / `host_permissions` / `externally_connectable` entries. If unavoidable, document why and keep it minimal.
- Treat manifest/CSP changes as security-critical and call them out explicitly in review.

### Messaging (Background <-> UI/CS/Inpage)

- Validate message payloads with Zod at the receiving boundary.
- Verify the sender: do not rely on a user-provided `origin` field; use extension APIs/sender metadata.
- Require an allowlist of message types and explicit handlers; unknown messages must be rejected.
- Never forward arbitrary inpage requests to privileged actions (signing, key access, permissions) without explicit allowlists and validation.

### Storage & Caching

- Never store raw mnemonics/private keys unencrypted.
- Do not put secrets in `localStorage` or `chrome.storage.sync`.
- Persistent caches should be owned by the background/service worker (not inpage/content scripts).
- If you cache data for the extension, prefer IndexedDB for persistence, and treat cached data as untrusted on read (validate + version/TTL when appropriate).

### Crypto Hygiene

- Use `crypto.getRandomValues` for randomness (never `Math.random` for security decisions).
- Do not implement cryptography primitives; use existing, reviewed code paths and WebCrypto where the repo already does.

### Dependency Hygiene

- Minimize new dependencies; treat crypto/auth/storage/network dependencies as security-critical.
- When changing dependencies, run `bun run audit` and review changelogs for security-impacting changes.

### Network Safety

- Never send secrets off-device.
- Treat all RPC/API responses as untrusted and validate with Zod before use.

## UI Conventions (When Touching UI)

- Use shared primitives from `src/components/ui` instead of ad-hoc elements.
- Avoid hardcoded strings; use i18n keys.

## Commands After Every Change (Mandatory)

Run these when the implementation is ready:

```bash
bun run lint
bun run typecheck
bun run build
```

## Pre-Commit Checklist

- [ ] `bun run lint` passes (no warnings/errors)
- [ ] `bun run typecheck` passes
- [ ] `bun run build` passes (built once; rerun only if fixing build failures)
- [ ] `bun run audit` shows no high-severity vulnerabilities (when changing deps)
- [ ] All cross-context messages validated and sender-checked
- [ ] No new permissions/host permissions without justification
- [ ] No secrets logged or stored unsafely
