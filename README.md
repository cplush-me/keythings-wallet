# Keythings Wallet Monorepo

Keythings Wallet is a comprehensive, non-custodial wallet ecosystem for the KeetaNet blockchain. This monorepo houses the browser extension, mobile application, and the shared core libraries that power them.

Official site: https://keythings.xyz

## Repository Structure

This project is a [Bun](https://bun.sh) workspace containing:

### Applications
- **`apps/extension`**: Chrome Manifest V3 browser extension (React, TypeScript, Vite, Zustand).
- **`apps/mobile`**: Mobile wallet application (React Native, Expo, NativeWind).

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
4. [Cross-Platform Build Configuration](#cross-platform-build-configuration)
5. [Loading the Extension](#loading-the-extension)
6. [Development Workflow](#development-workflow)
7. [Available Scripts](#available-scripts)
8. [Project Architecture](#project-architecture)
9. [Key Technologies](#key-technologies)
10. [Security and Compliance](#security-and-compliance)
11. [Contributing](#contributing)
12. [License](#license)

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
| `bun run check` | Runs `lint` and `typecheck`. |
| `bun run lint` | Runs ESLint across the workspace. |
| `bun run typecheck` | Runs TypeScript type checker. |
| `bun run test` | Runs the full test suite (unit + integration + e2e + security + audits). |
| `bun run clean:all` | Aggressively cleans build artifacts and caches. |
| `bun run hooks:install` | Installs git hooks for pre-commit checks. |

## Project Architecture

### Monorepo Layout

```text
├── apps/
│   ├── extension/       # Browser Extension (MV3)
│   └── mobile/          # Mobile App (Expo/React Native)
├── packages/
│   ├── wallet-core/     # Business logic, SDK wrapper, Security
│   ├── extension-ui/    # Extension UI Components
│   └── mobile-ui/       # Mobile UI Components
├── tests/               # Shared Test Suites (E2E, Security)
└── config/              # Shared Configurations (ESLint, TS, Vite)
```

## Architectural Highlights

Our codebase leverages a modern, robust tech stack designed for security, scalability, and developer experience.

### **Effect TS: Robust Control Flow**
We have ported our core logic to **Effect TS** to handle asynchronous flows, dependency injection, and error management with mathematical precision.
- **Why:** To eliminate unhandled exceptions and race conditions.
- **Usage:** Used for all critical paths, including account derivation, transaction signing, and background services. We prefer `Effect.gen` for readable, generator-based control flow.

### **TanStack Query: Server State & Caching**
We align **TanStack Query** (v5) to manage server state, replacing custom fetch hooks with standardized caching, polling, and synchronization strategies.
- **Why:** To ensure the UI always reflects the latest blockchain state without manual polling complexity.
- **Usage:** Handles all blockchain data fetching (balances, history, fees) with automatic background refetching and efficient cache invalidation.

### **Zod: Runtime Validation Everywhere**
We fully utilize **Zod** for rigorous runtime validation across the entire application boundary.
- **Why:** To guarantee that no external data (user input, API responses, inter-process messages) compromises the wallet's integrity.
- **Usage:**
  - **Security:** Validating all cross-context messages (MV3 messaging).
  - **Data:** Parsing API responses and storage schemas.
  - **UI:** Driving form validation for send/swap flows.

### **Zustand: Client State Management**
We use **Zustand** for managing complex client-side state, utilizing fine-grained subscriptions to optimize rendering performance.
- **Why:** To decouple UI components from complex state logic and avoid React Context "provider hell".
- **Usage:**
  - **Global UI:** Managing toasts, modals, and themes (`ui-store`).
  - **Form State:** Handling complex, multi-step transaction flows (`send-form-store`, `swap-form-store`) with `subscribeWithSelector` for reactive logic.

### Key Technologies

- **Language:** TypeScript
- **Runtime:** Bun (primary), Node.js (tooling)
- **Core Logic:** [Effect TS](https://effect.website/) (Error handling, Async flows, Resource management)
- **State Management:**
  - **Global/UI:** [Zustand](https://github.com/pmndrs/zustand)
  - **Server State:** [Tanstack Query](https://tanstack.com/query/latest)
- **Storage:** Dexie (IndexedDB wrapper) for extension; SecureStore/AsyncStorage for mobile.
- **UI Styling:** Tailwind CSS (Extension), NativeWind (Mobile).

### Architectural Verification Report

We have rigorously verified the architecture to ensure high-quality integration of our core technologies:

**1. Zod & Tanstack Query Integration (Data Integrity)**
*   **Status:** **Fully Utilized**
*   **Evidence:** API responses are strictly validated before they ever reach the UI cache.
    *   **Example:** `useTokenBalancesQuery` (in `apps/extension/src/lib/use-token-balance.ts`) fetches data and immediately pipes it through `NormalizedBalancesSchema`.
*   **Benefit:** The UI layer never crashes due to malformed API data; "poisoned" data is rejected at the boundary.

**2. Effect & Zod Bridge (Error Safety)**
*   **Status:** **Correctly Implemented**
*   **Evidence:** We have established patterns (via `effectSafeParse`) to seamlessly transform Zod parsing failures into typed **Effect Failures**.
    *   **Benefit:** This eliminates `try/catch` blocks in business logic. Validation errors are treated as first-class values that must be handled, ensuring no error is swallowed silently.

**3. Boundary Protection (Security)**
*   **Status:** **Excellent**
*   **Evidence:** The `wallet-provider-handler.ts` acts as a firewall for the extension.
    *   **Implementation:** Incoming RPC requests and transaction payloads from dApps are validated against Zod schemas (`TransactionPayloadSchema`, `KeetaAddressSchema`) before execution.
    *   **Benefit:** Prevents malicious or malformed external inputs from corrupting internal state.

**4. Zustand Store Structure (State Management)**
*   **Status:** **Clean & Performant**
*   **Evidence:** Stores like `CreateTokenFormStore` and `SendFormStore` are implemented as **pure state containers**.
    *   **Pattern:** Instead of mixing validation logic inside the store, the store holds the *state* and *errors*. Zod validation runs in the Effect layer or event handlers, pushing the *results* (clean data or error messages) into the store.
    *   **Benefit:** Keeps stores testable and decoupled from specific validation rules.

**Conclusion:**
The codebase fully leverages the strengths of the modern stack: **Effect** handles control flow/errors, **Tanstack Query** manages server state, **Zustand** handles local UI state, and **Zod** guarantees type safety for data flowing between them.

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