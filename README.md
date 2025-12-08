# Keythings Wallet Monorepo (Manifest V3 + wallet-core)

Keythings Wallet is a reference implementation for a Chrome Manifest V3 browser extension built with React, TypeScript, Vite, and Zustand. It provides a production-ready foundation for teams who want to integrate the KeetaNet Client SDK and ship secure wallet flows without rebuilding MV3 scaffolding from scratch.

Official site: https://keythings.xyz

This repository is a Bun workspace/monorepo that contains:

- The **Keythings Wallet** browser extension app (under `apps/extension/src/`).
- The reusable **`@keetanetwork/wallet-core`** library (under `packages/wallet-core`), which can be consumed independently in other applications.

## Release Status & Security

- **Current version:** `0.5.0` (Chrome Web Store / `apps/extension/dist/manifest.json`).
- **Non-custodial:** The wallet never holds user funds or private keys; all sensitive material stays in the browser.
- **Audit status:** v0.5.0 is an early, unaudited release intended for testing and developer experimentation while the Keythings brand and ecosystem are being established.
- **Usage guidance:** Do **not** rely on this version for high-value mainnet holdings or mission-critical production flows yet. Treat the `0.5.x` line as **beta** until a formal third-party security audit has been completed.

## Table of Contents

1. [Prerequisites](#prerequisites)
2. [Quick Start](#quick-start)
3. [Cross-Platform Build Configuration](#cross-platform-build-configuration)
4. [Loading the Extension](#loading-the-extension)
5. [Development Workflow](#development-workflow)
6. [Available Scripts](#available-scripts)
7. [Platform-Specific Notes](#platform-specific-notes)
8. [CI/CD Configuration](#cicd-configuration)
9. [Troubleshooting](#troubleshooting)
10. [Project Structure](#project-structure)
11. [KeetaNet SDK Integration](#keetanet-sdk-integration)
12. [Security and Compliance](#security-and-compliance)
13. [Contributing](#contributing)
14. [License](#license)

## Prerequisites

Ensure the following tools are installed locally before working with the project:

- Bun 1.0 or later for dependency management and project scripts
- A Chromium-based browser (Chrome, Edge, Brave, etc.) for loading and testing the extension

## Quick Start

1. Install dependencies:
   ```bash
   bun install
   ```
2. Build the extension:
   ```bash
   bun run build
   ```
   The build script now standardizes the `NODE_OPTIONS` value so it only sets a
   supported `--max-old-space-size` flag. Older documentation recommended
   passing `--gc-interval`, but that option has been removed from modern Node
   releases (v20.12+), which caused the build to terminate before Vite could
   start. The tooling stack relies on the official Rollup and Lightning CSS
   packages, so the command works reliably even when Bun skips native optional
   dependencies. No additional `postinstall` wiring or manual linking is
   required; `bun run build` is sufficient on supported Node and Bun versions.
3. Load the generated `apps/extension/dist/` directory as described in [Loading the Extension](#loading-the-extension).

## Cross-Platform Build Configuration

### Handling Optional Dependencies

This project uses Vite with Rollup, which includes platform-specific optional dependencies (e.g., `@rollup/rollup-linux-x64-gnu`, `@rollup/rollup-darwin-arm64`). These are **optional** and the build will work without them.

### Build Issues: "Cannot find module @rollup/rollup-*"

If you encounter errors related to missing Rollup platform binaries in different environments:

**Solution 1: Clean Install**
```bash
# Remove node_modules and package-lock.json
rm -rf node_modules package-lock.json

# Clear Bun cache
bun pm cache rm

# Reinstall and build
bun install
bun run build
```

**Solution 2: For CI/CD environments**
```bash
bun install --ignore-scripts
bun run build
```

**Solution 3: Use package manager configuration** (recommended)
Configure your package manager (npm, pnpm, Bun, or Yarn) to treat platform-specific Rollup binaries as optional dependencies. Warnings about optional dependency install failures are typically **informational only** and do not block this project from building, since the bundler can fall back to JS/WASM implementations.

**Solution 4: Manual override for specific environments**
```bash
# For environments where optional deps fail
bun install --no-optional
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

A consistent workflow keeps the extension stable and secure:

1. Implement your feature or fix on a dedicated branch.
2. Run the automated checks in order:
   ```bash
   bun run lint
   bun run build
   bun run check:bundle
   bun tests/validation/validate-manifest.js
   bun run test:unit
   bun run test:integration
   bun run test:e2e
   bun audit
   ```
   Only rerun `bun run build` if the initial build fails and you need to validate a fix.
3. Reload the unpacked extension in Chrome to verify changes manually.
4. Commit once all checks pass and open a pull request describing both the change and the validation steps performed.

## Available Scripts

| Command | Description |
| --- | --- |
| `bun run lint` | Runs ESLint across the workspace using `config/eslint.config.mjs`. |
| `bun run lint:fix` | Runs ESLint and automatically fixes applicable issues. |
| `bun run lint:watch` | Runs ESLint in watch mode for the extension sources. |
| `bun run typecheck` | Runs the TypeScript type checker (see also `bun run check`). |
| `bun run typecheck:watch` | Runs the TypeScript type checker in watch mode. |
| `bun run check` | Convenience task that runs `lint` followed by `typecheck`. |
| `bun run build` | Builds `@keetanetwork/wallet-core` and the extension bundle for production. Run once after completing changes. |
| `bun run build:wallet-core` | Builds the `@keetanetwork/wallet-core` package only. |
| `bun run build:debug` | Builds the extension with additional debug logging and CSS transformer fallback enabled. |
| `bun run check:bundle` | Checks key bundle and asset size budgets in `apps/extension/dist/` after a build. |
| `bun tests/validation/validate-manifest.js` | Validates the generated `manifest.json` for MV3 compatibility and disallowed configuration. |
| `bun run test` | Runs the full test suite (unit + integration + e2e + manifest validation + core security suites). See [Testing](#testing) for focused commands. |
| `bun run security` | Runs all security suites (`security:all`) followed by a dependency audit. See [Security Testing](#security-testing). |
| `bun run docs:wallet-core` | Generates Typedoc HTML docs for `@keetanetwork/wallet-core` into `packages/wallet-core/docs` using `config/typedoc.wallet-core.json`. |
| `bun run hooks:install` | Opt-in: installs local `simple-git-hooks` to run lint + fast tests before commits/pushes. |
| `bun run clean:build` | Cleans build artifacts and Vite cache (`apps/extension/dist`, `dist`, `node_modules/.vite`). |
| `bun run clean:all` | Performs an aggressive clean of build artifacts and tool caches (includes `clean:build` plus `node_modules/.cache`). |
| `bun run audit` | Audits installed dependencies for known vulnerabilities (wrapper around `bun audit`). |
| `bun run security:pentest` or `bun tests/security/tools/run-penetration-suite.mjs` | Executes the penetration testing suite (retire.js dependency scan + OWASP ZAP Docker scans as configured in `tests/security/config/security.config.json`). |

## Local Automation (optional)

Developers who want pre-commit safeguards can opt in to the provided git hooks:

- Run `bun run hooks:install` once to register `simple-git-hooks`.
- Hooks run `bun run lint && bun run test:unit` on commit and `bun run lint && bun run test:integration` on push.
- Skip this step if you prefer to manage local checks manually; enabling the hooks is optional.

## Testing

### Test Commands

| Command | Description | Duration |
| --- | --- | --- |
| `bun run test` | **Runs EVERYTHING (unit + integration + e2e + validation + security)** | ~5min |
| `bun run test:unit` | Runs unit tests only | ~2s |
| `bun run test:integration` | Runs integration tests only | ~1.5s |
| `bun run test:e2e` | Runs end-to-end tests with Playwright | ~30s |
| `bun run test:watch` | Runs tests in watch mode for development | - |
| `bun run test:coverage` | Runs tests with coverage report | ~3s |

### Security Testing

Most workflows can rely on `bun run test`, which already runs unit, integration, and end-to-end tests, validates the manifest, and executes the full `security:all` suite. Use the commands below when you want to run only security checks (or specific subsets) without the rest of the test pipeline.

| Command | Description |
| --- | --- |
| `bun run security` | Primary security-only entrypoint: runs the same `security:all` suite used by `bun run test`, followed by `bun audit` (dependency vulnerability scan). |
| `bun run security:all` | Runs all security suites in sequence (`security:comprehensive` + `security:advanced` + `security:crypto` + `security:ui` + `security:fuzz`). This is invoked automatically by `bun run test` and `bun run security`. |
| `bun run security:comprehensive` | Runs the direct security runner, aggregating fuzzing, secret-input, builder/transaction, session secret lifecycle, data exfiltration, and other property-based security suites. |
| `bun run security:advanced` | Runs the advanced security suite (differential, mutation, chaos, timing, memory, and side-channel tests for wallet internals and input validation). |
| `bun run security:crypto` | Runs cryptographic security tests (entropy quality, mnemonic security, key generation, protocol integration, side-channel checks). |
| `bun run security:ui` | Runs UI/UX security tests (XSS/injection, clickjacking, button/form tampering, UI timing, memory leaks, accessibility security). |
| `bun run security:fuzz` | Runs the dedicated token amount fuzzing suite (property-based, strategic, and dumb fuzzing for decimal parsing). |
| `bun run security:memory-safe` | Runs the memory-safe security runner with `--expose-gc` enabled to focus on leak detection under controlled GC conditions. |
| `bun run security:pentest` | Runs the penetration testing suite (retire.js dependency scan + OWASP ZAP Docker scans as configured in `tests/security/config/security.config.json`). |

### Recommended Test Workflow

**For quick iteration (during development):**
```bash
bun run test:unit       # Fast unit tests (~2s)
bun run lint            # Linting
```

**Before committing:**
```bash
bun run lint
bun run build           # Once, unless fixing build errors
bun run check:bundle
bun tests/validation/validate-manifest.js
bun run test:unit
bun run test:integration
bun run test:e2e
bun audit
```

## Platform-Specific Notes

### Windows
- No special configuration needed
- Use PowerShell or Command Prompt
- Works with both x64 and ARM64 architectures

### macOS
- Works on both Intel (x64) and Apple Silicon (ARM64)
- May need to install Xcode Command Line Tools:
  ```bash
  xcode-select --install
  ```

### Linux
- Tested on Ubuntu 20.04+, Debian 11+, Fedora 35+
- Required build dependencies:
  ```bash
  # Debian/Ubuntu
  sudo apt-get install build-essential

  # Fedora/RHEL
  sudo dnf install gcc-c++ make
  ```

## CI/CD Configuration

### CI baseline (GitHub Actions)

- `.github/workflows/ci.yml` runs on pushes to `main`, pull requests, and manual dispatch.
- Steps execute in order: `bun run lint` -> `bun run build` (once) -> `bun run check:bundle` ->
  `bun tests/validation/validate-manifest.js` -> Playwright browser install -> `bun run test:unit` ->
  `bun run test:integration` -> `bun run test:e2e` -> `bun audit`.
- The job caches `~/.bun` and `node_modules` to speed reruns, and keeps the manifest validation and bundle budget checks as required gates.
- Repo admins can set branch protection required checks with `tools/scripts/ci/set-required-checks.sh` (uses gh CLI): `CI / Quality and Tests`.

### Docker Example

```dockerfile
FROM node:22-alpine

WORKDIR /app

COPY package*.json ./
RUN bun install --production

COPY . .
RUN bun run build \
  && bun run check:bundle \
  && bun tests/validation/validate-manifest.js

# The built extension will be in ./apps/extension/dist
```

## Troubleshooting

### Build is slow
- First build can take 10-15 seconds due to KeetaNet SDK bundling
- Subsequent builds are faster (~5-7 seconds)
- After building, reload the extension in Chrome to test changes

### Out of memory during build
```bash
# Increase Node.js memory limit
export NODE_OPTIONS="--max-old-space-size=4096"
bun run build
```

### Permission denied errors
```bash
# Linux/macOS: Check file permissions
chmod +x node_modules/.bin/*

# Windows: Run terminal as Administrator if needed
```

### TypeScript errors
```bash
# These are type checking errors, not build errors
# The build may succeed even with TypeScript errors
bun run typecheck
```

### Need help?
For build issues:
1. Check the troubleshooting sections above
2. Search existing GitHub issues
3. Create a new issue with:
   - Your OS and version
   - Node.js version (`node --version`)
   - Bun version (`bun --version`)
   - Complete error message
   - Steps to reproduce

## Project Structure

```text
apps/extension/src/
--- background/              # MV3 service worker entry point and wallet provider handlers
--- content-scripts/         # Scripts injected into web pages and communication helpers
--- inpage/                  # In-page provider that injects window.keeta into web pages
--- lib/                     # Wallet state management, secure storage, and KeetaNet SDK helpers
--- popup/                   # React views, Zustand state, and popup entry points
--- styles/                  # Shared Tailwind design tokens and utilities
--- types/                   # Shared TypeScript types for the wallet
--- manifest.ts              # Source manifest used by Vite + @crxjs to emit MV3 config
--- vite-env.d.ts            # Vite type definitions
```

At the root, the repository is configured as a Bun workspace/monorepo via the `workspaces` field in `package.json`. Workspace packages live under `packages/*`, and the extension source lives under `apps/extension/`:

- `apps/extension/src/` contains the Keythings Wallet MV3 browser extension.
- `packages/wallet-core/` contains the reusable `@keetanetwork/wallet-core` TypeScript library, which wraps common KeetaNet SDK patterns (account derivation, history normalisation, history pagination, permission handling, user client bootstrapping, and fee quoting) so other applications can integrate without depending directly on private `@keetanetwork/keetanet-client` internals.

 Key top-level files and directories include:

 - `apps/extension/` - Keythings Wallet MV3 browser extension app (entrypoints plus `src/` for popup UI, background, content scripts, in-page provider, and styles).
 - `packages/wallet-core/` - Reusable `@keetanetwork/wallet-core` TypeScript library.
 - `tests/` - Unit, integration, end-to-end, security, and validation test suites.
 - `docs/` - Architecture decision records (ADRs) and security documentation.
 - `.github/` - CI workflows and repository automation.
 - `icons/` - Shared logo and branding assets that are bundled into the extension build.
 - `tailwind.config.cjs` and `postcss.config.cjs` - Styling pipeline configuration.
 - `config/vite.config.ts`, `config/vitest.config.ts`, `config/playwright.config.ts`, `config/eslint.config.mjs`, `config/typedoc.wallet-core.json` - Build, test, docs, and lint tooling configuration.
 - `apps/extension/dist/` - Generated browser extension bundle output (created by `bun run build` and ignored in version control).

### Intentional .js files

 While the extension and libraries are written primarily in TypeScript, a small number of `.js` files are intentionally kept:

 - `service-worker-loader.js` - Minimal MV3 service worker entry shim that imports the TypeScript `service-worker.ts` implementation. This keeps the manifest `background.service_worker` path as a `.js` file while allowing Vite/CRX to bundle the real worker from TypeScript.
 - `tests/validation/check-bundle-size.js` - Node.js validation script that enforces bundle size budgets on `apps/extension/dist/` artifacts during CI and local runs.
 - `tests/validation/validate-manifest.js` - Node.js validation script that checks the generated `manifest.json` for MV3 compatibility and disallowed configuration.

## KeetaNet SDK Integration

The wallet talks directly to the official `@keetanetwork/keetanet-client` package (the KeetaNet Client SDK). SDK interactions are consolidated in [`apps/extension/src/lib/keeta-sdk-service.ts`](./apps/extension/src/lib/keeta-sdk-service.ts), which wraps seed handling, account derivation, and history pagination using the public entry point (`@keetanetwork/keetanet-client`). The service also re-exports account and token types derived from the SDK so downstream modules can depend on a single integration surface instead of reaching into private `/lib` paths. Downstream modules import helpers from this service so we avoid scattering bespoke wrappers or deep `/lib` imports throughout the codebase.

Recent clean-ups added normalised permission helpers, user-client bootstrap utilities, and fee quote wrappers to the shared service. Background code and fee calculators now call these helpers instead of instantiating SDK clients or builders manually, ensuring we lean on the official API surface everywhere.

## Security and Compliance

- Background logic runs as a service worker. Persist only the minimum state and expect cold starts.
- Keep requested permissions minimal. Update `manifest.ts` cautiously and validate changes with the provided script.
- Never log sensitive information such as mnemonics or private keys; use the secure storage abstractions in `src/lib`.
- Consult the Keeta knowledge base for origin allowlists, RPC providers, and recommended security practices before releasing to production.

### Dapp Origin Policy

The wallet uses a simple, standard origin policy for dapps that connect via the injected provider:

- **HTTP origins** - Only explicit development origins (e.g. `http://localhost:3000`, `http://127.0.0.1:3000` and other entries in the internal `DEV_ORIGINS` set) are allowed. All other `http://` origins are rejected.
- **HTTPS origins** - All `https://` origins are allowed by default, matching the behavior of most consumer wallets (per-site security is enforced via user approvals and capability checks, not a hard HTTPS domain allowlist).
- **Other schemes** - Non-HTTP/HTTPS schemes (e.g. `file://`, `chrome-extension://`) are rejected as dapp origins.

This model keeps local development restricted to known hosts while allowing production dapps to be served from any HTTPS origin by default.

Advanced builds can provide `VITE_APP_ORIGIN_ALLOWLIST` or `APP_ORIGIN_ALLOWLIST` to define explicit origin rules (exact origins or wildcard entries such as `https://*.example.com`). In current standard builds these rules are additive (they ensure those origins are always treated as allowed) and do **not** restrict other HTTPS sites, leaving the policy above as the primary contract for dapp developers.

### Security Policy

For information about known security advisories, vulnerability reporting, and security best practices, see [`SECURITY.md`](./SECURITY.md).

### Penetration Testing Suite

- Configure targets and scan options in [`security.config.json`](./tests/security/config/security.config.json). A JSON schema is provided via [`security.config.schema.json`](./tests/security/config/security.config.schema.json) for editor validation.
- The suite runs [`retire.js`](https://github.com/RetireJS/retire.js) locally to flag vulnerable dependencies and orchestrates OWASP ZAP (Docker image `owasp/zap2docker-stable`) for baseline or full web scans.
- Ensure Docker is available on your workstation before executing `bun run security:pentest`. Reports are written to the directory defined by `reportDirectory` (defaults to `tests/reports/`).
- Set the `PENTEST_CONFIG` environment variable to point at an alternate configuration file when running in CI or against staged environments.

### Design History and ADRs

Architecture and security decisions are recorded as ADRs so they can be reviewed alongside the code:

- Monorepo ADRs live under [`docs/adr/`](./docs/adr/). Start with:
  - `001-storage-secrets-and-indexeddb.md`
  - `002-network-provider-selection.md`
  - `003-permission-and-capability-model.md`
- The companion docs site exposes a human-friendly index at `/docs/developer/architecture-decisions` (see the Keythings
  Wallet docs repository) that mirrors these ADRs for external readers.

## Contributing

See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for detailed guidelines on working in this monorepo (extension app + `@keetanetwork/wallet-core`) and [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md) for community expectations.

In short:

1. Fork or clone the repository.
2. Create feature branches locally, keeping commits focused and scoped.
3. Follow the workflow above and resolve lint, build, or audit findings immediately.
4. Submit a pull request that summarizes the change and the verification performed.

Role-based quickstart guides are available in the companion docs site (Keythings Wallet Docs):

- `/docs/contributing/contributor-quickstart` - contributor workflow and required commands.
- `/docs/contributing/reviewer-quickstart` - review checklist and expectations.
- `/docs/contributing/release-manager-quickstart` - release preparation and validation checklist.

## Additional Resources

- [Keythings Wallet Website](https://keythings.xyz)
- [Vite Documentation](https://vitejs.dev/)
- [Chrome Extension Documentation](https://developer.chrome.com/docs/extensions/)
- [Keeta Network Documentation](https://docs.keeta.network/)

## License

This project is released under the [Keeta Token Network Community License](./LICENSE).
