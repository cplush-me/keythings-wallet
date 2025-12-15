# ADR 008: Platform Wrapper Import Boundary for Privileged SDKs

- **Status**: Accepted
- **Date**: 2025-12-15
- **Owner**: Keythings Wallet maintainers
- **Related**: ADR-003 (Permission and Capability Model)

## Context

This repo is a security-first wallet with strict boundaries:

- UI surfaces (popup/offscreen + shared UI package) should stay as thin as possible.
- Privileged dependencies (Keeta SDKs) should have a single, auditable ingress point.
- We want the option to progressively move business logic into `@keetanetwork/wallet-core` without repeatedly touching many UI files.

Prior to this decision, multiple UI components imported privileged SDKs directly:

- `@keetanetwork/keetanet-client`
- `@keetanetwork/anchor`

This created several issues:

- Widespread privileged imports in UI code makes audits harder.
- Refactors (e.g. swapping SDK versions, changing integration shape, or introducing safer adapters) require many file edits.
- It is too easy for UI code to accrete business logic “because it already has the SDK”.

## Decision

We will enforce a **platform wrapper import boundary**:

- UI surfaces must not import privileged SDKs directly.
- UI surfaces must import privileged SDKs **only via thin wrapper modules** under:
  - `apps/extension/src/lib/platform/keetanet-client.ts`
  - `apps/extension/src/lib/platform/keeta-anchor.ts`

Where possible, UI code should instead use `@keetanetwork/wallet-core` APIs (preferred), but when the UI must reference SDK types or helper constructors, it must do so through the platform wrappers.

### Enforcement

We enforce this boundary with ESLint:

- `config/eslint.config.mjs`
- Override targets:
  - `apps/extension/src/popup/**/*.{ts,tsx}`
  - `apps/extension/src/offscreen/**/*.{ts,tsx}`
  - `packages/extension-ui/**/*.{ts,tsx}`
- `no-restricted-imports` blocks direct imports of:
  - `@keetanetwork/keetanet-client`
  - `@keetanetwork/anchor`

### Wrapper constraints

The platform wrappers are intentionally minimal:

- They re-export the underlying SDK entrypoints.
- They should not contain business logic.
- They should remain stable “edge” modules to support gradual migration into `wallet-core`.

## Consequences

- **Positive**:
  - Centralizes privileged SDK access behind a single, auditable boundary.
  - Makes it easier to tighten architectural boundaries over time.
  - Simplifies future migration to `wallet-core` by reducing direct SDK coupling in UI.
  - Supports future mocking/stubbing or conditional polyfills at the platform edge.

- **Negative / risks**:
  - Adds an extra indirection layer for imports.
  - Risk that the platform wrappers become a “dumping ground” for convenience helpers.

## Alternatives Considered

- **Direct SDK imports everywhere**
  - Rejected: increases audit surface area and encourages business logic in UI.

- **Allow direct imports but restrict by convention only**
  - Rejected: conventions drift; enforcement needs to be automated.

- **Build-tool aliasing without explicit wrapper modules**
  - Rejected: less explicit in code review; harder to spot privileged boundaries.

- **Move all SDK usage into `wallet-core` immediately**
  - Deferred: desired end state, but not feasible as a single-step change. Platform wrappers enable a safe migration path.

## References

- `apps/extension/src/lib/platform/keetanet-client.ts`
- `apps/extension/src/lib/platform/keeta-anchor.ts`
- `config/eslint.config.mjs`
