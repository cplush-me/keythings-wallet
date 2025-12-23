---
phase_plan: "runtime-hardening"
description: "Multi-phase hardening for runtime messaging, secure store, bridge validation, and session safety"
---

# Extension Security Hardening Plan

## Scope
- Address items #2, #3, #5, #6, #7, #8, #9 (per latest audit notes)
- Items #1 and #4 acknowledged as intentionally broad (MetaMask parity)

## Phase 1 – Runtime message sender validation (Item #2)
- **Goal**: Only trusted tabs/extensions can reach background runtime handlers.
- **Changes**
  - Add sender.origin + tab.url checks in `chrome.runtime.onMessage` handler similar to wallet provider gate.
  - Reject messages from extension pages/other extensions; require top-level frame.
- **Files**: `apps/extension/src/background/service-worker.ts`
- **Pros**: Stops malicious extensions/iframes from invoking privileged runtime actions.
- **Cons**: Dev convenience reduced (may need dev origin allowlist updates).
- **Regression tests** (run at end of phase): `bun run lint`, `bun run typecheck`, targeted runtime msg tests if exist, smoke `bun run build`.

## Phase 2 – Secure store request hardening (Item #3)
- **Goal**: Prevent arbitrary operations/payloads reaching secure store path.
- **Changes**
  - Enforce operation enum + Zod payload schemas for `keeta:secure-store:direct` runtime messages.
  - Require trusted sender (id/origin/tab) before offscreen secure-store handler processes requests; reject undefined senders except internal.
  - Add error responses for invalid operations.
- **Files**: `apps/extension/src/background/service-worker.ts`, `apps/extension/src/offscreen/main.ts`, `apps/extension/src/lib/secure-store-bridge.ts`.
- **Pros**: Reduces risk of malicious payloads and spoofed operations reaching key storage.
- **Cons**: Stricter validation may surface previously silent integration errors; minor dev friction.
- **Regression tests**: `bun run lint`, `bun run typecheck`, secure-store flows (unlock/lock), `bun run build`.

## Phase 3 – Bridge message validation & capability hygiene (Items #5, #6)
- **Goal**: Ensure inpage/content messages are well-formed and cached tokens are validated.
- **Changes**
  - Add Zod validation for inpage→content and content→inpage message shapes; drop unknown methods/events.
  - Add allowlist of RPC methods forwarded by content script.
  - Validate capability token responses with schemas before caching.
- **Files**: `apps/extension/src/content-scripts/inject-provider.ts`, `apps/extension/src/inpage/inpage-provider.ts`, possible shared schemas in `apps/extension/src/lib`.
- **Pros**: Mitigates page-forged messages, cache poisoning, and unexpected RPC calls.
- **Cons**: May block non-standard RPC methods during development; need to maintain allowlist.
- **Regression tests**: `bun run lint`, `bun run typecheck`, wallet connect smoke, `bun run build`.

## Phase 4 – Logging hygiene, rate limiting, session lock on suspend (Items #7, #8, #9)
- **Goal**: Prevent sensitive logging, reduce DoS via message spam, and auto-lock on suspend.
- **Changes**
  - Review secureLogger calls to ensure no secrets; trim noisy logs.
  - Add per-tab/per-origin debounce for history sync and certificate polling triggers.
  - Re-enable session lock on `chrome.runtime.onSuspend`.
- **Files**: `apps/extension/src/background/service-worker.ts`, `apps/extension/src/lib/secure-logger.ts` (review only), related helpers.
- **Pros**: Lower leakage risk, improved resilience to spam, safer idle behavior.
- **Cons**: Potential delayed sync under rapid-fire triggers; users may see more lock events on suspend.
- **Regression tests**: `bun run lint`, `bun run typecheck`, quick history/polling smoke, `bun run build`.

## Execution Notes
- Run regression commands at the end of each phase: `bun run lint`, `bun run typecheck`, `bun run build` (once per phase unless build fails).
- Avoid `// eslint-disable` and `@ts-ignore`; enforce Zod validation for all untrusted inputs.
- Keep secrets out of logs; no JSON.parse outside safe-json helpers.
