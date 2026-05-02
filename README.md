# Keythings Wallet Monorepo

**Important:** Keythings Wallet is a community-maintained browser extension that helps you interact with the Keeta Network. **Please note that the project is currently in its Beta phase and is not yet open-sourced.** We are rapidly iterating on our core primitives to ensure absolute stability. Upon reaching version v1.0.0, Keythings will transition from Beta to its Official Release and will be fully open-sourced to the community.

**Keythings is not an official product of the Keeta Network team.** For questions or feedback, please contact the maintainers at [info@keythings.xyz](mailto:info@keythings.xyz).

---

Keythings Wallet is a comprehensive, non-custodial wallet ecosystem for the KeetaNet blockchain. This monorepo houses the browser extension, mobile application, and the shared core libraries that power them.

Official site: https://keythings.xyz

## Repository Structure

This project is a [Bun](https://bun.sh) workspace containing:

### Applications
- **`apps/extension`**: Chrome Manifest V3 browser extension (React, TypeScript, Vite, Zustand).
- **`apps/mobile`**: Mobile wallet application (React Native, Expo, NativeWind).
- **`apps/docs`**: Documentation site (Next.js, deployed at docs.keythings.xyz).

### Packages
- **`packages/wallet-core`**: Reusable core logic library (`@keetanetwork/wallet-core`) wrapping the KeetaNet SDK, managing accounts, and handling security/crypto operations using Effect TS.
- **`packages/extension-ui`**: Shared UI component library for the browser extension (built on Radix UI & Tailwind).
- **`packages/mobile-ui`**: Shared UI component library for the mobile app (built on NativeWind).

## Release Status & Security

- **Current version:** `0.6.0`
- **Non-custodial:** The wallet never holds user funds or private keys; all sensitive material stays on the user's device.
- **Audit status:** This is an early release intended for testing and developer experimentation.
- **Usage guidance:** Do **not** rely on this version for high-value mainnet holdings or mission-critical production flows yet. Treat as **beta** until a formal third-party security audit has been completed.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Quick Start](#quick-start)
3. [Mobile Development](#mobile-development)
4. [Documentation](#documentation)
5. [Cross-Platform Build Configuration](#cross-platform-build-configuration)
6. [Loading the Extension](#loading-the-extension)
7. [Development Workflow](#development-workflow)
8. [Available Scripts](#available-scripts)
9. [Project Architecture](#project-architecture)
10. [Key Technologies](#key-technologies)
11. [Security and Compliance](#security-and-compliance)
12. [Contributing](#contributing)
13. [License](#license)

## Prerequisites

- **Runtime:** [Bun](https://bun.sh) 1.0+ is required for dependency management and scripts.
- **Node.js:** v20+ (Managed mostly via Bun, but required for some tooling).
- **Mobile:** For mobile development, follow the [Expo environment setup](https://docs.expo.dev/get-started/set-up-your-environment/) guide.

## Quick Start

1. **Install dependencies:**
   ```bash
   bun install
   ```

2. **Build the Extension & Core:**
   ```bash
   bun run build
   ```

3. **Load the Extension:**
   Load the generated `apps/extension/dist/` directory into your browser (see [Loading the Extension](#loading-the-extension)).

## Mobile Development

The mobile application is located in `apps/mobile`.

1. **Navigate to the mobile app:**
   ```bash
   cd apps/mobile
   ```

2. **Start the development server:**
   ```bash
   bun run start
   ```

3. **Run on specific platforms:**
   - **Android:** `bun run android`
   - **iOS:** `bun run ios` (Requires macOS)
   - **Web:** `bun run web`

## Documentation

The documentation has been migrated to this monorepo. To run locally:

```bash
bun run docs:dev
```

Visit `http://localhost:3000` to view the docs.

The docs are built with Next.js and deployed to docs.keythings.xyz.

## Cross-Platform Build Configuration

### Handling Optional Dependencies

This project uses Vite with Rollup, which includes platform-specific optional dependencies. These are **optional** and the build will work without them. If you encounter errors related to `@rollup/rollup-*`:

**Clean Install (Recommended):**
```bash
rm -rf node_modules package-lock.json
bun pm cache rm
bun install
bun run build
```

## Loading the Extension

### Chrome/Chromium/Brave/Edge

1. Navigate to `chrome://extensions/`
2. Enable "Developer mode" (toggle in top right)
3. Click "Load unpacked"
4. Select the `apps/extension/dist/` directory

### Firefox

1. Navigate to `about:debugging#/runtime/this-firefox`
2. Click "Load Temporary Add-on"
3. Select any file in the `apps/extension/dist/` directory

## Development Workflow

1. **Branching:** Create a dedicated branch for features/fixes.
2. **Validation:** Run checks before pushing:
   ```bash
   bun run check      # Lint & Typecheck
   bun run test:unit  # Fast unit tests
   ```
3. **Full Test Suite:** Ensure everything passes before merging:
   ```bash
   bun run test
   ```

## Available Scripts

| Command | Description |
| --- | --- |
| `bun run build` | Builds `@keetanetwork/wallet-core` and the extension bundle. |
| `bun run build:debug` | Builds extension with debug logging enabled. |
| `bun run docs:dev` | Starts the documentation dev server (Next.js). |
| `bun run docs:build` | Builds the documentation site for production. |
| `bun run check` | Runs `lint` and `typecheck`. |
| `bun run lint` | Runs ESLint across the workspace. |
| `bun run typecheck` | Runs TypeScript type checker. |
| `bun run test` | Runs the full test suite (unit + integration + e2e + security + audits). |
| `bun run clean:all` | Aggressively cleans build artifacts and caches. |
| `bun run hooks:install` | Installs git hooks for pre-commit checks. |

## Project Architecture

### Monorepo Layout

```
├── apps/
│   ├── extension/       # Browser Extension (MV3)
│   ├── mobile/          # Mobile App (Expo/React Native)
│   └── docs/            # Documentation Site (Next.js)
├── packages/
│   ├── wallet-core/     # Business logic, SDK wrapper, Security
│   ├── extension-ui/    # Extension UI Components
│   └── mobile-ui/       # Mobile UI Components
├── tests/               # Shared Test Suites (E2E, Security)
└── config/              # Shared Configurations (ESLint, TS, Vite)
```

### Extension Architecture (Feature-Sliced Design)

The browser extension follows **Feature-Sliced Design (FSD)** methodology for organizing code by feature rather than technical layer. This approach improves maintainability, reduces coupling, and makes the codebase more navigable.

#### FSD Layer Structure

```
apps/extension/src/
├── app/                    # App layer - initialization and providers
│   ├── App.tsx             # App wrapper with QueryClientProvider, KeetaProvider, error boundary
│   └── index.ts
├── entities/               # Domain entities - core business models
│   ├── session/            # Session management and authentication state
│   ├── wallet/             # Wallet accounts and key management
│   ├── network/            # Network configuration and switching
│   ├── token/              # Token metadata and balance tracking
│   ├── storage/            # Storage accounts and permissions
│   ├── profile/            # User profiles and contact information
│   ├── messaging/          # Messaging and conversation handling
│   └── user/               # User preferences and settings
├── features/               # Feature slices - self-contained business logic
│   ├── auth/               # Authentication state, store, and actions
│   ├── tokens/             # Token row components and token management store
│   ├── swap/               # Swap form state, store, and trading logic
│   ├── history/            # History types, normalization, and optimistic entries
│   ├── contacts/           # Contact CRUD operations and v1→v2 migration
│   ├── storage/            # Storage types, creation, and access control
│   ├── messaging/          # MessagingService, sync, and conversations
│   └── send/               # Send form state, store, and form actions
├── pages/                  # Page wrappers - re-export components from popup/
├── widgets/                # Reusable UI components
│   ├── PopupShell/         # Main popup container
│   ├── BottomNavbar/       # Navigation bar
│   ├── SlideUpPanel/       # Slide-up modal panel
│   ├── ActionButton/       # Primary action button
│   └── NetworkStatusBanner/# Network indicator banner
├── shared/                 # Shared utilities
│   ├── lib/                # Utility functions (cn, safe-parse, formatting)
│   ├── config/             # Application configuration
│   └── ui/                 # Re-exports from @keythings/extension-ui
└── popup/                  # Legacy popup components (being migrated to FSD)
```

#### Import Conventions

The extension uses path aliases configured in `tsconfig.json`:

- `~/*` resolves to `apps/extension/src/*`
- Features are imported from their FSD location:
  ```typescript
  // Before (legacy)
  import { getContacts } from '~/lib/contacts';

  // After (FSD)
  import { getContacts } from '~/features/contacts/model';
  ```

## Tech Stack & Architecture

- **Core Logic:** Powered by **Idiomatic Effect TS** for robust async flow and error handling.
  - **No-Throw Policy:** Errors are treated as values (`Effect<Success, Error>`) rather than exceptions.
  - **Generator Syntax:** Uses `Effect.gen` for readable, linear async logic.
  - **Schema Validation:** **Effect Schema** and **Zod** ensure runtime type safety at all boundaries.
- **Shared Library:** `@keetanetwork/wallet-core` uses an **Adapter Pattern** via Effect Context/Layers to remain platform-agnostic.
- **Security:** Built on verified `@noble/*` cryptography (Argon2id, AES-GCM). Secrets are managed via a custom **Secure Storage** layer (IndexedDB wrapper) and a Service Worker-based session controller with auto-lock.
- **UI System:**
  - **Extension:** React, **Tailwind CSS (v4)**, and **Radix UI** primitives.
  - **Mobile:** React Native, Expo, and **NativeWind**.
  - **Design:** Shared tokens ensure visual consistency.
- **State Management:** **TanStack Query (v5)** handles server state (caching, polling), while **Zustand** manages client state with fine-grained subscriptions to optimize performance.
- **Testing:** Comprehensive suite using **Vitest** (Unit/Integration) and **Playwright** (E2E), plus custom security fuzzing.

## Security and Compliance

- **Service Worker:** Background logic runs as a Service Worker (MV3) or dedicated background threads.
- **Secrets Management:** Mnemonics and keys are managed via `wallet-core` using `Effect.acquireRelease` for secure lifecycle management.
- **Audits:** Run `bun run security` to execute the built-in security test suite (Fuzzing, Crypto checks, Dependency audit).

See [`SECURITY.md`](./SECURITY.md) for detailed policies and vulnerability reporting.

## Contributing

See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for detailed guidelines.

1. Fork/Clone the repository.
2. Create a feature branch.
3. Ensure `bun run check` and `bun run test` pass.
4. Submit a Pull Request.

## License

This project is released under the [Keeta Token Network Community License](./LICENSE).
