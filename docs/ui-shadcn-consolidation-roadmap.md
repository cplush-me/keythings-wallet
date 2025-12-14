# UI Consolidation Roadmap (shadcn/Radix via `@keythings/extension-ui`)

This document is a migration inventory + prioritization list to consolidate the extension popup UI onto **shadcn-style primitives** (Radix-based) that already live in `packages/extension-ui`, while keeping the **current UI unchanged** (same look/feel) and minimizing custom CSS over time.

## Goals

- Preserve the current UI (no redesign, no behavior surprises).
- Reduce UI complexity: fewer one-off components, fewer bespoke overlays/menus.
- Reduce bundle size (especially CSS) and improve long-term maintainability.
- Enable faster iteration through reusable, consistent components.

## Current Snapshot (what we have today)

- shadcn/Radix primitives exist and are exported from `packages/extension-ui/src/index.ts` (Button/Input/Textarea/Card/Select/Dialog/Sheet/DropdownMenu/Popover/etc).
- Popup styles import shared primitives CSS: `apps/extension/src/popup/styles.css` imports `@keythings/extension-ui/styles/ui-primitives.css`.
- Popup code largely uses the primitives for basic controls, but *not* for overlays/menus:
  - ~47 popup `.tsx` files import from `@keythings/extension-ui`.
  - **No `Dialog`/`Sheet`/`DropdownMenu`/`Popover` usage** is currently visible in popup code paths; most overlays are custom “backdrop + fixed panel” patterns.
- Known blocker: `apps/extension/src/popup/components/PayoutMethodSelector.tsx` has Radix `Select` disabled due to a React “max update depth” issue (commented as React Error #185).

## Risk Levels (how this doc classifies work)

- **Low risk** (DONE): refactors and dedupe that should not change runtime behavior or UI.
- **Medium risk** (DONE): introduces new shared components or swaps implementation details.
- **High risk** (NEXT): swaps to Radix overlays/portals, or changes cross-cutting CSS.
- **Very high risk**: theme/token system changes or large CSS architecture rewrites.

## Migration Inventory (grouped by risk)

### Low Risk (DONE)

#### 1) Deduplicate repeated “asset URL constants”

**Why**: repeated `new URL(..., import.meta.url).href` and direct asset imports add noise, increase risk of drift, and complicate future changes.

**Targets**
- Processing animation constant duplicated in:
  - `apps/extension/src/popup/App.tsx`
  - `apps/extension/src/popup/CreateToken.tsx`
  - `apps/extension/src/popup/Developer.tsx`
  - `apps/extension/src/popup/EditProfile.tsx`
  - `apps/extension/src/popup/LoginJourney.tsx`
  - `apps/extension/src/popup/SendFlow.tsx`
  - `apps/extension/src/popup/StorageWithdraw.tsx`
  - `apps/extension/src/popup/Swap.tsx`
- Network icon constants duplicated in:
  - `apps/extension/src/popup/AddContact.tsx`
  - `apps/extension/src/popup/Contacts.tsx`
  - `apps/extension/src/popup/ReceiveFlow.tsx`
  - `apps/extension/src/popup/SendFlow.tsx`
  - `apps/extension/src/popup/SupportedTokens.tsx`
  - `apps/extension/src/popup/Swap.tsx` (imports Keeta logo differently)

**Consolidation approach**
- Create a single module (example): `apps/extension/src/popup/lib/assets.ts` exporting stable constants like `PROCESSING_ANIMATION_URL`, `NETWORK_ICON_URLS`.
- Update all call sites to import from that module.

**Status**: DONE (verified `apps/extension/src/popup/lib/assets.ts` exists).

#### 2) Centralize “network icon lookup” and “network option” definitions

**Status**: DONE (verified `apps/extension/src/popup/lib/networks.ts` exists).

**Why**: multiple screens duplicate “Keeta/Base/Ethereum” mapping and option metadata.

**Targets**
- Prefer importing the canonical icon helper from `apps/extension/src/lib/contacts.ts` (already contains `getContactNetworkIconUrl`) instead of redefining per-screen helpers.
- Create a single `NETWORK_OPTIONS` source of truth (example module): `apps/extension/src/popup/lib/networks.ts`.

#### 3) Remove dead CSS blocks (verified unused)

**Status**: DONE (verified `send-payout-menu` removed from send.css).

**Why**: CSS is not tree-shaken; unused CSS directly inflates `popup.css`.

**Confirmed likely unused**
- `.send-payout-menu*` rules exist in `apps/extension/src/popup/styles/pages/send.css`, but there are no TSX references to `send-payout-menu` classes in `apps/extension/src/popup/**/*.tsx`.

**Also investigate (likely legacy)**
- `apps/extension/src/popup/styles/pages/contacts.css` contains `.add-contact-network-menu-list` / `.add-contact-network-menu-item*` blocks that do not appear in `apps/extension/src/popup/AddContact.tsx`.

**Deletion approach**
- For each candidate class group:
  1. `rg` for TSX usage.
  2. If no usage, delete the CSS block.
  3. Run `bun run lint`, `bun run typecheck`, `bun run build`, then `bun run check:bundle`.

#### 4) Consolidate duplicate keyframes/animations

**Status**: DONE (verified `animations.css` exists).

**Why**: several pages re-declare the same keyframes (`slideUp`, `dropdownSlideIn`, etc.). Consolidating reduces CSS bytes and keeps animation behavior consistent.

**Targets**
- Move shared keyframes into `apps/extension/src/popup/styles/components/animations.css`.
- Remove duplicates from page CSS where safe (`send.css`, `token.css`, `onboarding.css`, `contacts.css`).

#### 5) “Picker panel” markup dedupe without changing behavior

**Status**: DONE (verified `SlideUpPanel.tsx` exists).

**Why**: repeated markup increases maintenance cost and makes it hard to apply consistent a11y fixes.

**Targets (same pattern, different data)**
- Contact pickers:
  - `apps/extension/src/popup/SendFlow.tsx` (contacts menu)
  - `apps/extension/src/popup/AddAdmin.tsx`
  - `apps/extension/src/popup/AddStorageAdmin.tsx`
  - `apps/extension/src/popup/StorageWithdraw.tsx`
  - `apps/extension/src/popup/components/DistributeTokensPage.tsx`
- Token pickers:
  - `apps/extension/src/popup/SendFlow.tsx`
  - `apps/extension/src/popup/Swap.tsx`
- Wallet picker:
  - `apps/extension/src/popup/LoginJourney.tsx`
- Network picker:
  - `apps/extension/src/popup/AddContact.tsx`

**Consolidation approach**
- Introduce a shared “slide-up panel” component that preserves existing DOM/class names (example): `apps/extension/src/popup/components/SlideUpPanel.tsx`.
- Then create specializations: `ContactPickerPanel`, `TokenPickerPanel`, `WalletPickerPanel`, `NetworkPickerPanel`.

This yields reuse/consistency **without** changing underlying behavior (still custom overlay).

### Medium Risk (DONE)

#### 6) Standardize overlay a11y + keyboard behavior across all custom panels

**Why**: current custom overlays vary in details (Escape handling, focus restoration, `aria-labelledby`, scroll-lock, etc.).

**Targets**
- Ensure every panel has:
  - Escape-to-close.
  - Consistent `role="dialog"` + `aria-modal="true"` + `aria-labelledby`.
  - Focus management: initial focus and restore on close.
  - Optional scroll lock (popup vs side-panel mode).

**Approach**
- Implement this once in the shared panel component (from item 5).

#### 7) Unify “menu/backdrop” CSS across pages

**Why**: `send.css`, `contacts.css`, and `onboarding.css` all define visually similar backdrops + slide-up surfaces with different class names.

**Approach**
- Move shared CSS to a component-scoped stylesheet (example): `apps/extension/src/popup/styles/components/slide-up-panel.css`.
- Keep per-page overrides minimal.

### High Risk (IN PROGRESS)

#### 8) Replace custom slide-up panels with `Drawer`/`Sheet` (Radix) incrementally

**Why**: Radix overlays solve focus trap, Escape handling, and accessibility out of the box, reducing custom JS and CSS long-term.

**Major risks**
- Portals and extension popup/sidemode stacking contexts.
- Scroll/height constraints (especially “above bottom navbar” behaviors).
- Z-index consistency across all overlays.

**Approach**
- Start with a low-impact panel (e.g., Add Contact network picker) and migrate to `Drawer` in `@keythings/extension-ui`.
- Keep existing class names on `SheetContent` so current CSS still applies.
- Only then migrate the large pickers (SendFlow token/contact pickers).

#### 9) Convert account menu to `DropdownMenu`/`Popover`

**Target**
- `apps/extension/src/popup/Profile.tsx` uses `account-menu-*` custom overlay.

**Reason**
- A menu is semantically a menu; Radix `DropdownMenu` provides keyboard navigation and focus behavior.

### Very High Risk (cross-cutting + known blockers)

#### 10) Fix and re-enable Radix `Select` in `PayoutMethodSelector`

**Target**
- `apps/extension/src/popup/components/PayoutMethodSelector.tsx` currently avoids Radix `Select` due to a React max-update-depth issue.

**Why this matters**
- “Selectors” are core UX; having one-off selector behavior increases long-term inconsistency.

**Options**
- **Option A (preferred if stable):** fix the underlying error and re-enable Radix `Select`.
- **Option B:** replace Select with a `Drawer` + list (or `Command` pattern) for all “pickers”.
- **Option C:** support “no portal / constrained portal” rendering for extension contexts (may require changes in `packages/extension-ui/src/select.tsx`).

#### 11) Reduce CSS footprint of `ui-primitives.css` + page CSS

**Why**
- This is the largest bundle-size lever, but also the easiest place to break subtle visuals.

**Approach**
- Only after consolidating pickers and deleting dead CSS, evaluate splitting shared CSS by component and importing only what’s needed.

## Consolidation & Deduplication Opportunities (summary)

- **Pickers/Overlays**
  - Merge all “backdrop + slide-up panel” implementations into one shared component, then specialize for contacts/tokens/wallets/networks.
- **CSS**
  - Unify shared keyframes and shared panel/backdrop styles into `styles/components/*` and delete duplicates.
  - Remove unused `.send-payout-menu*` rules from `send.css` after verification.
- **Assets**
  - Centralize processing animation and network icon asset URLs in one module.
- **Consistency**
  - Ensure all screens use the same primitives from `@keythings/extension-ui` for buttons/inputs/banners/cards and avoid ad-hoc controls unless needed.

## Suggested Execution Order (safe-to-risky)

1. Remove unused CSS (start with `send-payout-menu*`).
2. Consolidate duplicated asset constants and network icon lookups.
3. Create a shared “SlideUpPanel” component that preserves existing markup/classes.
4. Refactor existing pickers to use the shared panel component. (PARTIAL: AddContact done, others CANCELLED)
5. Consolidate duplicate keyframes/backdrop styles into shared component CSS.
6. Fix `PayoutMethodSelector` (decide Select vs Drawer approach). (DONE: Deleted unused component)
7. Migrate selected panels to Radix `Drawer/Sheet` and account menu to Radix menu primitives. (PARTIAL: Profile done, others CANCELLED)

## Bundle Size & “Lean UI” Guardrails

- Use `bun run check:bundle` as the objective measure after each consolidation set.
- Prefer deleting unused CSS and deduping markup over introducing new dependencies.
- Keep shared primitives in `packages/extension-ui` and avoid one-off HTML/CSS for controls already covered there.

