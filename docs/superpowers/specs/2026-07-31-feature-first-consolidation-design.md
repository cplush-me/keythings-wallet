# Feature-First Consolidation — Design

**Date:** 2026-07-31
**Status:** Approved (all four sections) — pending spec review
**Scope decisions made by maintainer:** dedupe + finish logic migration; hygiene audit; full README pass; one combined PR; boundary model A ("features/*/model is context-agnostic shared logic").

## Motivation

The extension's Feature-Sliced Design migration stalled at ~16% (48 files in FSD layers vs ~256 in `lib/`, `popup/`, `background/`), with no enforcement and — critically — **five modules duplicated between `lib/` and `features/*/model`, diverged, with both copies live**:

| Module | lib/ copy | features/ copy | Both imported? |
|---|---|---|---|
| `contacts` | 301 lines | 261 lines | yes |
| `history-normalization` | 1206 lines | 1334 lines | yes — **background uses stale lib copy** |
| `storage-access-control` | 148 lines | 105 lines | yes |
| `optimistic-history` | 58 lines | 38 lines | yes |
| `storage-creation` | shim → features | canonical | yes (shim is safe) |

`background/service-worker.ts` imports `../lib/history-normalization` while popup pages import `features/history/model/history-normalization`. The features copy was created 2026-01-15 (`e42af22`) after the last substantive lib fixes (2025-12-31) and has evolved since — the service worker runs stale normalization logic. This is the correctness hazard this work eliminates.

This work replaces the "migrating toward FSD" intent with a **settled feature-first architecture**: domain logic in `features/*/model`, infrastructure in `lib/`, UI in `popup/`, boundaries enforced by ESLint. Orthodox FSD (ui/api segments, public-API barrels, popup decomposition) is explicitly rejected — wrong cost/benefit for a solo-maintained single app.

## Section 1 — ESLint boundary rules

New flat-config blocks in `config/eslint.config.mjs` using plain `no-restricted-imports` (no new plugins). Four invariants:

1. **Nobody imports `popup/`** — enforced for `background/`, `features/`, `entities/`, `widgets/`, `shared/`, `lib/`, `content-scripts/`, `inpage/`. Patterns must cover both `~/popup/**` and relative forms (`../popup/**` etc.).
2. **Worker-world contexts stay DOM-free** — `background/`, `content-scripts/`, `inpage/` may not import `widgets/`, `@keythings/extension-ui`, `react`, `react-dom`, **or React-world `lib/` modules**. Direct bans alone are insufficient: 19 `lib/` files import React (all `use-*` hooks plus `keeta-provider.tsx`, `i18n.ts`, `profile-cache.ts`, `token-service.ts`, `ui-security.ts`), and `background/wallet-provider-handler.ts:83` value-imports `processTokenMetadata` from `lib/token-service` — a live transitive React leak into the service-worker bundle that a direct-import ban would never catch. Therefore:
   - Use `@typescript-eslint/no-restricted-imports` with `allowTypeImports: true` for the worker-context block, so type-only imports (e.g. `import type { TokenMetadata } from '../lib/keeta-provider'` at `wallet-provider-handler.ts:84`, erased at compile time and harmless) stay legal.
   - Ban patterns: `~/lib/use-*` / `../lib/use-*` plus the enumerated React-world lib modules above; re-run the "lib files importing react" sweep at implementation time to finalize the list.
   - Prerequisite fix: split worker-needed pure exports out of React-world modules — known case: `processTokenMetadata` (and the `TokenMetadata` type) move to a worker-safe module before the ban lands.
   - The background block must be placed **after** the existing block (~line 248) that disables `no-restricted-imports` for `background/**` and `lib/platform/**`; the new block re-enables the rule with only boundary patterns, preserving background's intentional direct-SDK access.
3. **Layering** — `features/` may not import `popup/` or `widgets/`.
4. **Model purity** — `features/*/model/**` and `entities/**` may not import `react`, `react-dom`, or `@keythings/extension-ui`. Zustand vanilla stores **are allowed** in model (worker-safe); the hazard being prevented is React/DOM reaching the service worker bundle. This rule is what makes "background may import `features/*/model`" safe.

Violations surfaced in existing code are fixed in this PR. One is already known and real: the `background → lib/token-service` value import described in invariant 2. Import sweeps suggest little beyond that.

## Section 2 — Dedupe + logic migration

### Dedupe procedure (per pair, one commit each)

1. Find the split commit (`git log --diff-filter=A` on the features copy).
2. `git log` both copies since the split; port any post-split substantive fixes from the lib copy into the features copy (for `history-normalization` the features copy appears strictly newer; verify per pair).
3. Repoint every importer to the features copy. Known lib-copy importers (sweep covered `~/lib/`, `../lib/`, and `./` specifier forms): `popup/App.tsx`, `popup/CreateStorage.tsx`, `popup/CreateToken.tsx`, `popup/SendFlow.tsx`, `popup/StoragePermissions.tsx`, `popup/StorageRecentActivity.tsx`, `popup/StorageWithdraw.tsx`, `lib/send-form-store.ts`, `background/service-worker.ts`. Popup importers may use the existing `features/*/model/index.ts` barrels; **worker-context importers must import module files directly** — the barrels re-export whole slices and would drag every sibling module into the service-worker bundle.
4. Delete the lib copy (and the `lib/storage-creation.ts` shim once its importers are repointed).
5. Call out behavior changes (background picking up newer normalization) in the PR description.

### Logic migration

Criterion: **domain logic for one feature → that feature's `model/`; infrastructure stays in `lib/`.**

Known moves (final inventory taken at implementation time):
- `messaging-cache`, `messaging-cache-crypto`, `messaging-cache-effect`, `messaging-crypto`, `messaging-runtime`, `messaging-service`, `messaging-service-effect`, `messaging-service-snippet`, `message-validation-effect` → `features/messaging/model/`
- `history-types`, `history-unseen` → `features/history/model/`
- `send-form-store` → `features/send/model/`
- `create-token-form-store`, `list-created-tokens` (and other token-feature modules found in inventory) → `features/tokens/model/`

Stays in `lib/`: crypto primitives, `db`, `secure-store`, `secure-logger`, `http-client`, `platform/`, `safe-json`, `i18n`, session plumbing, React providers/hooks (e.g. `keeta-provider.tsx`), and cross-feature utilities.

Mechanics: `git mv` + import repoints only; **no logic edits in the same commit as a move**. One feature per commit. ESLint per-file exemption paths in `config/eslint.config.mjs` updated to the new paths in the same commit as each move.

## Section 3 — Hygiene audit

Five passes, each a concrete check:

1. **Deleted-artifact references** — grep tree, configs, docs, scripts for `offscreen`, `asn1-napi-rs`, `apps/mobile`, `mobile-ui`; remove stale mentions. Known hit: `apps/extension/src/offscreen/**` in `config/eslint.config.mjs` (offscreen was removed in PR #32).
2. **Dead modules** — after migration, any `lib/` file with zero importers is deleted.
3. **ESLint config self-cleanup** — collapse duplicated blocks (Effect-TS unsafe-rules override appears twice, `optimistic-history` override three times); consolidate per-file exemption lists.
4. **`package.json` scripts** — verify each script's target exists and is current (e.g. `check-bundle-size.js` status, given the bundle budget was deliberately removed).
5. **Docs staleness** — CONTRIBUTING.md, SECURITY.md, and docs references checked against the current tree.

Out of scope: the ~76 always-true test guards (separate test-correctness follow-up); security-focused audit (covered by existing suites and roadmap items).

## Section 4 — README, verification, delivery

**README (full pass):** rewrite Architecture → Extension layout (README.md:112–129) to describe the settled feature-first structure and enforced boundaries — remove "migrating toward Feature-Sliced Design"; then verify the whole file against the tree: scripts table vs `package.json`, tech-stack claims, security notes, links.

**Verification:** `bun run lint`, typecheck, unit + integration tests, extension build — all green before the PR. Clear stale `*.tsbuildinfo` first (known gotcha: stale build info masks typecheck results after file moves).

**Delivery:** one combined PR on branch `refactor/feature-first-consolidation`. Base reality as of 2026-07-31: PR #48 merged the first four `fix/messages-out-of-transactions` commits into `main`; the last two ("keep own chat history readable", "Inbox badge") were cherry-picked onto the unmerged `fix/land-orphaned-messaging-fixes`. This branch already contains both as ancestor commits (the pre-cherry-pick originals), so once `fix/land-orphaned-messaging-fixes` merges, rebase this branch onto `main` — the duplicated patches drop out automatically. Commit order, each bisectable: boundary rules → dedupe (one module per commit) → moves (one feature per commit) → hygiene → README.

**Coordination hazard:** `feat/messaging-autosend-toggle` is in active development and touches messaging files this work will `git mv`. Land (or at least rebase-freeze) that branch **before** executing the messaging-family move, or sequence the messaging move as the final migration commit; otherwise the move guarantees painful conflicts for the in-flight feature.

## Success criteria

- Zero modules exist in both `lib/` and `features/`; background and popup import the same history-normalization.
- `bun run lint` enforces all four boundary invariants; a deliberate violation (e.g. `import x from '~/popup/App'` in a feature) fails lint.
- No references to `offscreen`, `asn1-napi-rs`, `apps/mobile`, `mobile-ui` remain outside CHANGELOG/history.
- README describes the actual architecture; full test suite and build pass.
