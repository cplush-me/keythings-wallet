# ADR 010: Effect TS Adoption for Async Operations and Error Handling

- **Status**: Accepted
- **Date**: 2025-12-28
- **Owner**: Keythings Wallet maintainers

## Context

The wallet codebase contains significant async complexity across:

- Background service worker orchestration (message routing, session lifecycle)
- Network operations with retry, circuit breaking, and rate limiting
- Cache layers with TTL, deduplication, and storage validation
- Security-critical flows (seed handling, session locking, approval UI)

Prior to this decision, async control flow relied on raw Promises, manual try/catch,
and ad-hoc retry/backoff implementations. This led to:

- Inconsistent error handling (some errors logged, some swallowed, some rethrown)
- Difficult-to-audit resource cleanup (especially for secrets)
- Scattered retry logic with duplicated backoff math
- No unified approach to dependency injection or service composition

We needed a structured approach that enforces:

1. Errors as values (not thrown exceptions)
2. Guaranteed resource cleanup (especially for secrets like seeds)
3. Composable retry/timeout/concurrency policies
4. Clear dependency injection via typed services

## Decision

**We adopt Effect TS (v3) as the standard for async operations, error handling,
and resource management in the Keythings Wallet codebase.**

Key conventions:

- **No throwing**: Never use `throw`. Use `Effect.try`, `Effect.tryPromise`, or
  map failures into typed errors. Avoid `try/catch` in application logic.
- **Generator syntax**: Prefer `Effect.gen(function* () { ... })` for readable
  sequential flows.
- **Dependency injection**: Define services as `Context.Tag` and provide via
  `Layer`. External dependencies (blockchain APIs, storage, extension APIs) are
  injected, not imported directly.
- **Robustness patterns**:
  - `Effect.retry(Schedule.exponential(...))` for network calls
  - `Effect.timeout` to prevent UI hangs
  - `Effect.all({ concurrency: ... })` for batched operations
- **Scoped resources**: Use `Effect.acquireRelease` and `Effect.scoped` for
  lifecycle cleanup (cache wipe, secret zeroing, session lock).
- **Explicit typing**: Annotate complex Effects as `Effect<Success, Failure, Requirements>`
  for clarity during security audits.

**What we are explicitly NOT doing:**

- Replacing Zod at boundaries: Zod + `safeParse` remains the standard for
  untrusted input validation. Effect wraps Zod results, it does not replace them.
- Removing sender/origin checks: `chrome.runtime.onMessage` stays as the boundary
  with Zod and sender metadata validation before any Effect flows.
- Auto-signing or bypassing approval UI: Security-critical consent flows remain
  explicit and user-facing.

## Consequences

- **Positive**:
  - Errors are explicit, typed values tracked in the `Failure` channel—no silent swallows.
  - Secrets can use `acquireRelease` with `Effect.uninterruptible` cleanup to guarantee
    buffer zeroing even on failures or interruptions.
  - Retry/circuit-breaker/rate-limiter logic consolidates into `Schedule` and `Ref`,
    reducing duplicated backoff math.
  - Dependency injection via Layers simplifies testing (mock services) and
    improves traceability.
  - `secureLogger` integration via Effect `Logger` Layer preserves redaction guarantees.
- **Negative / risks**:
  - Learning curve for contributors unfamiliar with Effect patterns.
  - Larger bundle size from Effect runtime (mitigated by tree-shaking).
  - Migration is incremental; hybrid Promise/Effect code exists during transition.

## Migration Approach

Migration followed a phased rollout documented in `docs/effect-migration-audit.md`:

1. **Phase 0**: Guardrails—Effect runtime in background, Zod-to-Effect error helpers,
   `secureLogger` as Effect `Logger` Layer.
2. **Phase 1**: Core utilities—`rate-limiter.ts`, `circuit-breaker.ts`,
   `network-error-handler.ts`, `secure-logger.ts` wrapper.
3. **Phase 2**: Cache layer—`storage-cache.ts`, `profile-cache.ts`,
   `dapp-request-store.ts`, etc.
4. **Phase 3**: Background domain services—`session-controller.ts`,
   `unlocked-seed-cache.ts`, `wallet-provider-handler.ts`.
5. **Phase 4**: Message orchestration—`service-worker.ts`, `messaging-service.ts`.
6. **Phase 5**: UI hooks—incremental conversion of `use-*` hooks.

## Alternatives Considered

- **Continue with raw Promises + try/catch**
  - Familiar, but inconsistent error handling and no structured cleanup guarantees.
- **fp-ts / neverthrow**
  - Lighter weight, but lacks Effect's built-in retry, scheduling, scoped resources,
    and DI via Layers.
- **RxJS**
  - Powerful for streams, but overkill for request/response patterns and less ergonomic
    for error typing and resource cleanup.

## References

- `docs/effect-migration-audit.md`
- `GEMINI.md` — Effect TS Coding Standard section
- Effect TS documentation: https://effect.website
- `apps/extension/src/background/service-worker.ts`
- `apps/extension/src/background/session-controller.ts`
- `packages/wallet-core/src/services/`
