# @keetanetwork/wallet-core

`@keetanetwork/wallet-core` is the reusable core library that powers the Keythings Wallet browser extension. It wraps common KeetaNet SDK patterns (account derivation, history normalisation, pagination, permissions, and client bootstrapping) so you can integrate Keeta wallet flows without pulling in private SDK internals.

## Features

- **Idiomatic Effect TS:** Built with `Effect.gen` and `Effect.Schema` for robust, type-safe error handling and resource management.
- **Shared Core:** Used by both the Keythings Wallet MV3 extension and mobile app.
- **Strongly Typed:** Zod and Effect Schema validation at all boundaries.
- **Opinionated Helpers:** Wraps `@keetanetwork/keetanet-client` for secure key management and signing.

## Architecture & Patterns

This library adheres to "Idiomatic Effect TS" patterns to ensure reliability and safety in financial contexts.

### 1. No-Throw Policy (Errors as Values)

We do not use `throw`. All fallible operations return an `Effect<Success, Error>`. This ensures all errors are typed and handled explicitly.

```typescript
// BAD:
// async function getBalance() {
//   throw new Error('Network error');
// }

// GOOD:
const getBalance = (address: string) => 
  Effect.gen(function* () {
    const client = yield* KeetaClient;
    return yield* Effect.tryPromise({
      try: () => client.getBalance(address),
      catch: (unknown) => new NetworkError({ cause: unknown })
    });
  });
```

### 2. Generator Syntax (`Effect.gen`)

We use `Effect.gen` and `yield*` for readable, linear async flows that look like `async/await` but preserve the full power of the Effect runtime (interruption, context, error channels).

### 3. Dependency Injection (`Context` & `Layer`)

External dependencies (Storage, Networking, Crypto) are defined as `Context.Tag` services and provided via `Layers`. This makes testing easy and implementation swappable.

```typescript
// Define the service interface
export class SecureStorage extends Context.Tag("SecureStorage")<
  SecureStorage,
  { get: (key: string) => Effect.Effect<Uint8Array | null> }
>() {}

// Usage
const loadKey = Effect.gen(function* () {
  const storage = yield* SecureStorage;
  return yield* storage.get("master-key");
});
```

### 4. Schema-First Validation

We use `Effect.Schema` (and Zod where legacy dictates) to validate all inputs and outputs. Validation errors are tracked in the error channel.

## Installation

```bash
bun add @keetanetwork/wallet-core
# or
npm install @keetanetwork/wallet-core
```

## Development

This package is built from the repository root using Bun workspaces.

- Run a build from the workspace root:

```bash
bun install
bun run build
```

- Or build just this package:

```bash
cd packages/wallet-core
bun run build
```

## Security

This library is intended for use in security-sensitive contexts (wallets, key management, signing).

- **Secrets Management:** Uses `Effect.acquireRelease` to ensure sensitive memory is cleared (zeroed out) after use.
- **Input Validation:** All untrusted input is validated using Schema.
- **Audit:** Dependencies are regularly audited.

For responsible disclosure and vulnerability handling, follow the process in the root `SECURITY.md` of the repository.

## License

This package is licensed under the same Keeta Token Network Community License as the rest of the repository.

See the root `LICENSE` file of the repository for the authoritative license text.