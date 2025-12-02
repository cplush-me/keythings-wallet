# @keetanetwork/wallet-core

`@keetanetwork/wallet-core` is the reusable core library that powers the Keythings Wallet browser extension. It wraps common KeetaNet SDK patterns (account derivation, history normalisation, pagination, permissions, and client bootstrapping) so you can integrate Keeta wallet flows without pulling in private SDK internals.

## Features

- Shared core used by the Keythings Wallet MV3 extension
- Strongly-typed TypeScript APIs
- Opinionated helpers around the official `@keetanetwork/keetanet-client` (KeetaNet Client SDK)
- Designed for security-sensitive environments (key management, signing, permissions)

## Installation

```bash
bun add @keetanetwork/wallet-core
# or
npm install @keetanetwork/wallet-core
```

## Usage (example)

```ts
import { createWalletCore, createUserClientForSeed } from '@keetanetwork/wallet-core';

const walletCore = createWalletCore({
  adapters: {
    storage: myStorageAdapter,
    secureStorage: mySecureStorageAdapter,
    crypto: myCryptoAdapter,
    network: myNetworkAdapter,
    messaging: myMessagingAdapter,
  },
  onEvent(event) {
    console.log('[wallet-core event]', event);
  },
});

const { client } = await createUserClientForSeed('main', seedBytes);
const balances = await walletCore.balances.getNormalizedBalances(client);
const history = await walletCore.history.fetchPage(client, { depth: 10 });
```

- `createWalletCore` returns a single-threaded instance with strongly-typed `history`, `balances`, and `events` helpers.
- All configuration is validated via Zod up front—callers get `WalletCoreError` with compact `code` values (`validation`, `network`, `policy`, `security`, `internal`).
- Security/policy events are emitted through the optional `onEvent` handler so hosts can log or forward them.

See `examples/node-host/` for a minimal Node reference host that wires JSON-file storage, Node crypto, and fetch to `createWalletCore`.

### Core helpers (selected)

- `getNormalizedBalances(client)`: normalises the underlying SDK balance response into a stable `NormalizedBalance[]` shape.
- `fetchHistoryPage(client, options)`: produces canonical wallet history with fee-only operations filtered out and cursor-based pagination.
- `createUserClientForSeed(network, seed, options?)`: bootstraps a `UserClient` and derived account from a hex seed or mnemonic.
- `quoteBuilderFee(client, builder)`: computes the lowest available network fee across vote quotes for a prepared builder.
- `destroyUserClient(client)`: safely tears down a `UserClient` instance, ignoring double-destroy errors.
- `recoverFromVotingConflict(client)`: attempts to recover a client from a voting-conflict state with a clear error message on failure.

## Adapter test helpers

Wallet hosts can quickly validate their adapter implementations using the exported helpers:

```ts
import {
  testStorageAdapter,
  testSecureStorageAdapter,
  testCryptoAdapter,
  testNetworkAdapter,
  testMessagingAdapter,
} from '@keetanetwork/wallet-core';

await testStorageAdapter(myStorageAdapter);
await testSecureStorageAdapter(mySecureStorageAdapter);
await testCryptoAdapter(myCryptoAdapter, { length: 64 });
await testNetworkAdapter(myNetworkAdapter);
await testMessagingAdapter(myMessagingAdapter, {
  request: { method: 'wallet_ping' },
  expectedResponse: { ok: true },
});
```

Each helper enforces simple invariants (read-after-write, encrypted round-trips, randomness quality, JSON fetch sanity, messaging responses) and throws `WalletCoreError` with context if the adapter violates expectations.

For more advanced patterns (permissions, history pagination, fee quoting, etc.), see the Keythings Wallet repository documentation.

## Repository & Docs

- Monorepo: https://github.com/moww20/keythings-wallet-monorepo
- Wallet app README: see the root `README.md` in the monorepo
- Security guidance: see `SECURITY.md` in the monorepo

## Development

This package is built from the monorepo root using Bun workspaces.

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

- Never log mnemonics, private keys, or raw signing material
- Validate all untrusted input using Zod or equivalent schemas
- Keep dependencies up to date and run `bun audit` regularly

For responsible disclosure and vulnerability handling, follow the process in the root `SECURITY.md` of the monorepo.

## License

This package is licensed under the same Keeta Token Network Community License as the rest of the monorepo.

See the root `LICENSE` file of the repository for the authoritative license text.
