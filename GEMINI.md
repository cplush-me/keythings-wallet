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