# ADR 003: Permission and Capability Model for dApps

- **Status**: Accepted
- **Date**: 2025-11-20
- **Owner**: Keythings Wallet maintainers

## Context

The extension exposes a JSON‑RPC surface to dApps via `window.keeta`. We
need a capability model that:

- Keeps the provider API understandable for dApp developers.
- Supports future expansion (for example, network‑only or read‑only
  integrations).
- Aligns with Keeta's security guidance around least privilege.

## Decision

- The in‑page provider uses a small capability enum:

  ```ts
  // src/lib/wallet-provider.ts
  export type KeetaCapability = 'read' | 'sign' | 'transact' | 'network';
  ```

- Per‑origin grants are represented as `CapabilityToken` objects with
  expiry and origin binding. Capability tokens are issued and refreshed
  by the background wallet provider handler and cached in the in‑page
  provider for brief periods.
- Connection flows (`keeta_requestAccounts`) issue a default capability
  set (read + transact) unless the dApp explicitly narrows or expands
  requested scopes.
- Sensitive RPCs (signing, sending, permission updates, storage account
  operations) are guarded by:
  - Origin allowlist checks.
  - Active session and unlock state.
  - Appropriate `KeetaCapability` token.
  - Foreground approval UIs in the popup.

## Consequences

- **Positive**
  - Clear, documented mapping between dApp‑visible capabilities and what
    the wallet will do on the user's behalf.
  - Easier to reason about which RPCs are allowed for portfolio trackers
    (read‑only) vs. full dApps (read + transact + sign).
- **Negative / risks**
  - Additional complexity in background message handling and token cache
    invalidation.

## Alternatives Considered

- **Granular per‑RPC permissions**
  - Finer control, but too complex for dApp developers and for UX.
- **Single \"connect\" permission**
  - Simpler, but fails the least‑privilege goal and makes it harder for
    integrators to build read‑only tools.

## References

- `src/lib/wallet-provider.ts` (`KeetaCapability`, `CapabilityToken`)
- `src/background/wallet-provider-handler.ts`
- `src/inpage/inpage-provider.ts`
- `/docs/developer/api-reference` capability and RPC tables
