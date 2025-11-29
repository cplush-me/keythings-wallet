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
import { createWalletClient } from "@keetanetwork/wallet-core";

async function bootstrapWallet(seedPhrase: string) {
  const client = await createWalletClient({ seedPhrase });

  const accounts = await client.listAccounts();
  const primary = accounts[0];

  // Use the client to fetch balances, submit transactions, etc.
  return { client, primary };
}
```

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
