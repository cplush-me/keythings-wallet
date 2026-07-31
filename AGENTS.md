# AGENTS Instructions

Security-first browser extension wallet. Optimize for safety over convenience.

## Non-Negotiables (Security First)

1. **No secrets in logs**: never log mnemonics, private keys, seed material, signatures, auth tokens, or decrypted payloads.
2. **Extension boundaries**: treat `inpage` and `content script` as untrusted; keep secrets and signing in background/service worker.
3. **User consent for signing**: never sign or broadcast without explicit user approval; show requesting origin/network.
4. **Message safety**: validate every cross-context message with Effect Schema and enforce sender/origin checks.
5. **No remote code**: no `eval`, `new Function`, remote script loading, or HTML injection; keep CSP strict.
6. **Validate untrusted data**: use Effect Schema for all external data (RPC/API responses, user input, storage reads, messages).

## Required Skill Usage (Effect TS Standard)

- **Default requirement**: use the `effect-ts-keythings` skill for any TypeScript/TSX changes, especially Effect migrations, background/service-worker handlers, cross-context messaging, storage/network/crypto flows, or schema validation work.
- **Only skip** when the task is clearly non-code or unrelated to Effect/TypeScript (e.g., copy edits, images).
- **When in doubt**: assume the skill applies and follow its guidance.

## Build, Lint, and Test Commands

```bash
bun run lint              # Lint all source files
bun run lint:fix          # Lint and auto-fix issues
bun run typecheck         # Run TypeScript type checking
bun run build             # Build wallet-core, then extension
bun run build:debug       # Build with debug flags and WASM support
bun run check             # Run lint + typecheck

bun run test              # Full test suite (unit, e2e, security, audit)
bun run test:watch        # Watch mode for unit/integration tests
bun vitest run --config ./config/vitest.config.ts tests/unit/lib/chain-error-messages.test.ts
bun vitest run -t "should encrypt and decrypt mnemonic"
bun run security:all      # All security tests

bun run clean:build       # Remove build artifacts
bun run clean:all         # Remove all generated files
```

## Code Style Guidelines

### Formatting
- **Indentation**: Tabs, not spaces
- **Semicolons**: Always terminate statements
- **Trailing commas**: Never
- **Quotes**: Single quotes
- **Arrow functions**: Parentheses around parameters
- **Curly braces**: Always use for conditionals/loops
- **Return await**: Always await in async functions

### Imports
- Use TypeScript `import type` for type-only imports
- Use path aliases (`~/` for extension, `@keetanetwork/wallet-core` for wallet-core)
- Never import from `@keetanetwork/keetanet-client` or `@keetanetwork/anchor` directly
- Use shared UI primitives from `@keythings/extension-ui`

```typescript
import type { TokenFieldType } from '~/types/token';
import { showToast } from '~/lib/ui-store';
import { Button, Input } from '@keythings/extension-ui';
```

### Type Definitions
- **No type assertions**: Use `as const`, type guards, or Effect Schema validation
- **Array types**: Use `Array<T>` syntax, not `T[]`
- **Index signatures**: Use `Record<K, V>` or index signatures, not plain objects
- **BigInt literals**: Use `0n` instead of `BigInt(0)`

```typescript
const user = { id: '1', name: 'Alice' } as const;
const users: Array<User> = [];
const config: Record<string, Config> = {};
```

### Naming Conventions
- **CamelCase** for variables, functions, methods
- **PascalCase** for types, interfaces, classes, enums
- **SCREAMING_SNAKE_CASE** for constants
- **Prefix unused parameters** with `_ignore`
- **No locale casing**: Use `.toLowerCase()` / `.toUpperCase()`

### Error Handling (Effect TS v3)
- **Never use `throw`**: Errors are values in the `Failure` channel
- **Use `Effect.try` / `Effect.tryPromise`** for fallible operations
- **Prefer `Effect.gen`** for readable async flows
- **Annotate complex Effects**: `Effect<Success, Failure, Requirements>`

```typescript
const fetchBalance = (address: string): Effect<BigInt, WalletError, KeetaSdkService> =>
	Effect.gen(function* () {
		const sdk = yield* KeetaSdkService;
		const balance = yield* Effect.tryPromise(() => sdk.getBalance(address));
		return balance;
	});
```

### Input Validation (Effect Schema)
- **Use Effect Schema** (`Schema` from `effect`) for all untrusted inputs
- **Never use `JSON.parse()` directly**: Use `safeParseJson()` / `safeParseJsonSimple()`
- **Validate at boundaries**: Validate messages, API responses, and storage reads

```typescript
import { safeParseJson } from '~/lib/safe-json';
import { Schema } from 'effect';

const UserSchema = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
});

const result = safeParseJson(raw, UserSchema);
if (!result.success) {
	return Effect.fail(new ValidationError(result.error));
}
```

### React Components
- **Use shared primitives** from `@keythings/extension-ui`
- **No raw `<button>`/`<input>`/`<textarea>`** in popup code
- **Use Tailwind tokens** (`text-text`, `bg-surface`) instead of `var(--...)`
- **Prefer Zustand** over `useState` for shared state

## Effect TS v3 Patterns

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
- **Cleanup**: Use `Effect.acquireRelease` for guaranteed cleanup of resources

```typescript
const withSession = Effect.acquireRelease(
	openSession(),
	(session) => Effect.sync(() => session.close()),
);
```

## Extension Wallet Security Model

- Never expose secrets to `window`, DOM, or page JS
- Keep secrets in background/service worker
- No new `permissions` / `host_permissions` without justification
- Validate all messages with Effect Schema at receiving boundary
- Verify sender via extension APIs, not user-provided `origin`
- Never store raw secrets unencrypted; use IndexedDB for caches

## Commands After Every Change

```bash
bun run lint && bun run typecheck && bun run build
```
