# AGENTS Instructions

This repo builds a security-first browser extension wallet. Optimize for safety over convenience.

## Non-Negotiables (Security First)

1. **No secrets in logs**: never log mnemonics, private keys, seed material, signatures, auth tokens, or decrypted sensitive payloads.
2. **Extension boundaries**: treat `inpage` and `content script` as untrusted; keep secrets and signing in the background/service worker unless the codebase explicitly does otherwise.
3. **User consent for signing**: never sign or broadcast anything without explicit user approval; show the requesting origin/network in the approval UI.
4. **Message safety**: validate every cross-context message with Zod and enforce sender/origin checks; drop unknown message types.
5. **No remote code**: no `eval`, `new Function`, remote script loading, or HTML injection without sanitization; keep CSP strict.
6. **Validate untrusted data**: use Zod for all external data (RPC/API responses, user input, storage reads, and messages).

## Build, Lint, and Test Commands

### Core Commands
```bash
bun run lint              # Lint all source files
bun run lint:fix          # Lint and auto-fix issues
bun run typecheck         # Run TypeScript type checking
bun run build             # Build wallet-core, then extension
bun run build:debug       # Build with debug flags and WASM support
bun run check             # Run lint + typecheck
```

### Testing
```bash
bun run test              # Full test suite (unit, e2e, security, audit)
bun run test:watch        # Watch mode for unit/integration tests
bun run test:coverage     # Run tests with coverage report
bun run test:ci           # CI-mode test run with coverage

# Single test file
bun vitest run tests/unit/store/keeta-store.test.ts
bun vitest run tests/integration/session-manager.test.ts

# Single test by name
bun vitest run -t "should encrypt and decrypt mnemonic"

# Security tests
bun run security:comprehensive   # Core security tests
bun run security:advanced        # Advanced security suites
bun run security:crypto          # Cryptographic security tests
bun run security:ui              # UI/UX security tests
bun run security:fuzz            # Fuzzing tests
bun run security:all             # All security tests
bun run security:memory-safe     # Memory safety tests
bun run security:pentest         # Penetration testing suite
```

### Dependency Audits
```bash
bun run audit                 # Audit dependencies
bun run audit:deps            # Detailed dependency audit
bun run check:bundle          # Check bundle size
```

### Cleanup
```bash
bun run clean:build          # Remove build artifacts
bun run clean:all            # Remove all generated files
```

## Code Style Guidelines

### Formatting
- **Indentation**: Tabs, not spaces
- **Semicolons**: Never use (ASI)
- **Trailing commas**: Never
- **Quotes**: Single quotes
- **Arrow functions**: Parentheses around parameters
- **Object spacing**: Space inside curly braces, no space for nested objects

```typescript
// Correct
const add = (a: number, b: number): number => a + b;

interface User {
	id: string;
	name: string;
	profile?: {
		email: string;
		avatar: string;
	};
}

// Incorrect
const add = (a,b) => { return a + b; };
```

### Imports
- Use TypeScript `import type` for type-only imports
- Use path aliases (`~/` for extension, `@keetanetwork/wallet-core` for wallet-core)
- Never import from `@keetanetwork/keetanet-client` or `@keetanetwork/anchor` directly
- Use shared UI primitives from `@keythings/extension-ui`, not third-party UI kits

```typescript
import type { User, Session } from '~/lib/types';
import { useUIStore } from '~/stores/ui-store';
import { Button, Input } from '@keythings/extension-ui';
```

### Type Definitions
- **No type assertions**: Use `as const`, type guards, or Zod validation instead
- **Consistent-type-imports**: Use `import type` for types
- **Array types**: Use `Array<T>` syntax, not `T[]`
- **Index signatures**: Use `Record<K, V>` or index signatures, not plain objects

```typescript
// Correct
const user = { id: '1', name: 'Alice' } as const;
const users: Array<User> = [];
const config: Record<string, Config> = {};

// Incorrect
const user = { id: '1', name: 'Alice' } as User;
const users: User[] = [];
const config: { [key: string]: Config } = {};
```

### Naming Conventions
- **CamelCase** for variables, functions, methods
- **PascalCase** for types, interfaces, classes, enums
- **SCREAMING_SNAKE_CASE** for constants
- **Prefix unused parameters** with `_ignore` (e.g., `_ignore: void`)
- **No locale casing**: Use `.toLowerCase()` / `.toUpperCase()`, not locale variants

```typescript
const MAX_RETRY_COUNT = 3;
interface WalletState {}
function encryptPrivateKey(key: string, _ignore: void): Uint8Array {}
const formatted = value.toUpperCase();
```

### Error Handling (Effect TS v3)
- **Never use `throw`**: Errors are values in the `Failure` channel
- **Use `Effect.try` / `Effect.tryPromise`** for fallible operations
- **Prefer `Effect.gen`** for readable async flows
- **Annotate complex Effects**: `Effect<Success, Failure, Requirements>`
- **Redact errors**: Never log raw errors containing secrets

```typescript
const fetchBalance = (address: string): Effect<BigInt, WalletError, KeetaSdkService> =>
	Effect.gen(function* () {
		const sdk = yield* KeetaSdkService;
		const balance = yield* Effect.tryPromise(() => sdk.getBalance(address));
		return balance;
	});
```

### Input Validation
- **Use Zod** for all untrusted inputs (RPC responses, user input, storage reads, messages)
- **Never use `JSON.parse()` directly**: Use `safeParseJson()` / `safeParseJsonSimple()`
- **Validate at boundaries**: Validate messages, API responses, and storage reads

```typescript
import { safeParseJson } from '~/lib/safe-json';
import { z } from 'zod';

const UserSchema = z.object({
	id: z.string(),
	name: z.string(),
});

const result = safeParseJson(raw, UserSchema);
if (!result.success) {
	return Effect.fail(new ValidationError(result.error));
}
```

### React Components
- **Use shared primitives** from `@keythings/extension-ui`
- **No raw `<button>`/`<input>`/`<textarea>`** in popup code
- **Use Tailwind tokens** (`text-text`, `bg-surface`) instead of inline `var(...)`
- **Prefer Zustand** over `useState` for shared state

```typescript
import { Button, Input } from '@keythings/extension-ui';
import { useUIStore } from '~/stores/ui-store';

export const SettingsForm = () => {
	const theme = useUIStore(s => s.theme);
	return <Input placeholder="Username" />;
};
```

## Effect TS v3 Coding Standard

### Dependency Injection via Layers
- Define services as `Context.Tag`
- Provide external dependencies via `Effect.provide(Layer)`

```typescript
const KeetaSdkService = Context.Tag<KeetaSdk>();

const LiveKeetaSdk: Layer<KeetaSdkService, never> = Layer.effect(
	KeetaSdkService,
	Effect.gen(function* () {
		const sdk = yield* Effect.tryPromise(() => createKeetaSdk());
		return sdk;
	}),
);
```

### Robustness Patterns
- **Retries**: Add `.pipe(Effect.retry(Schedule...))` for network calls
- **Timeouts**: Use `Effect.timeout` to prevent UI hangs
- **Concurrency**: Use `Effect.all` with `{ concurrency: "inherit" }`
- **Scoped resources**: Use `Effect.scoped` for lifecycle cleanup

```typescript
const withSession = Effect.acquireRelease(
	openSession(),
	(session) => Effect.sync(() => session.close()),
);
```

### Security-Critical Cleanup
- **Guaranteed cleanup**: Use `Effect.acquireRelease` for secrets
- **Uninterruptible cleanup**: Wrap in `Effect.uninterruptible`
- **Zero buffers**: Always zero `Uint8Array` buffers in finalizers

```typescript
const withSeed = Effect.acquireRelease(
	loadSeed(),
	(seed) => Effect.uninterruptible(Effect.sync(() => seed.fill(0))),
);
```

## Zustand State Management

### Stores
- **`keeta-store.ts`**: Core app state (client, account, network, session)
- **`ui-store.ts`**: Shared UI state (toasts, modals, loading, theme)

### Usage
- Use selectors to minimize re-renders: `useUIStore(s => s.theme)`
- Use exported actions: `showToast('Done!', 'success')`

### Security Exclusions (Never Persist)
- Seeds, mnemonics, private keys
- Session tokens
- Encrypted payloads
- Any data from `sessionManager` or `secure-store`

## Extension Wallet Security Model

### Context Boundaries
- Never expose secrets to `window`, DOM, or page JS
- Keep secrets in background/service worker
- No new `permissions` / `host_permissions` without justification

### Messaging
- Validate all messages with Zod at receiving boundary
- Verify sender via extension APIs, not user-provided `origin`
- Allowlist message types; reject unknown messages

### Storage
- Never store raw secrets unencrypted
- Avoid `localStorage` / `chrome.storage.sync` for secrets
- Use IndexedDB for extension caches; validate on read

### Crypto
- Use `crypto.getRandomValues` for security randomness
- Do not implement crypto primitives; use WebCrypto or existing paths

## Commands After Every Change

```bash
bun run lint
bun run typecheck
bun run build
```

## Pre-Commit Checklist

- [ ] `bun run lint` passes (no warnings/errors)
- [ ] `bun run typecheck` passes
- [ ] `bun run build` passes (built once)
- [ ] `bun run audit` shows no high-severity vulnerabilities
- [ ] All cross-context messages validated and sender-checked
- [ ] No new permissions/host permissions without justification
- [ ] No secrets logged or stored unsafely
