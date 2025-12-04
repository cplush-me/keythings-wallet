# Keythings Wallet Docs Index

This directory contains architecture, UI, security, and planning documents for the Keythings Wallet monorepo.

## Architecture Decision Records (ADRs)

- `adr/` – Architecture and security decision records for the wallet and `@keetanetwork/wallet-core`.
  - Start with:
    - `001-storage-secrets-and-indexeddb.md`
    - `002-network-provider-selection.md`
    - `003-permission-and-capability-model.md`

## UI and Design System

- `ui-design-system.md` – Overview of the wallet design system, primitives, and token usage.
- `ui-extension.md` – Notes on the extension UI surfaces (popup, background flows, content scripts).
- `ui-stories.mdx` – Story-style documentation for selected UI flows and components.
- `shadcn-migration-guide.md` – Historical guide for a potential shadcn/ui migration. As of v0.5.x, the wallet relies on first-party primitives and native CSS; this guide is mainly for reference.
- `component-inventory.md` – Inventory of key UI components and their responsibilities.

## Security Documentation

- `security/` – Security configuration and reference material for automated scans and penetration testing.
  - Includes configuration used by the security test suites under `tests/security/`.

## Wallet-Core Planning

- `mobile-wallet-core-plan.md` – Planning notes for extending `@keetanetwork/wallet-core` to mobile and non-extension environments.
- `release-wallet-core.md` – Checklist and process notes for publishing new versions of `@keetanetwork/wallet-core`.

## How to Use These Docs

- Start with the ADRs and design system docs to understand the overall architecture.
- Use the security docs together with the root `README.md` "Security and Compliance" section when running or extending the security test suites.
- Refer to the wallet-core planning docs when changing or releasing `@keetanetwork/wallet-core`.
