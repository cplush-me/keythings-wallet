# Feature-First Consolidation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eliminate the six diverged lib/features module duplicates, migrate feature-shaped `lib/` logic into `features/*/model`, enforce architecture boundaries with ESLint, clean release-blocking cruft, and make README match reality.

**Architecture:** Feature-first (not orthodox FSD): domain logic lives in `features/*/model` (context-agnostic, importable by both popup and the MV3 service worker), infrastructure stays in `lib/`, UI stays in `popup/`. Boundaries are enforced via `@typescript-eslint/no-restricted-imports` blocks appended to the existing flat config — the TS variant is deliberately chosen so the new rules **compose with** (never override) the existing core `no-restricted-imports` SDK/UI restrictions, and so `allowTypeImports: true` can keep type-only imports legal.

**Tech Stack:** Bun workspace monorepo, TypeScript, ESLint 9 flat config + typescript-eslint, Vitest, Effect TS v3, React 19 (popup only), Zustand (allowed in model), Vite 8 MV3 extension build.

**Spec:** `docs/superpowers/specs/2026-07-31-feature-first-consolidation-design.md` (commit 34e7f88).

## Global Constraints

- **Do NOT touch the user's main checkout** (`D:\keythings-monorepo`) while `feat/messaging-autosend-toggle` is checked out with uncommitted changes. All work happens in the worktree at `C:/Users/MOWREE~1.DES/AppData/Local/Temp/claude/D--keythings-monorepo/8d2c5856-04ce-463d-ac70-ab3bc718187c/scratchpad/consolidation-wt` on branch `refactor/feature-first-consolidation`. All paths below are relative to the worktree root.
- **Git hooks do not fire in the worktree.** Before EVERY commit, run manually: `bun run lint && bun run typecheck && bun run test:unit` — all must exit 0.
- **Path alias:** `~/*` → `apps/extension/src/*`. Moved files keep working for alias imports; relative imports inside moved files must be rewritten (rule given per task).
- **Worker-context imports must reference module files directly** (e.g. `~/features/history/model/history-normalization`), never a `model/index.ts` barrel — barrels drag whole slices into the service-worker bundle.
- **No logic edits in the same commit as a file move.** Moves are `git mv` + import-specifier rewrites only.
- **Commit message trailer** on every commit: `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- **Known env gotchas:** D: drive runs near-full (`df -h /d` before installs); stale `*.tsbuildinfo` masks typecheck results (`rm -f tsconfig.app.tsbuildinfo packages/wallet-core/tsconfig.tsbuildinfo` after moves); `bun` cannot resolve `~/` aliases in bun-run scripts (irrelevant for Vite/Vitest).
- Direct Keeta SDK imports remain forbidden outside `lib/platform/**` and `background/**` (existing rules — do not weaken them).

---

### Task 0: Environment setup and baseline

**Files:** none created; worktree environment only.

- [ ] **Step 1: Verify worktree and branch**

```bash
cd "C:/Users/MOWREE~1.DES/AppData/Local/Temp/claude/D--keythings-monorepo/8d2c5856-04ce-463d-ac70-ab3bc718187c/scratchpad/consolidation-wt"
git status --short && git branch --show-current
```
Expected: empty status, `refactor/feature-first-consolidation`.

- [ ] **Step 2: Check disk space, then install dependencies**

```bash
df -h /c /d
bun install --frozen-lockfile
```
Expected: install completes with no errors. If C: is too tight for `node_modules`, STOP and coordinate with the maintainer instead of improvising (option: wait for the main checkout to free up after `feat/messaging-autosend-toggle` lands, then `git checkout refactor/feature-first-consolidation` there).

- [ ] **Step 3: Clear stale build info and establish a green baseline**

```bash
rm -f tsconfig.app.tsbuildinfo packages/wallet-core/tsconfig.tsbuildinfo
bun run lint && bun run typecheck && bun run test:unit
```
Expected: all exit 0 (baseline on branch tip 34e7f88). If the baseline is red, STOP — report, do not proceed.

---

### Task 1: Make `lib/token-service.ts` worker-safe (extract React hooks)

`background/wallet-provider-handler.ts:83` value-imports `processTokenMetadata` from `lib/token-service.ts`, which imports React (line 7) and `useKeeta` (line 6) — a transitive React leak into the service-worker bundle. The pure core stays as `token-service.ts`; the two React hooks move out. After this task, background's existing import is legal under Task 2's rules with **zero** background changes.

**Files:**
- Create: `apps/extension/src/lib/use-token-service.ts`
- Modify: `apps/extension/src/lib/token-service.ts` (remove lines 6–7 and the two hooks at lines 267–325)
- Modify: every file importing `useTokenService` or `useBaseTokenInfo` (list in Step 3)

**Interfaces:**
- Produces: `lib/use-token-service.ts` exporting `useTokenService()` and `useBaseTokenInfo()` with signatures identical to today's `lib/token-service.ts:270` and `:289`. `lib/token-service.ts` keeps exporting everything else unchanged (`processTokenMetadata`, `createDefaultTokenInfo`, `formatTokenAmount`, `buildTokenCacheKey`, `hydrateTokenInfoFromCache`, `persistTokenInfoToCache`, types `TokenFieldType`, `TokenInfo`, `ProcessedTokenData`, `TokenInfoMap`).

- [ ] **Step 1: Create `apps/extension/src/lib/use-token-service.ts`**

Move the section of `token-service.ts` from the comment `/** Hook for using token service in components */` (line 267) through end of file (line 325) verbatim into the new file, with this header:

```typescript
/**
 * React hooks for the token service. Split from token-service.ts so the
 * pure core stays importable from worker contexts (background/inpage).
 */
import { useKeeta } from './keeta-provider';
import { useEffect, useState } from 'react';
import { normalizeAccountPublicKey } from './public-key-utils';
import {
	buildTokenCacheKey,
	processTokenMetadata,
	type TokenFieldType
} from './token-service';
```

then the two hook bodies exactly as they exist today (`useTokenService`, `useBaseTokenInfo` — copy verbatim, no edits).

- [ ] **Step 2: Strip `token-service.ts`**

Delete lines 6–7 (`import { useKeeta } ...` and `import { useEffect, useState } from 'react';`) and the two hooks (line 267 comment through line 325). Keep line 8 but it is a type import already: `import type { TokenMetadata } from './keeta-provider';` — verify it says `import type`; it does.

- [ ] **Step 3: Repoint hook consumers**

```bash
grep -rlE "useTokenService|useBaseTokenInfo" apps/extension/src --include='*.ts*' | grep -v use-token-service
```
Expected files: `popup/BuyOnRamp.tsx`, `popup/BuilderPublishRequest.tsx`, `popup/CreateStorage.tsx`, `popup/CreateToken.tsx`, `popup/components/DistributeTokensPage.tsx`, `popup/Dashboard.tsx`, `popup/History.tsx`, `popup/SendFlow.tsx`, `popup/ReceiveFlow.tsx`, `popup/StorageRecentActivity.tsx`, `popup/TransactionRequest.tsx`, `lib/use-operation-fee.ts` (check), plus any others the grep finds. In each, split the import: hooks come from `~/lib/use-token-service` (or `./use-token-service` inside `lib/`), everything else stays on `~/lib/token-service`. Example (`popup/Dashboard.tsx:70`):

```typescript
// before
import { useTokenService, processTokenMetadata } from '~/lib/token-service';
// after
import { useTokenService } from '~/lib/use-token-service';
import { processTokenMetadata } from '~/lib/token-service';
```

- [ ] **Step 4: Verify token-service no longer touches React**

```bash
grep -nE "from 'react'|useKeeta" apps/extension/src/lib/token-service.ts
```
Expected: no output.

- [ ] **Step 5: Full verification**

```bash
bun run lint && bun run typecheck && bun run test:unit
```
Expected: all exit 0.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "refactor(extension): split React hooks out of token-service

token-service.ts becomes worker-safe; background's processTokenMetadata
import no longer drags React toward the service-worker bundle.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 2: ESLint boundary rules

**Files:**
- Modify: `config/eslint.config.mjs` (add constants near line 67 after `RESTRICTED_SDK_PATTERNS`; append four blocks before the closing `];` at line 540)

**Interfaces:**
- Produces: lint-enforced invariants that every later task must keep green.

- [ ] **Step 1: Add shared boundary constants** (after the `RESTRICTED_SDK_PATTERNS` definition, ~line 67):

```javascript
// ─────────────────────────────────────────────────────────────────────────────
// Architecture boundaries (feature-first consolidation).
// These use @typescript-eslint/no-restricted-imports so they COMPOSE with the
// core no-restricted-imports rules above instead of overriding them, and so
// type-only imports can stay legal via allowTypeImports.
// ─────────────────────────────────────────────────────────────────────────────

const POPUP_BAN_PATTERN = {
	group: ['~/popup/*', '~/popup/**', '**/popup/*', '**/popup/**'],
	message: 'Only popup code may import from popup/.'
};

const WIDGETS_BAN_PATTERN = {
	group: ['~/widgets/*', '~/widgets/**', '**/widgets/*', '**/widgets/**'],
	message: 'This layer must not import widgets/.'
};

const UI_KIT_BAN_PATTERN = {
	group: ['@keythings/extension-ui', '@keythings/extension-ui/**'],
	allowTypeImports: true,
	message: 'Worker contexts and model segments must not import the UI kit.'
};

// lib/ modules that import React. Hooks are covered by the use-* glob; the
// rest are enumerated. Re-run before editing this list:
//   grep -rl "from 'react'" apps/extension/src/lib --include='*.ts*'
const REACT_WORLD_LIB_BAN_PATTERN = {
	group: [
		'~/lib/use-*', '**/lib/use-*', './use-*',
		'~/lib/keeta-provider', '**/lib/keeta-provider', './keeta-provider',
		'~/lib/i18n', '**/lib/i18n',
		'~/lib/profile-cache', '**/lib/profile-cache',
		'~/lib/ui-security', '**/lib/ui-security',
		'~/lib/swap-hooks', '**/lib/swap-hooks'
	],
	allowTypeImports: true,
	message: 'This context must not (value-)import React-world lib modules.'
};

const REACT_BAN_PATHS = [
	{ name: 'react', allowTypeImports: true, message: 'This context must stay React-free.' },
	{ name: 'react-dom', allowTypeImports: true, message: 'This context must stay React-free.' }
];
```

- [ ] **Step 2: Append four boundary blocks** immediately before the final `];` of the exported array (after the last existing block, line ~539):

```javascript
	// ── Architecture boundaries (feature-first consolidation) ──────────────
	{
		// Worker-world execution contexts must stay DOM/React-free.
		// NOTE: core no-restricted-imports is intentionally OFF for background
		// (SDK freedom, block above); this TS-variant block adds only boundaries.
		files: [
			'apps/extension/src/background/**/*.{ts,tsx}',
			'apps/extension/src/content-scripts/**/*.{ts,tsx}',
			'apps/extension/src/inpage/**/*.{ts,tsx}'
		],
		rules: {
			'@typescript-eslint/no-restricted-imports': [
				'error',
				{
					paths: REACT_BAN_PATHS,
					patterns: [
						POPUP_BAN_PATTERN,
						WIDGETS_BAN_PATTERN,
						UI_KIT_BAN_PATTERN,
						REACT_WORLD_LIB_BAN_PATTERN
					]
				}
			]
		}
	},
	{
		// Layering: features never reach up into popup or widgets.
		files: ['apps/extension/src/features/**/*.{ts,tsx}'],
		rules: {
			'@typescript-eslint/no-restricted-imports': [
				'error',
				{ patterns: [POPUP_BAN_PATTERN, WIDGETS_BAN_PATTERN] }
			]
		}
	},
	{
		// Model purity: feature models and entities are context-agnostic.
		// Zustand vanilla stores ARE allowed (worker-safe); React is not.
		files: [
			'apps/extension/src/features/*/model/**/*.{ts,tsx}',
			'apps/extension/src/entities/**/*.{ts,tsx}'
		],
		rules: {
			'@typescript-eslint/no-restricted-imports': [
				'error',
				{
					paths: REACT_BAN_PATHS,
					patterns: [UI_KIT_BAN_PATTERN, REACT_WORLD_LIB_BAN_PATTERN]
				}
			]
		}
	},
	{
		// Nobody outside popup imports popup.
		files: [
			'apps/extension/src/lib/**/*.{ts,tsx}',
			'apps/extension/src/widgets/**/*.{ts,tsx}',
			'apps/extension/src/shared/**/*.{ts,tsx}',
			'apps/extension/src/entities/**/*.{ts,tsx}'
		],
		rules: {
			'@typescript-eslint/no-restricted-imports': [
				'error',
				{ patterns: [POPUP_BAN_PATTERN] }
			]
		}
	}
```

- [ ] **Step 3: Red test — prove the rules fire**

```bash
cat > apps/extension/src/features/send/model/__boundary_violation.ts <<'EOF'
import '~/popup/App';
import { useTokenService } from '~/lib/use-token-service';
export const x = useTokenService;
EOF
bun run lint 2>&1 | grep -c "no-restricted-imports"
```
Expected: count ≥ 2 (popup ban + React-world lib ban both fire). Then delete the probe:

```bash
rm apps/extension/src/features/send/model/__boundary_violation.ts
```

- [ ] **Step 4: Green run — fix any real violations the new rules surface**

```bash
bun run lint
```
Expected: exit 0. If real violations appear (e.g. a `lib/` file importing popup), fix each by repointing or moving the offending import — record what was found in the commit body. If a violation lands in `features/messaging/**`, that is the dead slice — execute Task 8 (delete it) first, then re-run. If a violation cannot be fixed mechanically, STOP and report rather than weakening a rule.

- [ ] **Step 5: Full verification**

```bash
bun run typecheck && bun run test:unit
```
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "build(lint): enforce feature-first architecture boundaries

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 3: Dedupe `contacts`

`lib/contacts.ts` (301 lines) and `features/contacts/model/contacts.ts` (261 lines) diverged (78 diff lines); both are live.

**Files:**
- Modify: `apps/extension/src/features/contacts/model/contacts.ts` (absorb any lib-only fixes)
- Modify: `apps/extension/src/popup/StorageWithdraw.tsx:17`, `apps/extension/src/lib/send-form-store.ts:14`
- Delete: `apps/extension/src/lib/contacts.ts`
- Modify: `config/eslint.config.mjs` (remove `apps/extension/src/lib/contacts.ts` from the per-file exemption list at ~line 384)

**Interfaces:**
- Produces: `~/features/contacts/model/contacts` is the sole contacts module; exports must be a superset of what `lib/contacts.ts` exported (verify `ContactRecord`, `getContacts` survive — both are consumed by the files above).

- [ ] **Step 1: Determine divergence direction**

```bash
SPLIT=$(git log --diff-filter=A --format=%H -- apps/extension/src/features/contacts/model/contacts.ts)
git log --oneline "$SPLIT"..HEAD -- apps/extension/src/lib/contacts.ts
git diff --no-index apps/extension/src/lib/contacts.ts apps/extension/src/features/contacts/model/contacts.ts
```
Decision rule: any commit in the first log other than `3666da1` (lint chore) is a lib-only fix — port that hunk into the features copy, preserving the features copy's structure. If only `3666da1` appears, review the diff hunks anyway: hunks that exist only in the lib copy and are substantive (not lint formatting) get ported; hunks only in the features copy are newer work and stay.

- [ ] **Step 2: Repoint the two lib-copy importers**

`popup/StorageWithdraw.tsx:17`:
```typescript
// before
import { getContacts, type ContactRecord } from '../lib/contacts';
// after
import { getContacts, type ContactRecord } from '~/features/contacts/model/contacts';
```
`lib/send-form-store.ts:14`:
```typescript
// before
import type { ContactRecord } from '~/lib/contacts';
// after
import type { ContactRecord } from '~/features/contacts/model/contacts';
```

- [ ] **Step 3: Confirm zero remaining importers, then delete**

```bash
grep -rnE "from ['\"][^'\"]*(lib/contacts|\./contacts)['\"]" apps/extension/src | grep -v features/contacts
```
Expected: no output (a `./contacts` hit inside `lib/` would be a missed importer — repoint it first).

```bash
git rm apps/extension/src/lib/contacts.ts
```
Also remove the line `'apps/extension/src/lib/contacts.ts',` from the exemption block in `config/eslint.config.mjs` (~line 384).

- [ ] **Step 4: Verify and commit**

```bash
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "refactor(extension): dedupe contacts into features/contacts/model

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 4: Dedupe `history-normalization`

The highest-value fix: `background/service-worker.ts:71` runs the stale `lib/` copy (1206 lines) while popup runs `features/history/model/history-normalization.ts` (1334 lines).

**Files:**
- Modify: `apps/extension/src/features/history/model/history-normalization.ts` (absorb lib-only fixes, if any)
- Modify: `apps/extension/src/background/service-worker.ts:71`, `apps/extension/src/popup/StorageRecentActivity.tsx:31`
- Delete: `apps/extension/src/lib/history-normalization.ts`
- Modify: `config/eslint.config.mjs` (remove `apps/extension/src/lib/history-normalization.ts` from the ~line 384 exemption list)

**Interfaces:**
- Consumes: nothing from other tasks (independent of Task 3).
- Produces: `~/features/history/model/history-normalization` is the sole module. Verify it exports `resolveOperationType` (used by service-worker) — if the features copy renamed or dropped it, port the export, do not re-add logic to lib.

- [ ] **Step 1: Determine divergence direction**

Same procedure as Task 3 Step 1 with paths swapped in. Known from spec research: features copy created 2026-01-15 (`e42af22`), lib copy's last substantive change 2025-12-31 — expect no port needed beyond verification.

- [ ] **Step 2: Repoint the two lib-copy importers**

`background/service-worker.ts:71` (worker context — direct file path, never the barrel):
```typescript
// before
import { resolveOperationType } from '../lib/history-normalization';
// after
import { resolveOperationType } from '~/features/history/model/history-normalization';
```
`popup/StorageRecentActivity.tsx:31` — same specifier change (`'../lib/history-normalization'` → `'~/features/history/model/history-normalization'`), keeping its multi-name import list intact.

- [ ] **Step 3: Confirm zero remaining importers, then delete**

```bash
grep -rnE "from ['\"][^'\"]*(lib/history-normalization|\./history-normalization)['\"]" apps/extension/src | grep -v features/history
```
Expected: no output.

```bash
git rm apps/extension/src/lib/history-normalization.ts
```
Remove its entry from the ~line 384 exemption list in `config/eslint.config.mjs`.

- [ ] **Step 4: Verify and commit**

```bash
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "fix(extension): background now uses the canonical history normalization

Dedupes lib/history-normalization into features/history/model. The service
worker had been running a copy frozen at 2025-12-31; popup and background
now share one module. Behavior change: background-synced history picks up
all post-January normalization fixes.

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 5: Dedupe `storage-access-control`

**Files:**
- Modify: `apps/extension/src/features/storage/model/storage-access-control.ts` (absorb lib-only fixes, if any)
- Modify: `apps/extension/src/popup/StoragePermissions.tsx:11`
- Delete: `apps/extension/src/lib/storage-access-control.ts`

- [ ] **Step 1: Divergence check** — same procedure as Task 3 Step 1 (lib 148 lines vs features 105; 63 diff lines).

- [ ] **Step 2: Repoint** `popup/StoragePermissions.tsx:11`:
```typescript
// before
import { setStorageAccess } from '../lib/storage-access-control';
// after
import { setStorageAccess } from '~/features/storage/model/storage-access-control';
```

- [ ] **Step 3: Confirm zero remaining importers, then delete**

```bash
grep -rnE "from ['\"][^'\"]*(lib/storage-access-control|\./storage-access-control)['\"]" apps/extension/src | grep -v features/storage
git rm apps/extension/src/lib/storage-access-control.ts
```

- [ ] **Step 4: Verify and commit**

```bash
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "refactor(extension): dedupe storage-access-control into features/storage/model

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 6: Dedupe `optimistic-history`

**Files:**
- Modify: `apps/extension/src/features/history/model/optimistic-history.ts` (absorb lib-only fixes, if any)
- Modify: `apps/extension/src/popup/CreateToken.tsx:14`, `apps/extension/src/popup/SendFlow.tsx:39`
- Delete: `apps/extension/src/lib/optimistic-history.ts`

- [ ] **Step 1: Divergence check** — same procedure as Task 3 Step 1 (lib 58 lines vs features 38; 34 diff lines). Verify the features copy exports `createOptimisticHistoryEntry` and `OPERATION_TYPES` (both consumed below); port if missing.

- [ ] **Step 2: Repoint both importers** — in `popup/CreateToken.tsx:14` and `popup/SendFlow.tsx:39` change `"~/lib/optimistic-history"` → `"~/features/history/model/optimistic-history"` (keep each file's quote style).

- [ ] **Step 3: Confirm zero remaining importers, then delete**

```bash
grep -rnE "from ['\"][^'\"]*(lib/optimistic-history|\./optimistic-history)['\"]" apps/extension/src | grep -v features/history
git rm apps/extension/src/lib/optimistic-history.ts
```

- [ ] **Step 4: Verify and commit**

```bash
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "refactor(extension): dedupe optimistic-history into features/history/model

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 7: Remove the `storage-creation` shim

`lib/storage-creation.ts` is a documented legacy wrapper delegating to `features/storage/model/storage-creation` — no reconciliation needed, but the shim's API differs (params object vs positional args), so repointing requires call-site edits.

**Files:**
- Modify: `apps/extension/src/popup/App.tsx:9`, `apps/extension/src/popup/CreateStorage.tsx:9`
- Delete: `apps/extension/src/lib/storage-creation.ts`

- [ ] **Step 1: Read both modules and map the API**

Read `lib/storage-creation.ts` (72 lines max) and `features/storage/model/storage-creation.ts`. The shim signature is `createStorageAccount(params: { client, name, description, metadata, permissions })`; the core is `createStorageAccountCore(client, { name, description, metadata, permissions })`. Update the two popup call sites to the core signature directly (import `createStorageAccount`/`estimateStorageCreationFee` from `~/features/storage/model/storage-creation`; adjust arguments — the diff at each call site is mechanical: pull `client` out of the object into the first positional argument, and rename `estimateCreateStorageFee` to the core's exported name if it differs).

- [ ] **Step 2: Confirm zero remaining importers, then delete**

```bash
grep -rnE "from ['\"][^'\"]*(lib/storage-creation|\./storage-creation)['\"]" apps/extension/src | grep -v features/storage
git rm apps/extension/src/lib/storage-creation.ts
```

- [ ] **Step 3: Verify and commit**

```bash
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "refactor(extension): drop the storage-creation legacy shim

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 8: Delete the dead `features/messaging` slice

`features/messaging/model/messaging-service.ts` is a stale January copy of `lib/messaging-service.ts` (which received the 2026-07-31 "chat history readable" fix). Nothing imports `features/messaging` — it is dead code and would shadow the real move in Task 13.

**Files:**
- Delete: `apps/extension/src/features/messaging/model/messaging-service.ts`, `apps/extension/src/features/messaging/model/index.ts` (the whole `features/messaging` directory)

- [ ] **Step 1: Prove it is dead**

```bash
grep -rn "features/messaging" apps/extension/src --include='*.ts*'
```
Expected: matches only inside `apps/extension/src/features/messaging/` itself. If any outside importer exists, STOP — the spec's premise is wrong; report instead of deleting.

- [ ] **Step 2: Delete, verify, commit**

```bash
git rm -r apps/extension/src/features/messaging
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "chore(extension): remove dead features/messaging slice (stale January copy)

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 9: Move `history-types` + `history-unseen` → `features/history/model`

**Files:**
- Move: `apps/extension/src/lib/history-types.ts` → `apps/extension/src/features/history/model/history-types.ts`
- Move: `apps/extension/src/lib/history-unseen.ts` → `apps/extension/src/features/history/model/history-unseen.ts`
- Modify: all importers (Step 2) and relative imports inside the moved files (Step 3)

**Interfaces:**
- Produces: `~/features/history/model/history-types`, `~/features/history/model/history-unseen` — exports unchanged.

- [ ] **Step 1: Move**

```bash
git mv apps/extension/src/lib/history-types.ts apps/extension/src/features/history/model/history-types.ts
git mv apps/extension/src/lib/history-unseen.ts apps/extension/src/features/history/model/history-unseen.ts
```

- [ ] **Step 2: Repoint importers**

```bash
grep -rlE "from ['\"][^'\"]*(lib/history-types|lib/history-unseen|\./history-types|\./history-unseen)['\"]" apps/extension/src
```
For every hit (known: `background/service-worker.ts` lines 70 and 73, `popup/History.tsx`, `features/history/model/history-normalization.ts`, `lib/use-history-timeline.ts`, `lib/use-history-unseen.ts` — trust the grep over this list), rewrite the specifier to `~/features/history/model/history-types` / `~/features/history/model/history-unseen`. Files already inside `features/history/model/` use `./history-types` / `./history-unseen`.

- [ ] **Step 3: Fix relative imports inside the moved files**

Open both moved files; any `./x` or `../x` import that pointed at a `lib/` sibling becomes `~/lib/x` (e.g. `./db` → `~/lib/db`). Imports of other `features/history/model` files become `./x`.

- [ ] **Step 4: Verify and commit**

```bash
rm -f tsconfig.app.tsbuildinfo
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "refactor(extension): move history-types and history-unseen into features/history/model

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 10: Move `send-form-store` → `features/send/model`

**Files:**
- Move: `apps/extension/src/lib/send-form-store.ts` → `apps/extension/src/features/send/model/send-form-store.ts`
- Modify: importers + internal relative imports

- [ ] **Step 1: Move**

```bash
git mv apps/extension/src/lib/send-form-store.ts apps/extension/src/features/send/model/send-form-store.ts
```

- [ ] **Step 2: Repoint importers**

```bash
grep -rlE "from ['\"][^'\"]*(lib/send-form-store|\./send-form-store)['\"]" apps/extension/src
```
Rewrite every hit to `~/features/send/model/send-form-store`.

- [ ] **Step 3: Fix internal imports** — in the moved file, `~/lib/*` imports stay; `./x` lib-sibling imports become `~/lib/x`; its `~/features/contacts/model/contacts` import (set in Task 3) stays. Zustand usage is legal in model (Task 2 rules).

- [ ] **Step 4: Verify and commit**

```bash
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "refactor(extension): move send-form-store into features/send/model

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 11: Move token domain modules → `features/tokens/model`

`token-service.ts` **stays in `lib/`** — after Task 1 it is a worker-safe cross-feature utility consumed by history, send, swap, and background; the criterion "cross-feature utilities stay in lib" applies.

**Files:**
- Move (each `apps/extension/src/lib/X.ts` → `apps/extension/src/features/tokens/model/X.ts`): `token-access-control.ts`, `token-creation.ts`, `token-permissions.ts`, `token-supply.ts`, `token-snapshot-key.ts`, `token-metadata.ts`, `create-token-form-store.ts`, `list-created-tokens.ts`
- Modify: importers + internal relative imports

- [ ] **Step 1: Pre-check `token-creation.ts` for React** (the react-file sweep flagged only an import *of* a moving module, but confirm):

```bash
grep -n "from 'react'" apps/extension/src/lib/token-creation.ts
```
Expected: no output. If React appears, leave that file in `lib/` and note it in the commit body (model purity would fail otherwise).

- [ ] **Step 2: Move all eight**

```bash
cd apps/extension/src
for f in token-access-control token-creation token-permissions token-supply token-snapshot-key token-metadata create-token-form-store list-created-tokens; do
  git mv lib/$f.ts features/tokens/model/$f.ts
done
cd - >/dev/null
```

- [ ] **Step 3: Repoint importers**

```bash
grep -rnE "from ['\"][^'\"]*(lib/|\./)(token-access-control|token-creation|token-permissions|token-supply|token-snapshot-key|token-metadata|create-token-form-store|list-created-tokens)['\"]" apps/extension/src
```
Rewrite each hit to `~/features/tokens/model/<name>`; hits inside `features/tokens/model/` itself become `./<name>`.

- [ ] **Step 4: Fix internal imports in the moved files** — same rule as Task 9 Step 3 (lib siblings → `~/lib/x`; moved siblings → `./x`; e.g. `token-metadata.ts` imports `./token-permissions` and `./token-access-control`, which both moved with it — keep `./`; its `./secure-logger` becomes `~/lib/secure-logger`).

- [ ] **Step 5: Verify and commit**

```bash
rm -f tsconfig.app.tsbuildinfo
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "refactor(extension): move token domain modules into features/tokens/model

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 12: Move swap modules → `features/swap/model`

`swap-hooks.ts` **stays in `lib/`** (React-world).

**Files:**
- Move: `apps/extension/src/lib/swap-form-store.ts` → `apps/extension/src/features/swap/model/swap-form-store.ts`; `apps/extension/src/lib/swap-utils.ts` → `apps/extension/src/features/swap/model/swap-utils.ts`
- Modify: importers + internal relative imports

- [ ] **Step 1: Move**

```bash
git mv apps/extension/src/lib/swap-form-store.ts apps/extension/src/features/swap/model/swap-form-store.ts
git mv apps/extension/src/lib/swap-utils.ts apps/extension/src/features/swap/model/swap-utils.ts
```

- [ ] **Step 2: Repoint importers**

```bash
grep -rnE "from ['\"][^'\"]*(lib/|\./)(swap-form-store|swap-utils)['\"]" apps/extension/src
```
Rewrite hits to `~/features/swap/model/<name>` (or `./<name>` within the slice; `features/swap/model/swap-form-state.ts` already lives there).

- [ ] **Step 3: Fix internal imports** — same rule as Task 9 Step 3.

- [ ] **Step 4: Verify and commit**

```bash
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "refactor(extension): move swap-form-store and swap-utils into features/swap/model

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 13: Move the messaging family → `features/messaging/model`

**GATE:** Before starting, check whether `feat/messaging-autosend-toggle` has merged:

```bash
git fetch origin && git branch -r --contains feat/messaging-autosend-toggle 2>/dev/null; git log origin/main --oneline -5
```

If the autosend branch is still unmerged/in-flight, **pause this task** (do the later tasks first, or stop and ask the maintainer) — moving these files while that branch edits them guarantees conflicts. If it merged, **rebase this branch onto `origin/main` first** and rerun the Task 0 baseline before proceeding.

**Files:**
- Move (each `apps/extension/src/lib/X.ts` → `apps/extension/src/features/messaging/model/X.ts`): `messaging-cache.ts`, `messaging-cache-crypto.ts`, `messaging-cache-effect.ts`, `messaging-crypto.ts`, `messaging-runtime.ts`, `messaging-service.ts`, `messaging-service-effect.ts`, `messaging-service-snippet.ts`, `message-validation-effect.ts`
- Modify: importers (background: `background-sync.ts`, `messaging-controller.ts`, `rpc-router.ts`, `service-worker.ts`; popup: `Conversation.tsx`, `Messages.tsx`; lib: `p2p-memo.ts`, `keeta-provider.tsx` — trust the grep) + internal relative imports
- Modify: `config/eslint.config.mjs` — in the block at ~line 402, replace `'apps/extension/src/lib/messaging-cache-effect.ts'` and `'apps/extension/src/lib/messaging-service-effect.ts'` with nothing (the `apps/extension/src/features/**` glob already in that block's files list covers the new locations)

- [ ] **Step 1: Move all nine**

```bash
cd apps/extension/src
mkdir -p features/messaging/model
for f in messaging-cache messaging-cache-crypto messaging-cache-effect messaging-crypto messaging-runtime messaging-service messaging-service-effect messaging-service-snippet message-validation-effect; do
  git mv lib/$f.ts features/messaging/model/$f.ts
done
cd - >/dev/null
```

- [ ] **Step 2: Repoint importers**

```bash
grep -rnE "from ['\"][^'\"]*(lib/|\./)(messaging-cache|messaging-cache-crypto|messaging-cache-effect|messaging-crypto|messaging-runtime|messaging-service|messaging-service-effect|messaging-service-snippet|message-validation-effect)['\"]" apps/extension/src
```
Rewrite every hit outside the slice to `~/features/messaging/model/<name>` (worker files import the exact module file — no barrel is created); hits between moved siblings stay `./<name>`.

- [ ] **Step 3: Fix internal imports in the moved files** — same rule as Task 9 Step 3 (`./db` → `~/lib/db`, `./public-key-utils` → `~/lib/public-key-utils`, etc.; moved siblings keep `./`).

- [ ] **Step 4: Update the ESLint per-file paths** as listed under **Files**.

- [ ] **Step 5: Verify and commit**

```bash
rm -f tsconfig.app.tsbuildinfo
bun run lint && bun run typecheck && bun run test:unit && bun run test:integration
git add -A && git commit -m "refactor(extension): move the messaging family into features/messaging/model

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```
(Integration tests included here because messaging crosses the background/popup boundary.)

---

### Task 14: Hygiene audit

**Files:**
- Modify: `config/eslint.config.mjs`, `package.json` (only if a stale script is found), plus whatever the sweeps surface
- Delete: `tests/validation/check-bundle-size.js` (pending Step 3 confirmation), zero-importer `lib/` modules (pending Step 2)

- [ ] **Step 1: Deleted-artifact reference sweep**

```bash
grep -rniE "offscreen|asn1-napi-rs|apps/mobile|mobile-ui" --include='*.{ts,tsx,js,mjs,cjs,json,md}' . --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=.git | grep -viE "CHANGELOG|docs/superpowers"
```
For each hit, delete the stale reference. Known hits to expect: `apps/extension/src/offscreen/**` in `config/eslint.config.mjs` (~line 266) — remove that files entry. Judgment rule: mentions in historical release notes stay; mentions in living config/docs/code go.

- [ ] **Step 2: Zero-importer sweep of `lib/`**

```bash
cd apps/extension/src
for f in lib/*.ts; do
  base=$(basename "$f" .ts)
  count=$(grep -rlE "from ['\"][^'\"]*/(${base})['\"]" . --include='*.ts*' | grep -v "^\./$f" | wc -l)
  [ "$count" -eq 0 ] && echo "DEAD? $f"
done
cd - >/dev/null
```
For each `DEAD?` candidate: check for dynamic imports (`grep -rn "import(.*${base}"`), entry-point usage (vite config, manifest), and test-only usage before deleting. Delete true dead files with `git rm`; list every deletion in the commit body. If unsure about a file, leave it and note it.

- [ ] **Step 3: ESLint config self-cleanup** — in `config/eslint.config.mjs`:
  - The Effect-TS unsafe-rules block for `apps/extension/src/**/*.{ts,tsx}` appears at ~lines 286 and 364 (identical) — delete one.
  - The `features/history/model/optimistic-history.ts` consistent-type-assertions block appears at ~lines 299, 358, and 377 — keep one.
  - Re-verify every remaining per-file path in the config exists on disk:
    ```bash
    grep -oE "'(apps|packages|tests|tools)/[^']+'" config/eslint.config.mjs | tr -d "'" | sort -u | while read p; do ls "$p" >/dev/null 2>&1 || echo "STALE: $p"; done
    ```
    Fix every `STALE:` line (moved files → new path; deleted files → remove entry). Glob entries (containing `*`) will print as STALE — verify those by eye instead.

- [ ] **Step 4: `package.json` scripts sweep** — for each script in the root `package.json`, confirm its target file/binary exists. Specifically check `tests/validation/check-bundle-size.js`: the bundle budget was deliberately removed (maintainer decision); if no script references the file, `git rm` it and its ESLint config entry (~line 513).

- [ ] **Step 5: Verify and commit**

```bash
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "chore: hygiene audit — drop stale references, dead modules, duplicate lint blocks

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 15: README and docs pass

**Files:**
- Modify: `README.md` (architecture section + full-file accuracy pass), `CONTRIBUTING.md` / `SECURITY.md` (only if stale references found)

- [ ] **Step 1: Replace README.md lines 112–129 (the "Extension layout" subsection)** with:

```markdown
### Extension layout

The extension uses a feature-first structure: domain logic lives in `features/*/model`
(context-agnostic — imported by both the popup and the background service worker),
infrastructure lives in `lib/`, and UI lives in `popup/`. Import boundaries are
enforced by ESLint (`config/eslint.config.mjs`): nothing outside `popup/` may import
it, worker contexts (`background/`, `content-scripts/`, `inpage/`) must stay
React-free, and feature models may not depend on UI code.

```
apps/extension/src/
├── background/         # MV3 service worker: keyring access, signing, dApp RPC, session control
├── content-scripts/    # Isolated-world bridge that injects the provider
├── inpage/             # The window.keeta provider (main world)
├── popup/              # Wallet UI (also serves the side panel)
├── lib/                # Infrastructure: crypto, storage, session, SDK wrappers, React hooks
├── entities/           # Domain schemas (wallet, session, token, network, ...)
├── features/           # Feature domain logic (contacts, history, messaging, send, storage, swap, tokens)
├── widgets/            # Reusable UI compositions
└── shared/             # Utilities and re-exports from @keythings/extension-ui
```
```

(Keep the `Path alias` line that follows.)

- [ ] **Step 2: Full-file accuracy pass** — check every README claim against the tree: each script in the commands table exists in `package.json`; the tech-stack list matches actual dependencies; every relative link resolves (`grep -oE '\]\(\./[^)]+\)' README.md` and `ls` each target); the security/known-limitations claims still hold. Fix what's wrong; do not restyle what's right. Repeat the link check for `CONTRIBUTING.md` and `SECURITY.md`.

- [ ] **Step 3: Verify and commit**

```bash
bun run lint && bun run typecheck && bun run test:unit
git add -A && git commit -m "docs: describe the settled feature-first architecture and refresh README claims

Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>"
```

---

### Task 16: Final verification, rebase, PR

- [ ] **Step 1: Full suite + build**

```bash
rm -f tsconfig.app.tsbuildinfo packages/wallet-core/tsconfig.tsbuildinfo
bun run check && bun run test && bun run build
```
Expected: all exit 0 and `apps/extension/dist/` is produced. If `bun run check` is not lint+typecheck, run them individually.

- [ ] **Step 2: Success-criteria audit** (from the spec):

```bash
# no dual-sourced modules remain
for f in contacts history-normalization storage-access-control optimistic-history storage-creation messaging-service; do
  find apps/extension/src/lib apps/extension/src/features -name "$f.ts" | wc -l | grep -q '^1$' || echo "DUPE: $f"
done
# boundary rules fire (re-run the Task 2 Step 3 red probe, then delete it)
# no stale artifact references
grep -rniE "offscreen|asn1-napi-rs|mobile-ui" --include='*.{ts,tsx,mjs,json}' apps config tests tools | grep -v node_modules
```
Expected: no `DUPE:` lines, probe fails lint, final grep empty.

- [ ] **Step 3: Rebase onto main** — only if `fix/land-orphaned-messaging-fixes` has merged (its two commits are ancestors of this branch as pre-cherry-pick originals; rebase drops the duplicated patches automatically):

```bash
git fetch origin && git rebase origin/main
bun run check && bun run test:unit
```
If it has not merged, stop here and hand the branch to the maintainer with that dependency noted.

- [ ] **Step 4: Push and open the PR**

```bash
git push -u origin refactor/feature-first-consolidation
gh pr create --title "refactor: settle the feature-first architecture and dedupe lib/features modules" --body "$(cat <<'EOF'
## Summary
- Dedupes six diverged lib/features module pairs — background and popup now share one history-normalization (the service worker had been running a copy frozen at 2025-12-31)
- Moves feature domain logic (messaging, history, send, swap, tokens) into features/*/model; infrastructure stays in lib/
- Enforces architecture boundaries via @typescript-eslint/no-restricted-imports (popup isolation, React-free worker contexts, model purity)
- Hygiene: removes dead modules, stale offscreen/bundle-size references, duplicated ESLint blocks
- README now describes the settled feature-first architecture

## Behavior changes
- Background-synced history picks up all post-January normalization fixes (dedupe of history-normalization)

## Test plan
- bun run check, full test suite, and extension build green (see task commits)
- Boundary-rule red-probe verified each invariant fires

Spec: docs/superpowers/specs/2026-07-31-feature-first-consolidation-design.md

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

---

## Self-review notes (kept for the executor)

- **Spec coverage:** Section 1 → Tasks 1–2; Section 2 dedupe → Tasks 3–8 (six pairs — the spec's table lists five; `messaging-service` was discovered during planning: its **lib copy is canonical** and its features copy is dead, handled by Task 8); Section 2 migration → Tasks 9–13; Section 3 → Task 14; Section 4 → Tasks 15–16.
- **Deliberate deviations from the spec, with reasons:** (1) Task 1 extracts the React hooks from `token-service.ts` instead of moving `processTokenMetadata` out — same invariant satisfied, ~15 fewer files touched, and background needs no repoint; consequently `token-service` is NOT on the React-world ban list and `TokenMetadata` stays in `keeta-provider` as a type-only import. (2) `token-service.ts` stays in `lib/` as a cross-feature utility. (3) `swap-hooks.ts` stays in `lib/` (React-world).
- **Type consistency:** the only signature change in the whole plan is Task 7 (shim removal, positional-args call sites); every move task is specifier-rewrites only.
