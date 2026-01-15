# ADR 002: Network Provider Selection and Mapping

- **Status**: Accepted
- **Date**: 2025-11-20
- **Owner**: Keythings Wallet maintainers

## Context

The wallet must connect to Keeta networks (testnet, mainnet, staging,
internal dev) through the official JS SDK (`@keetanetwork/keetanet-client`).

We want:

- A small, explicit set of network identifiers visible to the UI and
  in‑page provider.
- A single place that translates wallet network names into SDK network
  identifiers.
- Predictable behaviour when new internal networks are added.

## Decision

- The user‑facing network type is `KeetaNetworkName = 'test' | 'main'` as
  defined in `src/lib/wallet-provider.ts`.
- A separate type, `KeetaSdkNetwork = 'test' | 'main' | 'staging' | 'dev'`,
  is defined in `src/lib/network-utils.ts` and in `packages/wallet-core`.
- The mapping function `mapNetworkToSDK(network: KeetaNetworkName)` is the
  **only** place that translates between wallet networks and SDK networks:

  ```ts
  // src/lib/network-utils.ts
  export function mapNetworkToSDK(network: KeetaNetworkName): KeetaSdkNetwork {
    switch (network) {
      case 'main':
        return 'main';
      case 'test':
      default:
        return 'test';
    }
  }
  ```

- Background components (for example, `service-worker.ts` history sync)
  call `mapNetworkToSDK` before constructing `UserClient` instances.

## Consequences

- **Positive**
  - UI and in‑page provider stay simple (`test` / `main`), while the SDK
    is free to support additional environments.
  - Auditors and integrators have a single, reviewable mapping function.
- **Negative / risks**
  - Adding a new public network type requires updating the mapping and,
    potentially, the provider types.

## Alternatives Considered

- **Expose SDK network names directly at the provider level**
  - More flexible but leaks internal names into dApp code and makes
    future refactors harder.

## References

- `src/lib/network-utils.ts`
- `src/background/service-worker.ts` (history sync uses `mapNetworkToSDK`)
- `packages/wallet-core/src/keeta-sdk.ts`
