# TanStack Query Alignment After Effect

## Summary
- Effect services should own fetch, retry, timeouts, and caching; TanStack Query should be a React-only projection for UI caching, hydration, and background refresh.
- This plan replaces ad-hoc timers and refetch flags with query invalidation + stale policies while keeping Effect as the source of truth.
- The approach preserves security boundaries: no secrets in UI layers, no unsafe logging, and all untrusted data validated at Effect boundaries.

---

## Goals
- Unify UI data fetching around TanStack Query without duplicating Effect cache logic.
- Improve UI responsiveness with cache hydration and background refresh.
- Centralize query keys and invalidation to reduce fragile refetch flags.
- Keep error handling and logging safe and redacted.

## Non-Goals
- Replace Effect services, caches, or retry policies with TanStack Query features.
- Move signing or secret handling into UI hooks.
- Relax validation rules or message safety requirements.

---

## Target Areas (Verified Paths)
- `apps/extension/src/lib/use-token-balance.ts`
- `apps/extension/src/lib/use-network-fee-summary.ts`
- `apps/extension/src/lib/optimistic-history.ts`
- `apps/extension/src/lib/history-unseen.ts`
- `apps/extension/src/lib/use-user-client.ts`
- `apps/extension/src/lib/use-token-operation-fee-quote.ts`
- `apps/extension/src/lib/keeta-provider.tsx`
- `apps/extension/src/lib/profile-cache.ts`
- `apps/extension/src/lib/storage-cache.ts`
- `apps/extension/src/lib/storage-cache-effect.ts`
- `apps/extension/src/lib/network-fee-cache.ts`
- `apps/extension/src/lib/network-fee-cache-effect.ts`

### Missing or Not Found
- `apps/extension/src/lib/use-account-portfolio.ts` (not present in repo)
- `apps/extension/src/lib/feature-flags.ts` (not present in repo)

---

## Integration Principles
- Effect is authoritative: fetch, retries, timeouts, validation, and storage all stay in Effect services.
- TanStack Query is a UI adapter: it should never create its own network retries or caches that conflict with Effect.
- React Query should not log raw errors; errors must be sanitized before reaching the UI layer.
- Cancellation should map to Effect interruption where possible.

---

## Adapter Shape (Concept)

### Effect to Query Function
- Provide a small adapter that turns `Effect<Success, Failure, Requirements>` into a `queryFn`.
- Use `Effect.runPromise` and map failures through `secureLogger` or a safe error mapper.
- Keep retries and timeouts inside Effect services, not in query options.

### Query Keys
- Centralize key builders to avoid drift and ensure consistent invalidation.
- Include account, network, and origin identifiers where relevant.

### Hydration
- For UI startup, use `initialData` or `placeholderData` from Effect caches.
- Revalidate in the background using `staleTime` and standard refetch triggers.

### Streams and Optimistic Updates
- If Effect streams exist, subscribe in a hook and call `queryClient.setQueryData` on updates.
- Always clean up subscriptions with `Effect.scoped` or equivalent.

### Mutations
- Mutations should call Effect services only after user consent is confirmed in background.
- On success, invalidate or update relevant query keys.

---

## Multi-Step Implementation Plan

### Phase 0: Inventory and Key Registry
- Confirm the current UI hooks and cache services in `apps/extension/src/lib`.
- Create a small query-key registry (constants + builders) for account, network, and origin scoped data.

### Phase 1: Core Adapter and Query Client Defaults
- Add a shared adapter that bridges Effect to TanStack Query.
- Configure Query Client defaults to avoid duplicate retries and to keep background refresh predictable.
- Ensure errors are sanitized before entering the UI layer.

### Phase 2: Read-Only Hook Migrations (Low Risk) [Complete]
- Convert `use-token-balance.ts` and `use-network-fee-summary.ts` to TanStack Query backed by Effect loaders.
- Replace manual timers and refetch flags with `staleTime` and invalidation.
- Wired the popup dashboard to query-backed balances for metadata processing and refresh.

### Phase 3: Cache Hydration [Complete]
- Added query-cache hydration from `storage-cache-effect.ts` and `network-fee-cache-effect.ts`.
- Validated hydrated data with Zod before exposing it to the UI layer.

### Phase 4: History and Activity Streams [Complete]
- Wire Effect streams into TanStack Query for optimistic history updates.
- Replace reconciliation logic in `optimistic-history.ts` and `history-unseen.ts` with query updates.

### Phase 5: Dapp Session and Provider Surface [Complete]
- Wrap RPC and session-driven hooks (`use-user-client.ts`, `use-token-operation-fee-quote.ts`, `keeta-provider.tsx`) with query adapters.
- Invalidate on account, network, or session change events.

### Phase 6: Cleanup and Hardening [Complete]
- Remove obsolete timers and refetch flags from migrated hooks.
- Validate all untrusted data with Zod and ensure sender/origin checks remain intact.
- Migrate profile cache hydration to a TanStack Query adapter for contact profiles.
- Run required checks: `bun run lint`, `bun run typecheck`, `bun run build`.

---

## Risks and Guardrails
- Never surface secrets or raw error objects to the UI layer.
- Do not move signing or key access into React or inpage contexts.
- Validate all untrusted data with Zod and `safeParseJson` helpers before use.
- Avoid new permissions or CSP changes unless explicitly required.
