# Effect Migration Audit - Verification & Impact Analysis

## Summary

Audited the codebase to verify Effect migration opportunities. Found **15 validated high-impact targets** and identified **9 files from the original list that don't exist**.

---

## File Existence Verification

### ✅ Files That Exist (Validated)

| File | Lines | Migration Value |
|------|-------|-----------------|
| `network-error-handler.ts` | 229 | **High** - Manual retry/backoff |
| `circuit-breaker.ts` | 308 | **High** - Hand-rolled state machine |
| `rate-limiter.ts` | 496 | **High** - Manual sliding windows |
| `security-monitor.ts` | 226 | **Medium** - Event collection |
| `messaging-service.ts` | 373 | **High** - Complex async flows |
| `messaging-cache.ts` | ✓ | Medium |
| `messaging-runtime.ts` | ✓ | Medium |
| `profile-cache.ts` | 136 | **High** - TTL/subscription management |
| `storage-cache.ts` | 197 | **High** - IDB + LRU + TTL |
| `network-fee-cache.ts` | ✓ | Medium |
| `dapp-request-store.ts` | 192 | **Medium** - IDB promise wrappers |
| `use-idle-tasks.ts` | 122 | Medium |
| `use-progressive-list.ts` | ✓ | Low |
| `use-network-fee-summary.ts` | ✓ | Low |
| `optimistic-history.ts` | 57 | Low (utility only) |
| `history-unseen.ts` | ✓ | Medium |
| `keeta-sdk-service.ts` | 79 | Low (thin wrapper) |
| `network-utils.ts` | 14 | Very Low |
| `service-worker.ts` | 1878 | **Critical** |
| `wallet-store.ts` | ✓ | Medium |
| `keeta-store.ts` | ✓ | Medium |
| `secure-logger.ts` | ✓ | **High** (as Layer) |

### ❌ Files That Do NOT Exist

| Listed File | Reality |
|-------------|---------|
| `use-poller.ts` | Does not exist |
| `feature-flags.ts` | Does not exist |
| `logger.ts` | → Named `secure-logger.ts` |
| `perf-marks.ts` | Does not exist |
| `network-status.ts` | Logic is in `network-error-handler.ts` (NetworkStatusChecker class) |
| `api-client.ts` | Does not exist |
| `error-translator.ts` | Does not exist |
| `use-error-boundary.ts` | Does not exist |
| `message-codec.ts` | Does not exist |
| `rpc-response-handler.ts` | Does not exist |

---

## Most Impactful Migration Targets (Prioritized)

### 🔴 Tier 1: Critical Impact (Start Here)

#### 1. `service-worker.ts` (1878 lines)
**Location:** `apps/extension/src/background/service-worker.ts`

**Why:** The heart of the extension. Contains:
- 20+ Zod schemas for runtime message validation
- Manual rate limiting with `Map<string, number>` buckets
- Complex async message handlers with imperative `try/catch`
- History sync coordination with in-flight promise tracking

**Effect Wins:**
- `Schema` replaces Zod with integrated error channels
- `Ref` + `Hub` for message bus instead of `chrome.runtime.onMessage`
- `Scope` for automatic cleanup on extension suspend
- Typed error handling with `Cause` for cross-context failures

---

#### 2. `rate-limiter.ts` (496 lines)
**Location:** `apps/extension/src/lib/rate-limiter.ts`

**Why:** Four separate rate limiting implementations:
- `RateLimiter` (sliding window)
- `BalanceQueryThrottler`
- `PendingRequestLimiter`
- `ExponentialBackoff`

All use manual `Map` state, cleanup intervals, and duplicate logic.

**Effect Wins:**
- `Schedule.exponential` + `Schedule.spaced` replaces all backoff math
- `Ref<Map>` for shared state with atomic updates
- Single `RateLimiter` service with configurable policies

---

#### 3. `circuit-breaker.ts` (308 lines)
**Location:** `apps/extension/src/lib/circuit-breaker.ts`

**Why:** Hand-rolled circuit breaker + request throttler with:
- Manual state transitions (closed → open → half-open)
- Promise queuing via `(() => void)[]`
- Global singleton instances exposed on `window`

**Effect Wins:**
- Effect has built-in circuit breaker patterns via `Schedule.recurs` + state
- `Semaphore` for request throttling instead of manual queue
- `Layer` for DI instead of global singletons

---

### 🟠 Tier 2: High Impact

#### 4. `network-error-handler.ts` (229 lines)
**Location:** `apps/extension/src/lib/network-error-handler.ts`

**Current State:**
```typescript
// Manual retry with setTimeout
await new Promise(resolve => setTimeout(resolve, delay));
```

**Effect Version:**
```typescript
Effect.retry(operation, Schedule.exponential("1 second").pipe(
  Schedule.upTo("10 seconds")
))
```

---

#### 5. `messaging-service.ts` (373 lines)
**Location:** `apps/extension/src/lib/messaging-service.ts`

**Why:** Complex async coordination:
- `processHistory` fetches + decrypts + stores + notifies
- Manual promise chaining without cancellation
- Coupled to Dexie DB directly

**Effect Wins:**
- `Stream` for paginated history fetching with backpressure
- `SubscriptionRef` for reactive conversation updates
- Testable via `TestContext` without mocking IndexedDB

---

#### 6. `storage-cache.ts` + `profile-cache.ts`
**Location:** `apps/extension/src/lib/`

**Why:** Each cache duplicates:
- TTL management
- Memory + IDB two-tier caching
- Request deduplication via `pendingRequests: Map`
- Stale-while-revalidate pattern

**Effect Wins:**
- `Cache` primitive with declarative TTL and lookup
- `Scope` for cache lifecycle tied to session
- Request deduplication built into Effect's `Cache`

---

#### 7. `secure-logger.ts`
**Location:** `apps/extension/src/lib/secure-logger.ts`

**Why:** Logging is wired manually throughout the codebase.

**Effect Wins:**
- `Logger` service as a `Layer`
- Swap implementations for test (`Logger.none`) vs production
- Structured spans with `Effect.withSpan`

---

### 🟡 Tier 3: Medium Impact

#### 8. `dapp-request-store.ts` (192 lines)
**Why:** Raw IndexedDB wrapped in Promises with expiration cleanup.

**Effect Wins:** Replace with Effect + Dexie adapter or native IDB Effect wrapper.

---

#### 9. `use-idle-tasks.ts` (122 lines)
**Why:** Manual `requestIdleCallback` + `setTimeout` fallback with chunk processing.

**Effect Wins:**
- `Effect.fork` + `Scope` for cancellation
- `TestClock` for deterministic testing of idle processing

---

#### 10. `security-monitor.ts` (226 lines)
**Why:** In-memory event log + rate limit checks.

**Effect Wins:**
- `Ref<SecurityEvent[]>` with `Hub` for pub/sub
- `Clock` dependency for testable timestamps

---

### 🟢 Tier 4: Low Impact (Defer)

| File | Reason |
|------|--------|
| `keeta-sdk-service.ts` | Thin re-export wrapper (79 lines) |
| `network-utils.ts` | Pure function (14 lines) |
| `optimistic-history.ts` | Factory function only (57 lines) |
| Most `use-*` hooks | Often just React state + simple fetch |

---

## Additional Opportunities (Originally Missed)

### 1. `wallet-provider-handler.ts` (251,783 bytes!)
**Location:** `apps/extension/src/background/wallet-provider-handler.ts`

**Impact:** This massive file handles all provider requests. Prime candidate for Effect + Layer decomposition.

### 2. `session-controller.ts` (33,189 bytes)
**Location:** `apps/extension/src/background/session-controller.ts`

**Impact:** Session lifecycle with lock/unlock. Effect `Scope` would ensure deterministic cleanup.

### 3. `unlocked-seed-cache.ts` (8,104 bytes)
**Location:** `apps/extension/src/background/unlocked-seed-cache.ts`

**Impact:** Security-critical cache with timeout-based cleanup. Effect `Scope.make` + `Scope.close` for guaranteed wipe.

### 4. `cache/lru-cache.ts` + `cache/rpc-cache.ts`
**Location:** `apps/extension/src/lib/cache/`

**Impact:** Generic cache implementations that Effect `Cache` could replace entirely.

### 5. wallet-core adapters
**Location:** `packages/wallet-core/src/index.ts` (527 lines)

**Impact:** The adapter pattern (`StorageAdapter`, `NetworkAdapter`, etc.) maps cleanly to Effect `Layer`s.

---

## Recommended Migration Order

```mermaid
graph TD
    A[Phase 1: Core Infrastructure] --> B[Phase 2: Cache Layer]
    B --> C[Phase 3: Message Bus]
    C --> D[Phase 4: UI Hooks]
    
    A1[rate-limiter.ts] --> A
    A2[circuit-breaker.ts] --> A
    A3[secure-logger.ts] --> A
    
    B1[lru-cache.ts] --> B
    B2[storage-cache.ts] --> B
    B3[profile-cache.ts] --> B
    
    C1[service-worker.ts] --> C
    C2[messaging-service.ts] --> C
    
    D1[use-idle-tasks.ts] --> D
```

### Phase 1: Core Infrastructure (1-2 weeks)
Start with `rate-limiter.ts`, `circuit-breaker.ts`, and `secure-logger.ts` as Effect services. These are foundational and used by everything else.

### Phase 2: Cache Layer (1 week)
Replace `lru-cache.ts`, `storage-cache.ts`, `profile-cache.ts` with Effect `Cache` + `Scope`.

### Phase 3: Message Bus (2-3 weeks)
Migrate `service-worker.ts` message handling to Effect `Hub` + `Schema`. This is the largest effort but has the highest payoff.

### Phase 4: UI Hooks (ongoing)
Gradually convert `use-*` hooks to subscribe to Effect `SubscriptionRef` services.

---

*Generated: 2025-12-28*
