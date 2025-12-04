# Contributing to Keythings Wallet & `@keetanetwork/wallet-core`

Thanks for your interest in contributing! This repository hosts both:

- The **Keythings Wallet** browser extension (Manifest V3)
- The reusable **`@keetanetwork/wallet-core`** TypeScript library

This document describes how to propose changes, report issues, and work within the monorepo.

## Code of Conduct

By participating in this project, you agree to follow our [Code of Conduct](./CODE_OF_CONDUCT.md).

## Getting Started

1. **Fork** the repository on GitHub.
2. **Clone** your fork locally.
3. Install dependencies:
   ```bash
   bun install
   ```
4. Run the basic checks to ensure your environment is set up correctly:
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

> Only rerun `bun run build` if the initial build fails and you need to validate a fix.

If you use AI-assisted tooling (copilots, agents, etc.), please also review [`AGENTS.md`](./AGENTS.md), which defines repository-specific rules and workflows for automated assistants.

## Monorepo Layout

- `apps/extension/` – Keythings Wallet browser extension app. The main extension source lives under `apps/extension/src/` (popup UI, background/service worker, content scripts, in-page provider, styles, etc.).
- `packages/wallet-core/` – `@keetanetwork/wallet-core` reusable library, published as a standalone package.

The root `package.json` declares a workspace and depends on `@keetanetwork/wallet-core`, so the extension consumes the library just like any external integrator would.

## Development Workflow

- Create a **feature branch** from `main` for each change.
- Keep pull requests focused and well‑scoped.
- Follow the existing code style and patterns.
- Prefer **Zod** for input, API, and configuration validation.

Before opening a pull request, run at least:

```bash
bun run lint
bun run build       # once, unless fixing build errors
bun run check:bundle
bun tests/validation/validate-manifest.js
bun run test:unit
bun run test:integration
bun run test:e2e
bun audit
```

For deeper verification, you can also run the test and security suites described in the root `README.md`.

Repository admins can set required status checks for `main` with:
```
tools/scripts/ci/set-required-checks.sh
```
This uses the GitHub CLI to enforce `CI / Quality and Tests` as a required check.

## Making Changes

- **Type safety**: Keep TypeScript types strict; avoid `any` unless absolutely necessary.
- **Validation**: Use Zod schemas for parsing and validating external data, configuration, and user input.
- **Security**: Avoid logging secrets (mnemonics, private keys, session tokens). Treat all cryptographic material as sensitive.
- **Tests**: Prefer adding or updating tests alongside code changes.
- **Styling**:
  - Import the shared UI bundle once (`~/components/ui/styles.css`). Do not import `ui-primitives.css` directly.
  - Keep tokens/base/primitives in `src/styles/`; co-locate feature/page CSS next to the component (e.g., `./components/contacts-row.css`).
  - Prefer Tailwind token utilities (`bg-surface`, `text-text`, `rounded-md`, `p-md`, `border-glass-border`) over inline `var(--*)` strings.
  - Theme overrides live in `src/styles/tokens.css` (`[data-theme='light']`); set `data-theme` on `html`/`body` to switch.

If you add new public APIs to `@keetanetwork/wallet-core`:

- Keep the surface area small and composable.
- Document intended usage with JSDoc comments or inline examples.
- Generate updated API docs locally with `bun run docs:wallet-core` (CI publishes docs to GitHub Pages).
- Ensure the build for `packages/wallet-core` still succeeds:
  ```bash
  cd packages/wallet-core
  bun run build
  ```

## Optional Git Hooks

This repository ships with a `simple-git-hooks` configuration that runs quick checks during local development. Hooks are opt-in:

- Enable them with `bun run hooks:install`.
- The `pre-commit` hook runs `bun run lint && bun run test:unit`.
- The `pre-push` hook runs `bun run lint && bun run test:integration`.
- Skip these hooks if you prefer to run checks manually; they are provided for convenience only.

## Commit Messages

- Use clear, descriptive commit messages.
- Reference issues where appropriate (e.g. `Fix #123: tighten input validation`).

## Pull Request Guidelines

When opening a PR:

- Describe **what** you changed and **why**.
- List the **validation steps** you ran (tests, lint, build, security checks).
- Call out any **breaking changes** for the extension or `@keetanetwork/wallet-core`.

We try to review contributions promptly, but response times can vary. Feel free to follow up politely if you have not heard back after a reasonable period.

## Protected Files (CODEOWNERS)

Certain files are protected and require maintainer approval to modify. These include:

- **CI/CD workflows** (`.github/workflows/`)
- **Linting & code quality configs** (`config/eslint.config.mjs`, `tsconfig.json`)
- **Test configuration** (`config/vitest.config.ts`, `config/playwright.config.ts`, `tests/setup/`, `tests/security/`)
- **Build configuration** (`config/vite.config.ts`, `tailwind.config.cjs`)
- **Package manifests** (`package.json`, lock files)
- **Security documentation** (`SECURITY.md`, `docs/security/`)
- **Core security code** (`apps/extension/src/background/session-controller.ts`, `packages/wallet-core/`)

See [`.github/CODEOWNERS`](./.github/CODEOWNERS) for the complete list. PRs touching these files will automatically request review from `@keythings/maintainers`.

## Reporting Security Issues

Do **not** report security issues via GitHub issues. Instead, follow the process described in [SECURITY.md](./SECURITY.md).
