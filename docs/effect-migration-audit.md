# Effect Migration Audit - Verification & Impact Analysis

## Summary
- Verified the file list against the repo: 22 files exist from the original list, 10 are missing. Line counts updated.
- Highest-impact candidates are background/core services (`service-worker.ts`, `wallet-provider-handler.ts`, `session-controller.ts`, `unlocked-seed-cache.ts`), but they are also the highest risk.
- Effect migration must keep Zod validation + sender/origin checks at boundaries; Effect should wrap these guardrails, not replace them.

---

## Migration Guardrails (Security First)
- Keep Zod + `safeParseJson` / `safeParseJsonSimple` for all untrusted inputs; no `JSON.parse()` in app code.
- Preserve `chrome.runtime.onMessage` as the boundary and validate sender/origin metadata; drop unknown message types.
- Secrets/signing stay in background only; never auto-sign; always show requesting origin/network in approvals.
- Logger migration must preserve `secureLogger` redaction; never log secrets.

---

## File Existence Verification

### Files That Exist (Validated)

| File | Lines | Migration Value | Notes |
|------|-------|-----------------|-------|
| `network-error-handler.ts` | 228 | High | Retry/backoff + NetworkStatusChecker |
| `circuit-breaker.ts` | 307 | High | Circuit breaker + throttler; debug window hooks |
| `rate-limiter.ts` | 495 | High | Multiple rate limiters + backoff math |
| `security-monitor.ts` | 225 | Medium | Event collection + rate checks |
| `messaging-service.ts` | 372 | High | Async flows + DB coordination |
| `messaging-cache.ts` | 102 | Medium | Cache + TTL |
| `messaging-runtime.ts` | 82 | Medium | Runtime glue |
| `profile-cache.ts` | 135 | High | TTL + request dedupe |
| `storage-cache.ts` | 196 | High | IDB + LRU + TTL |
| `network-fee-cache.ts` | 98 | Medium | Fee caching |
| `dapp-request-store.ts` | 191 | Medium | IDB wrapper + expiry |
| `use-idle-tasks.ts` | 121 | Medium | Idle task scheduling |
| `use-progressive-list.ts` | 200 | Low | UI list helper |
| `use-network-fee-summary.ts` | 90 | Low | UI summary hook |
| `optimistic-history.ts` | 56 | Low | Utility |
| `history-unseen.ts` | 33 | Low | Small helper |
| `keeta-sdk-service.ts` | 78 | Low | Thin wrapper |
| `network-utils.ts` | 13 | Very Low | Pure helper |
| `service-worker.ts` | 1877 | Critical | Background orchestration |
| `wallet-store.ts` | 125 | Medium | Zustand store |
| `keeta-store.ts` | 39 | Low | Simple store |
| `secure-logger.ts` | 435 | High | Redaction + log policy |

### Files That Do NOT Exist

| Listed File | Reality |
|-------------|---------|
| `use-poller.ts` | Does not exist |
| `feature-flags.ts` | Does not exist |
| `logger.ts` | Not present; actual file is `secure-logger.ts` |
| `perf-marks.ts` | Does not exist |
| `network-status.ts` | Logic lives in `network-error-handler.ts` (`NetworkStatusChecker`) |
| `api-client.ts` | Does not exist |
| `error-translator.ts` | Does not exist |
| `use-error-boundary.ts` | Does not exist |
| `message-codec.ts` | Does not exist |
| `rpc-response-handler.ts` | Does not exist |

---

## Most Impactful Migration Targets (Prioritized)

### Tier 1: Core background and secrets (highest impact, highest risk)

#### 1. `wallet-provider-handler.ts` (7197 lines)
**Location:** `apps/extension/src/background/wallet-provider-handler.ts`

**Why:** Handles provider requests and user consent flows. Any change risks signing/approval regressions.

**Effect-safe approach:**
- Keep explicit approval UI and origin/network display for every signing/broadcast request.
- Keep Zod validation + sender/origin checks at the message boundary; only push validated requests into an internal `Hub`.
- Split the file into smaller modules before introducing Effect, then migrate handler-by-handler.

---

#### 2. `service-worker.ts` (1877 lines)
**Location:** `apps/extension/src/background/service-worker.ts`

**Why:** Central message router and background orchestration with many Zod schemas and async flows.

**Effect-safe approach:**
- Keep `chrome.runtime.onMessage` as the boundary; validate with Zod and sender metadata first.
- Use `Effect.scoped` for lifecycle cleanup and `Hub` for internal routing (after validation).
- Map Zod `safeParse` failures into typed Effect errors; do not replace Zod with Effect Schema.

---

#### 3. `session-controller.ts` (1083 lines)
**Location:** `apps/extension/src/background/session-controller.ts`

**Why:** Session lifecycle, lock/unlock, and cleanup.

**Effect-safe approach:** Use `Scope`/finalizers to guarantee cleanup on lock, suspend, and timeout. Keep all secrets in background memory only.

---

#### 4. `unlocked-seed-cache.ts` (267 lines)
**Location:** `apps/extension/src/background/unlocked-seed-cache.ts`

**Why:** Security-critical cache with timeout-based cleanup.

**Effect-safe approach:** Model the cache as a scoped resource and ensure deterministic wipe on scope close.

---

### Tier 2: Foundational infrastructure

#### `rate-limiter.ts` (495 lines)
- Consolidate limiters using `Schedule` and `Ref`; keep API stable.
- Replace manual cleanup timers with scoped schedulers.

#### `circuit-breaker.ts` (307 lines)
- Implement state via `Ref` + `Schedule`; use `Semaphore` for throttling.
- `halfOpenMaxCalls` is currently unused; either implement or remove during migration.
- Avoid exposing debug utilities on `window` outside dev builds.

#### `network-error-handler.ts` (228 lines)
- Replace retry loops with `Effect.retry` + `Schedule.exponential`.
- Ensure error logging continues to go through `secureLogger` redaction.

#### `secure-logger.ts` (435 lines)
- Wrap the existing logger as an Effect `Logger` Layer.
- Preserve redaction and production log level behavior; do not swap to a less strict logger.

---

### Tier 3: Cache layer

- `storage-cache.ts` (196 lines)
- `profile-cache.ts` (135 lines)
- `network-fee-cache.ts` (98 lines)
- `dapp-request-store.ts` (191 lines)
- `cache/lru-cache.ts` (183 lines)
- `cache/rpc-cache.ts` (124 lines)

**Effect-safe approach:** Use `Cache` with TTL + dedupe, but validate all persisted reads with Zod (treat storage as untrusted).

---

### Tier 4: Messaging and UI

- `messaging-service.ts` (372 lines)
- `messaging-runtime.ts` (82 lines)
- `messaging-cache.ts` (102 lines)
- `use-idle-tasks.ts`, `use-progressive-list.ts`, `use-network-fee-summary.ts`

**Effect-safe approach:** Use `Stream`/`SubscriptionRef` internally, but keep UI hooks simple and continue using i18n + shared UI primitives.

---

### Tier 5: Low impact (defer)

- `keeta-sdk-service.ts`, `network-utils.ts`, `optimistic-history.ts`, `history-unseen.ts`, `keeta-store.ts`

---

## Additional Opportunities (Not in Original List)

1. `wallet-core` adapters (`packages/wallet-core/src/index.ts`, 526 lines)
   - Adapters map cleanly to Effect `Layer`s, but defer until background/core migration is stable.

---

## Recommended Migration Order (Revised)

```mermaid
graph TD
    P0[Phase 0: Guardrails] --> P1[Phase 1: Core utilities]
    P1 --> P2[Phase 2: Cache layer]
    P2 --> P3[Phase 3: Background domain services]
    P3 --> P4[Phase 4: Background message orchestration]
    P4 --> P5[Phase 5: UI hooks]
```

### Phase 0: Guardrails (complete)
- Add an Effect runtime in the background only.
- Create helpers that wrap Zod `safeParse`/`safeParseJson` into Effect errors (no Schema replacement).
- Provide an Effect `Logger` Layer that delegates to `secureLogger`.

### Phase 1: Core utilities (complete)
- `rate-limiter.ts`, `circuit-breaker.ts`, `network-error-handler.ts`, `secure-logger.ts` (wrapper only).
- Remove or dev-gate `window` debug hooks in `circuit-breaker.ts`.

### Phase 2: Cache layer (1-2 weeks)
- `cache/lru-cache.ts`, `cache/rpc-cache.ts`, `storage-cache.ts`, `profile-cache.ts`, `network-fee-cache.ts`, `dapp-request-store.ts`.
- Validate storage reads with Zod; keep caches owned by background.

### Phase 3: Background domain services (2-4 weeks)
- `session-controller.ts`, `unlocked-seed-cache.ts`, then `wallet-provider-handler.ts` (after decomposing).
- Keep user approval flows intact; no auto-signing changes.

### Phase 4: Background message orchestration (2-4 weeks)
- `service-worker.ts`, `messaging-service.ts`, `messaging-runtime.ts`, `messaging-cache.ts`.
- Keep `chrome.runtime.onMessage` boundary + sender checks; use internal `Hub` after validation.

### Phase 5: UI hooks (ongoing)
- Convert `use-*` hooks incrementally to consume Effect-powered services.

---

*Updated: 2025-12-28*
