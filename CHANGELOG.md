# Changelog

## 0.5.0 (2025-12-11)

### Features
- Add KYC certificate management with SDK integration and dynamic provider/region fetching
- Add Asset Movement Anchor support for cross-chain bridging from Base to Keeta
- Add Buy action button to dashboard with refactored action row grid layout
- Add wallet limit enforcement and improved unlock wallet selection UI
- Add language and font family preferences with dropdown selectors
- Add `allowUnlockedSeedPersistence` setting to control session cache behavior
- Add storage admin management functionality with improved UI flows

### UI/UX Improvements
- Refactor theme system to use scoped CSS classes
- Extract network-selector-compact styles to ui-primitives
- Migrate components to native CSS primitives (removed shadcn/ui and Magic UI dependencies)
- Standardize slide-up panel styling and positioning across Send, Storage, and Token flows
- Fix scrolling behavior in Storage Details and fixed-height popup shells
- Polish "Add Admin" panel styling to mirror Send flow contacts selection

### Bug Fixes
- Fix auto-lock timeout dropdown in wallet settings so selected durations persist and propagate correctly to the session manager.
- Resolve JSX structure regression in Send flow and clean up payout method selector imports flagged by ESLint.
- Fix infinite loading state in Receive address flow for Base chain assets
- Fix TypeScript typecheck errors in Button component (missing `icon` size variant)
- Remove deprecated `keeta_getKtaPrice` RPC call to prevent request failures
- Resolve CI failures related to `simple-git-hooks` and `zod` dependency paths

### Refactors
- Replace hardcoded color values with CSS custom properties throughout codebase
- Refactor color values and improve wallet locked screen layout
- Improve receive modal layout
- Refine journey section layout and action button hover states
- Update Zustand state management documentation
- Remove 'brutalist' theme option

### Testing & Security
- Harden runtime messaging helper to avoid `chrome` reference errors in Node/Vitest integration tests while preserving extension behavior.
- Tune chaos engineering memory pressure thresholds to reduce false positives while still detecting significant leaks.
- Adjust `dist/popup.css` bundle budget to accommodate recent style updates (increased to 310KB).

### Chores
- Add styling guidelines to documentation and enforce via ESLint rules
- Remove dev mode and reorganize settings styles
- Clean up repository artifacts and documentation files
- Improve CI security scan workflow
- Consolidate temporary build/test artifacts into root `temp/` directory

---

## 0.4.0 (2025-11-24)

- Prepared OSS readiness: pinned dependencies, added security scan hardening, and generated SBOM publishing step.
- Introduced shared UI primitives library and documented component usage for contributors.
- Added account menu spacing and divider styles for the popup side panel.
- Cleaned repository artifacts and ensured reproducible builds from source-only tree.
