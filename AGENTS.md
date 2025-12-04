# AGENTS Instructions

Welcome to the Keythings Wallet monorepo. Follow these rules whenever you modify code.

## 🎯 GOLDEN RULES - READ FIRST

These rules apply to EVERY code change. AI agents must memorize and follow these without exception.

1. **RULE: Build Command** → Follow the Commands After Every Change; run the build step only once after implementation (not multiple times).
2. **RULE: Linting** → Fix linting errors immediately (zero tolerance policy)
3. **RULE: Zod Validation** → Use Zod for ALL input validation (not try/catch)
4. **RULE: IndexedDB Caching** → Use IndexedDB for persistent caching in browser extension
5. **RULE: Security** → Never log secrets, always validate external data

---

## 🔍 Quick Reference

**Need to build?** → Follow the Commands After Every Change and ensure the build step passes.  
**Have linting errors?** → Stop and fix immediately before continuing.  
**Need to validate data?** → Use Zod schemas (not try/catch)  
**Need to cache data?** → Use IndexedDB via service worker  
**Have build errors?** → Fix them, then rerun the build step once.  
**Changing security-critical code?** → Review security checklist at bottom

## Tooling & Enforcement

- **ESLint and TypeScript enforce many of these rules automatically.** Treat `bun run lint` and `bun run typecheck` (see **Section 2 – Commands After Every Change**) as the source of truth for code issues.
- **AGENTS.md defines the policy.** If ESLint flags something, fix the code or configuration so it aligns with these rules rather than working around the lints.
- **Do not bypass tooling.** Never silence ESLint or TypeScript errors; update the implementation to satisfy both the tooling and AGENTS.md.

## UI & Design System

- **Use shared primitives** from `src/components/ui` (e.g. `Button`, `Input`, `Modal`, `Drawer`, `Banner`) instead of ad-hoc HTML + Tailwind.
- **Tailwind is for layout and composition only** (flex, grid, spacing, alignment). Do not override `keeta-*` component colors, radii, or shadows with raw `bg-*` / `text-*` / `border-*` utilities.
- **Accessibility comes from primitives**: rely on built-in ARIA wiring for inputs, checkboxes, radios, modals, drawers, and tabs.
- For full rules and examples, see **`docs/ui-design-system.md`**.

## KeetaNet SDK Nomenclature

- **Canonical package**: Always use `@keetanetwork/keetanet-client` as the KeetaNet Client SDK package.
- **Library naming in prose**:
  - Use "KeetaNet Client SDK" on first mention, then "KeetaNet SDK".
  - Avoid inventing alternate names such as "Keeta client shim", "keetaclient", or "Keeta JS SDK".
- **Environment-specific builds**:
  - `client/index.js` → refer to as the "KeetaNet SDK Node build".
  - `client/index-browser.js` → refer to as the "KeetaNet SDK browser build".
  - Do **not** call these "shims"; they are both official SDK builds.
- **Code imports and aliases**:
  - Prefer `import * as KeetaNet from '@keetanetwork/keetanet-client';`
  - Prefer `import type { UserClient } from '@keetanetwork/keetanet-client';`
  - If you need a namespace alias, use `KeetaNet` (not `KeetaSdk`, `keetaclient`, etc.).
- **Field and type naming**:
  - Match SDK field names exactly (e.g. `decimalPlaces`, `ticker`).
  - When exposing higher-level helpers or types, keep SDK types visible in the surface API (e.g. `UserClient`, `TokenAddress`).

## Anchor Nomenclature 

- **Canonical package**: Always use `@keetanetwork/anchor` for Anchor services.
- **Library naming in prose**:
  - Use "Anchor" or "Anchor services" (e.g. "Anchor FX", "Anchor Asset Movement", "Anchor KYC").
  - Avoid inventing alternate names such as "Anchor JS SDK", "Anchor shim", or similar.
- **Code imports and aliases**:
  - Prefer `import { FX, lib as AnchorLib } from '@keetanetwork/anchor';` for FX and resolver utilities.
  - Prefer `import { AssetMovement } from '@keetanetwork/anchor';` for cross-network asset movement.
  - Prefer `import { KYC } from '@keetanetwork/anchor';` for KYC-related flows.
  - For low-level types, import from `@keetanetwork/anchor/services/asset-movement/common.js` (e.g. `MovableAsset`, `AssetLocationLike`, `KeetaAssetMovementAnchorInitiateTransferRequest`).
- **Message and event naming**:
  - Keep existing message types like `ANCHOR_FX_SWAP_STATUS` and `ANCHOR_TRACK_OUTBOUND_TRANSFER` unchanged; these are part of the extension protocol.
- **Field and type naming**:
  - Match Anchor-exported type and field names exactly (e.g. `AssetMovement`, `MovableAsset`, `AssetLocationLike`).
  - When wrapping Anchor APIs, surface Anchor types where practical so downstream code can trace behavior back to the official Anchor package.

---

## 🔍 INPUT VALIDATION & ERROR HANDLING

**MANDATORY**: All input validation and data parsing must use **Zod** schemas. Try/catch blocks are only for truly exceptional I/O or runtime failures.

### Where to Use Zod

Always validate with Zod for:

- API responses (wallet providers, Anchor, third‑party APIs)
- User input
- Environment variables and configuration
- Third‑party / untrusted data
- Function parameters and options
- Messages between extension contexts (content scripts, background, inpage)

### Allowed Try/Catch

Use `try/catch` **only** for:

- Network/fetch requests that may fail
- File system or storage operations
- Chrome extension APIs (`chrome.storage`, `chrome.runtime`, etc.)
- Truly unexpected runtime errors

After a successful `try`, always validate returned data with Zod.

### JSON Parsing

- ESLint **already forbids** direct `JSON.parse()` in application code via `no-restricted-syntax`.
- Use `safeParseJson` / `safeParseJsonSimple` from `~/lib/safe-json` together with Zod schemas instead of calling `JSON.parse` directly.

### Example Pattern (Correct)

```typescript
import { z } from 'zod';

const WalletResponseSchema = z.object({
  accounts: z.array(z.string()),
  balance: z.string(),
  network: z.object({
    name: z.string(),
    chainId: z.string(),
  }),
});

const result = WalletResponseSchema.safeParse(data);

if (!result.success) {
  console.error('Invalid wallet response:', result.error);
  return null;
}

const { accounts, balance, network } = result.data;
```

Apply this pattern to token metadata, transaction inputs, token lists, messages, environment variables, and any other untrusted data.

### Prohibited Patterns

- ❌ Using `try/catch` as a substitute for validation instead of Zod.
- ❌ Accessing nested fields on unknown data without validating first.
- ❌ Ignoring the result of `.safeParse()` or continuing when `success === false`.
- ❌ Silently suppressing validation or TypeScript errors instead of fixing them.

### ESLint & Migration Guidance

- ESLint already bans direct `JSON.parse()` calls (see `eslint.config.mjs`), and its rule message points to this document. Always route JSON parsing through `safeParseJson` / `safeParseJsonSimple` with Zod schemas.
- When refactoring existing code:
  - Identify `try/catch` blocks used for validation.
  - Introduce Zod schemas and replace those blocks with `.safeParse()`.
  - Handle validation failures explicitly (return fallback, surface user‑friendly errors, etc.).
  - Update TypeScript types to align with Zod schemas.
  - Remove now‑unnecessary validation `try/catch` blocks.

---

Run the following before committing changes:

## 1. MANDATORY: Think Before You Code
**BEFORE starting any task, take a moment to plan:**

- **Analyze the requirement** and understand what needs to be built
- **Consider the context** and how it fits into the wallet ecosystem
- **Identify potential challenges** and technical considerations
- **Plan the approach** before diving into implementation

---

## 2. Commands After Every Change

Run the following commands **at the end of any change** (once you believe the implementation is ready):

```bash
bun run lint
bun run typecheck
bun run build
```

**🚨 Build Command Rules:**
- **MANDATORY**: Run the build step (`bun run build`) **EXACTLY ONCE** per change.
- **ONLY RERUN** if the first run failed with errors that you then fixed.
- **NEVER RUN** multiple times "just to be sure" or for verification.
- **NEVER RUN** after every small change – wait until implementation is complete.
- All commands must finish with no errors or warnings before proceeding.

---

## 2.1. MANDATORY: Linting & Warning Policy

**🚨 ZERO TOLERANCE POLICY**

- All warnings and linting issues must be fixed **immediately** when detected.
- Never continue coding or commit with any warnings, linting errors, TypeScript errors, or build failures.

### Commands

See **Section 2 – Commands After Every Change** for the exact commands to run at the end of a change.

### Workflow (Every Change)

1. Make code changes.
2. Run the commands in **Section 2 – Commands After Every Change**.
3. Fix **all** warnings, errors, and failures.
4. Re-run linting and typechecking until clean.
5. Only re-run the build step if you fixed a build error.

### Immediate Action Triggers

- Any lint warning or ESLint error → stop and fix immediately.
- Any TypeScript error → stop and fix immediately.
- Any build failure → stop and fix immediately.
- Any security warning or vulnerability alert → stop and fix immediately.

### Prohibited Patterns & Workflows

- ❌ **NEVER** use `// eslint-disable` or similar comments to hide issues.
- ❌ **NEVER** ignore TypeScript errors with `// @ts-ignore`.
- ❌ **NEVER** leave unused imports, variables, or dead code.
- ❌ **NEVER** continue coding or commit with warnings or linting errors.

### Quality Gate Requirements

- **Zero warnings** and **zero errors** before any commit.
- **Clean build output** with no compilation warnings or errors.
- **All tests pass** after fixes.
- **No new high-severity vulnerabilities** introduced.

---

## 3. Review Workflow
After running the commands, the AI assistant will perform a manual code review. The review should:

- Inspect `git diff` for your changes.
- Check security: no secret exposure, safe key handling, no sensitive logging.
- Verify architecture: maintain module boundaries and avoid circular dependencies.
- Evaluate code quality: strong typing (no `any`), handled promises, functional React components, and proper i18n usage.
- Report findings by priority:
  - 🚨 Critical Issues – must be fixed immediately
  - ⚠️ Warnings – address before merge
  - 💡 Suggestions – optional improvements

---

## 4. MANDATORY: Keeta Alignment Verification
**BEFORE finalizing any changes, verify alignment with Keeta standards using MCP:**

**Required Alignment Checks:**
- ✅ **Architecture Compliance:** Does the implementation follow Keeta's design patterns?
- ✅ **Security Standards:** Are Keeta's security guidelines being followed?
- ✅ **Performance Requirements:** Does it meet Keeta's 400ms settlement and 10M TPS standards?
- ✅ **Cross-Chain Compatibility:** Is the feature compatible with Keeta's interoperability goals?
- ✅ **Token Standards:** Does it properly support Keeta's native tokenization?
- ✅ **Compliance:** Does it align with Keeta's built-in compliance protocols?

**Final Verification Questions:**
1. Does this change leverage Keeta's unique capabilities?
2. Is it aligned with Keeta's "blockchain banking" vision?
3. Does it support cross-chain interoperability?
4. Are we following Keeta's security and performance standards?

**This verification is MANDATORY before any commit.**

---

## 5. Mandatory Review Workflow

After running the above commands—and before pushing or committing—invoke the **Keythings code review**. This internal review protocol ensures top-tier standards in crypto security and code quality.
### Review Invocation
1. Run the specialized review workflow immediately after modifying code.
2. The review should analyze `git diff` for the latest changes.

### Review Criteria

#### Critical Security Review (ZERO TOLERANCE)
- **Crypto Operations:** No exposed mnemonics, private keys, or sensitive data.
- **Hardware Wallet Isolation:** Background processes must preserve strict separation.
- **Transaction Security:** All security checks must remain intact.
- **Logging Safety:** Do not log sensitive data.
- **Encryption:** Use AES-256 for local storage.

#### Architecture Compliance Check
- Respect project module boundaries (e.g., components should not bypass shared utilities or reach into internal modules).
- Avoid circular dependencies.

#### Code Quality Standards
- **IMMEDIATE WARNING RESOLUTION**: All warnings and linting issues must be fixed immediately upon detection
- Strong TypeScript typing (no `any` without justification).
- React best practices (functional components, hooks, named imports).
- Internationalization: use i18n keys; no hardcoded strings.
- Assess performance impact (bundle size, runtime, memory).
- **Zero tolerance for warnings**: No warnings should be left unresolved

#### Restricted Patterns
Ensure none of the following appear:
- `toLocaleLowerCase()` or `toLocaleUpperCase()` (use `.toLowerCase()`/`.toUpperCase()`).
- Direct imports of sensitive modules without using project-approved abstractions.
- Modifications to auto-generated files.

### Review Output Format
Feedback must be organized by priority:

- **🚨 Critical Issues (MUST FIX IMMEDIATELY)**
  - Security vulnerabilities
  - Architecture violations
  - Build-breaking changes
- **⚠️ Warnings (SHOULD FIX BEFORE MERGE)**
  - Performance degradation
  - TypeScript safety concerns
  - Pattern inconsistencies
  - Missing error handling
- **💡 Suggestions (CONSIDER FOR IMPROVEMENT)**
  - Organization refinements
  - Performance optimizations
  - Naming conventions
  - Maintainability improvements

### Quality Gate Verification
Before final approval, confirm:
- Commands in **Section 2 – Commands After Every Change** have been run and completed successfully.
- `bun run audit` reports no high-severity vulnerabilities.
- No new security vulnerabilities introduced.
- Follows established Keythings architectural and style patterns.

---

## ✅ PRE-COMMIT CHECKLIST (Verify Before Every Commit)

Before committing code, AI agents must verify ALL items below:

### Code Quality
- [ ] Run commands in **Section 2 – Commands After Every Change** and ensure they pass (no warnings or errors).
- [ ] Run `bun run audit` → No critical vulnerabilities.

### Golden Rules Compliance
- [ ] Built only ONCE (not multiple times)?
- [ ] Fixed ALL linting errors immediately?
- [ ] Using Zod for data validation (not try/catch)?
- [ ] Using IndexedDB for caching?
- [ ] No secrets logged or exposed?

### Security (If Touching Wallet Logic)
- [ ] No mnemonics/private keys logged?
- [ ] External data validated with Zod?
- [ ] No hardcoded secrets?
- [ ] Using secure storage abstractions?

---
