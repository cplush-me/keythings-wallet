# Keythings Wallet

A self-custodial browser extension wallet for the [Keeta Network](https://keeta.com), built on Manifest V3.

[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/keythings-wallet/jhngbkboonmpephhenljbljnpffabloh) · [Documentation](https://docs.keythings.xyz) · [Security policy](./SECURITY.md)

> **Keythings is not an official product of the Keeta Network team.** It is community-maintained. For questions or feedback, contact [info@keythings.xyz](mailto:info@keythings.xyz).

## Source available, not open source

The source is published here so anyone can read, audit, and build it — which matters for a wallet, where you should not have to take a maintainer's word for what the code does.

It is **not** open source under the [OSI definition](https://opensource.org/osd). The [Keeta Token Network Community License](./LICENSE) restricts use that competes with or devalues the Keeta Token Network, grants no trademark rights, and is governed by Wyoming law with binding arbitration. Read it before forking or redistributing. If you need terms permitting unrestricted commercial or competing use, this code is not available to you under those terms.

## Status

- **Current version:** `1.0.0` — the first stable release, and the first published source.
- **Non-custodial:** keys and seed material never leave the user's device; the project never holds user funds.
- **No telemetry:** the extension contains no analytics, tracking, or crash-reporting SDKs.
- **Audit status:** no third-party security audit has been completed.

Leaving beta means the feature set and the extension APIs are considered stable, **not** that the code has been independently reviewed. Until a formal audit is done, size your holdings accordingly: use a dedicated account rather than your main one for anything you would mind losing.

## Repository structure

A [Bun](https://bun.sh) workspace:

| Path | Description |
| --- | --- |
| `apps/extension` | The browser extension (Manifest V3, React 19, TypeScript, Vite, Effect TS). |
| `apps/docs` | Documentation site (Next.js), deployed to [docs.keythings.xyz](https://docs.keythings.xyz). |
| `apps/web` | Marketing site (Next.js), deployed to [keythings.xyz](https://keythings.xyz). `/docs` redirects to the documentation site. |
| `packages/brand` | Brand tokens (colour, typography) and logo assets shared by the sites and the store artwork. |
| `packages/wallet-core` | Platform-agnostic core library wrapping the KeetaNet SDK: accounts, transaction intents, amount formatting, and messaging crypto. |
| `packages/extension-ui` | Shared UI primitives for the extension (Radix UI + Tailwind). |
| `config/` | Shared build, lint, and test configuration. |
| `tests/` | Unit, integration, E2E, and security suites. |
| `tools/` | Build scripts and custom ESLint rules. |

`apps/extension` has no `package.json` of its own — it is built from the repository root.

## Prerequisites

- **[Bun](https://bun.sh) 1.3+** for dependency management and scripts (CI pins 1.3.4).
- **Node.js 20+** for some tooling.

## Quick start

```bash
bun install
```

```bash
bun run build
```

This builds `packages/wallet-core` and then the extension into `apps/extension/dist/`.

### Loading the extension

**Chrome / Brave / Edge**

1. Go to `chrome://extensions/`
2. Enable **Developer mode**
3. Click **Load unpacked** and select `apps/extension/dist/`

**Firefox**

1. Go to `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on**
3. Select any file inside `apps/extension/dist/`

Hot module replacement is disabled deliberately: React Refresh injects inline styles, which violate the extension's `style-src 'self'` Content Security Policy. Rebuild and reload the extension to see changes.

## Development

```bash
bun run check
```

```bash
bun run test:unit
```

Run the full suite — unit, E2E, manifest validation, security suites, and dependency audit — before opening a pull request:

```bash
bun run test
```

### Available scripts

| Command | Description |
| --- | --- |
| `bun run build` | Build `wallet-core`, then the extension. |
| `bun run build:debug` | Build with debug logging and WASM support. |
| `bun run check` | Run `lint` and `typecheck`. |
| `bun run lint` / `lint:fix` | ESLint across the workspace. |
| `bun run typecheck` | TypeScript type checking. |
| `bun run test` | Full test suite. |
| `bun run test:unit` / `test:integration` / `test:e2e` | Targeted test runs. |
| `bun run test:coverage` | Unit and integration tests with coverage. |
| `bun run security:all` | All security suites (comprehensive, advanced, crypto, UI, fuzz). |
| `bun run security:pentest` | Penetration-test harness. |
| `bun run audit` / `audit:deps` | Dependency vulnerability audits. |
| `bun run docs:dev` / `docs:build` | Documentation site. |
| `bun run docs:wallet-core` | Generate `wallet-core` API docs with TypeDoc. |
| `bun run clean:build` / `clean:all` | Remove build artifacts and caches. |

Git hooks install automatically on `bun install` via `simple-git-hooks`: `pre-commit` runs lint and unit tests, `pre-push` runs lint and integration tests. Set `SKIP_SIMPLE_GIT_HOOKS=1` to bypass them.

## Architecture

### Extension layout

The extension is organised feature-first. Domain logic for a feature lives in
`features/<name>/model` and is context-agnostic, so both the popup and the
background service worker can import it. Infrastructure stays in `lib/`, and the
UI stays in `popup/`.

```
apps/extension/src/
├── background/         # MV3 service worker: keyring access, signing, dApp RPC, session control
├── content-scripts/    # Isolated-world bridge that injects the provider
├── inpage/             # The window.keeta provider (main world)
├── popup/              # Wallet UI (also serves the side panel)
├── lib/                # Infrastructure: crypto, storage, session, SDK wrappers, React hooks
├── features/           # Feature logic (auth, contacts, history, messaging, send, storage, swap, tokens)
├── types/              # Shared TypeScript types
└── shared/config/      # Constants shared by the manifest, background and popup
```

Three import boundaries are enforced by ESLint (`config/eslint.config.mjs`), so a
violation fails `bun run lint` rather than review:

- nothing outside `popup/` may import `popup/`;
- `background/`, `content-scripts/` and `inpage/` stay React-free, including
  indirectly through React-dependent `lib/` modules — these run where there is no
  DOM to render into;
- feature models stay free of UI code. Zustand vanilla stores are fine there;
  React is not.

The last two are what make feature logic safe to share with the service worker.

Path alias: `~/*` resolves to `apps/extension/src/*`. Worker-side code imports
feature modules by their full path rather than through a slice's `index.ts`, so
the service-worker bundle does not pull in a whole slice for one function.

### Trust boundaries

The security model treats the in-page provider and the content script as **untrusted**. All secrets and all signing stay in the background service worker.

```
dApp page                  content script              background service worker
window.keeta.request()  →  origin + schema check    →  sender verification
                           RPC method allowlist        capability check
                                                       user approval prompt
                                                       signing
```

Every cross-context message is validated with Effect Schema at the receiving boundary, and senders are verified through extension APIs rather than any origin the page supplies.

### Key management

- 24-word mnemonics generated with `@scure/bip39` using `crypto.getRandomValues`.
- Seed derivation uses the KeetaNet SDK's `seedFromPassphrase`, **not** BIP-39 `mnemonicToEntropy`. Mnemonics are therefore not interoperable with other BIP-39 wallets.
- Secrets are encrypted at rest in two layers: an Argon2id-derived AES-GCM-256 key from the user's password, then re-encryption under a non-extractable device key. Stored in IndexedDB, never in `chrome.storage.local`.
- Sessions auto-lock (default 5 minutes), with progressive delays and lockout after repeated failed unlock attempts. The unlocked seed is held wrapped in `chrome.storage.session`, which the browser clears on close.

### Tech stack

- **Effect TS v3** for async flow, typed errors, dependency injection via Layers, and Schema validation at every boundary. Errors are values; the codebase does not throw.
- **React 19**, **Tailwind CSS v4**, and **Radix UI** for the interface.
- **TanStack Query v5** for server state, **Zustand** for client state, **Dexie** for cached on-chain data.
- **@noble/\*** and **@scure/\*** for cryptography; WebCrypto for AES-GCM.
- **Vitest** and **Playwright** for tests, plus custom fuzzing and security suites.

## Security

Report vulnerabilities privately — see [SECURITY.md](./SECURITY.md). **Do not open a public issue for a security bug.**

Known limitations worth understanding before relying on this wallet:

- No third-party audit has been performed.
- The extension requests broad `host_permissions` (`https://*/*`, `wss://*/*`) so users can point it at arbitrary Keeta resolver and anchor endpoints. This is a deliberate trade-off, and a broad one.
- Encrypted messaging provides no forward secrecy, so that messages remain recoverable from the seed.
- Test coverage thresholds are currently low and measure only part of the codebase.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Contributions are accepted under the terms of the [license](./LICENSE) — please read it first, as it is more restrictive than a typical open-source license.

## License

[Keeta Token Network Community License](./LICENSE). Source available; see [Source available, not open source](#source-available-not-open-source) above.
